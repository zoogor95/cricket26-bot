import { finalPairs, firstRound, winsNeeded } from "../core/bracket.ts";
import { generate } from "../core/conditions.ts";
import { RuleError, type Rng } from "../core/model.ts";
import { limitedRobin, roundRobin, splitGroups, suggestGroups } from "../core/schedule.ts";
import { gamesEach, validate, type Settings } from "../core/settings.ts";
import { change, history, insertMatches, mustOrganize, started, undrawn, type Actor, type Entry, type Match, type State } from "./store.ts";

export type NewMatch = Omit<Match, "id">;

export const venuesUsed = (s: State): string[] => [...s.matches.flatMap(m => m.conditions?.venue ?? []), ...Object.values(s.planned).map(c => c.venue)];

/** Gives each match a venue and conditions, avoiding grounds the tournament has already used. */
export function withConditions(s: State, matches: NewMatch[], rng: Rng, used = venuesUsed(s)): NewMatch[] {
  if (!s.settings.conditions) return matches;
  const taken = [...used];
  return matches.map(m => {
    if (m.away === null) return m;
    const conditions = generate(s.options, rng, s.settings, taken);
    taken.push(conditions.venue);
    return { ...m, conditions };
  });
}

/** The fixtures that can be made before anything is played, over seeds. Only a league with a chosen number of matches per team is random. Knockouts after a league or groups come later. */
export function plan(s: Pick<State, "structure" | "settings">, teams: number, rng: Rng): { matches: NewMatch[]; groups: number[][] } {
  const seeds = Array.from({ length: teams }, (_, i) => i + 1), empty = { conditions: null, result: null }, games = gamesEach(s);
  if (s.structure === "KO")
    return { groups: [], matches: (teams === 2 ? finalPairs(firstRound(seeds)[0]!, winsNeeded(s.settings.finalGames)) : firstRound(seeds)).map(p => ({ stage: "knockout", group: null, round: 1, slot: p.slot, home: p.home, away: p.away, ...empty })) };
  const groups = s.structure === "GROUPS_KO" ? splitGroups(seeds, s.settings.groupCount ?? suggestGroups(teams)) : [];
  const league = (ids: number[], stage: "league" | "group", group: number | null): NewMatch[] =>
    (games === null ? roundRobin(ids, s.settings.double) : limitedRobin(ids, games, rng)).flatMap((pairs, r) => pairs.map(([home, away], slot) => ({ stage, group, round: r + 1, slot, home, away, ...empty })));
  const matches = groups.length ? groups.flatMap((g, i) => league(g, "group", i)) : league(seeds, "league", null);
  return { groups, matches: matches.sort((a, b) => a.round - b.round || (a.group ?? 0) - (b.group ?? 0) || a.slot - b.slot) };
}

/** What comes after the fixtures that are made first, to end a sentence with. */
export const plusLater = (s: Pick<State, "structure" | "settings">): string => (gamesEach(s) === null ? "" : `, drawn at random with ${gamesEach(s)} for each team`) + (s.structure === "RR" ? "" : s.structure === "TWO_RR" ? ", plus the second stage and the playoffs that follow" : ", plus the knockouts that follow");

/** Makes (or remakes) the fixtures with Seed 1, Seed 2... Remaking clears the draw. */
export async function generateFixtures(db: D1Database, id: number, actor: Actor, rng: Rng, patch: Partial<Settings> = {}): Promise<{ matches: number }> {
  mustOrganize(actor);
  return change(db, id, actor, s => {
    if (started(s)) throw new RuleError("Fixtures can't be regenerated because a result has been entered.");
    const settings = { ...s.settings, ...patch }, teams = s.teamCount ?? s.entries.length;
    validate(settings, s.structure, s.format, teams);
    const { matches, groups } = plan({ structure: s.structure, settings }, teams, rng);
    const seeds = Array.from({ length: teams }, (_, i) => ({ seed: i + 1, group: groups.length ? groups.findIndex(g => g.includes(i + 1)) : null }));
    return { value: { matches: matches.filter(m => m.away !== null).length }, statements: [
      db.prepare("DELETE FROM matches WHERE tournament_id = ?").bind(id),
      db.prepare("DELETE FROM seeds WHERE tournament_id = ?").bind(id),
      db.prepare("INSERT INTO seeds (tournament_id, seed, group_no) SELECT ?1, value->>'seed', value->>'group' FROM json_each(?2)").bind(id, JSON.stringify(seeds)),
      insertMatches(db, id, withConditions({ ...s, settings }, matches, rng, [])),
      db.prepare("UPDATE tournaments SET status = 'active', settings = ?, orders = '[]', planned = '{}' WHERE id = ?").bind(JSON.stringify(settings), id),
      history(db, actor, s.matches.length ? "fixtures regenerated" : "fixtures generated", { tournament: id, after: `${teams} seeds, ${matches.length} matches` })] };
  });
}

function readyToDraw(s: State): void {
  if (!s.seeds.length) throw new RuleError("Generate the fixtures first.");
  if (s.seeds.every(x => x.team !== null)) throw new RuleError("All seeds have been drawn.");
  const missing = s.seeds.length - s.entries.length;
  if (missing > 0) throw new RuleError(`Add ${missing} more team${missing === 1 ? "" : "s"} first, so every team has the same chance.`);
}
const place = (db: D1Database, s: State, seed: number, e: Entry, actor: Actor, what: string) => [
  db.prepare("UPDATE seeds SET team_id = ? WHERE tournament_id = ? AND seed = ?").bind(e.team, s.id, seed),
  history(db, actor, what, { tournament: s.id, after: e.playerName ? `${e.name} (${e.playerName})` : e.name })];

export type Drawn = { seed: number; team: { id: number; name: string; playerName: string | null }; left: number };

/** Fills the lowest empty seed with a random undrawn team. */
export async function drawNext(db: D1Database, id: number, actor: Actor, rng: Rng): Promise<Drawn> {
  mustOrganize(actor);
  return change(db, id, actor, s => {
    readyToDraw(s);
    if (!s.settings.randomDraw) throw new RuleError("This tournament's seeds are filled by hand. Choose a team for each seed, or turn on the random draw.");
    const seed = s.seeds.find(x => x.team === null)!.seed, e = undrawn(s, rng)!;
    return { value: { seed, team: { id: e.team, name: e.name, playerName: e.playerName }, left: s.seeds.filter(x => x.team === null).length - 1 },
      statements: place(db, s, seed, e, actor, `Seed ${seed} drawn`) };
  });
}

export async function fillSeed(db: D1Database, id: number, seed: number, team: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  await change(db, id, actor, s => {
    if (s.settings.randomDraw) throw new RuleError("This tournament uses the random draw.");
    const e = s.entries.find(x => x.team === team), target = s.seeds.find(x => x.seed === seed);
    if (!target) throw new RuleError("That seed doesn't exist. Generate the fixtures first.");
    if (!e) throw new RuleError("That team isn't in this tournament.");
    if (target.team !== null) throw new RuleError(`Seed ${seed} is already filled. Reset the draw to change it.`);
    if (s.seeds.some(x => x.team === team)) throw new RuleError(`${e.name} already has a seed.`);
    return { value: undefined, statements: place(db, s, seed, e, actor, `Seed ${seed} filled by hand`) };
  });
}

export async function resetDraw(db: D1Database, id: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  await change(db, id, actor, s => {
    if (started(s)) throw new RuleError("The draw can't be reset because a result has been entered.");
    return { value: undefined, statements: [
      db.prepare("UPDATE seeds SET team_id = NULL WHERE tournament_id = ?").bind(id),
      history(db, actor, "draw reset", { tournament: id })] };
  });
}
