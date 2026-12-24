import file from "../../game-options.json";
import type { Conditions, Options } from "../core/conditions.ts";
import { RuleError, type Format, type Result, type Rng, type Side, type Structure } from "../core/model.ts";
import { defaultSettings, type Settings } from "../core/settings.ts";

/** Whoever is acting. guild is the Discord server they are acting in, already checked by the caller. */
export type Actor = { id: string; name: string; organizer: boolean; guild: string };
/** second is the second round robin of a TWO_RR tournament, and playin the match for the last place in it. */
export type Stage = "league" | "playin" | "second" | "group" | "knockout" | "third";
export type Entry = { team: number; name: string; image: number | null; playerId: string | null; playerName: string | null };
/**
 * How a team's withdrawal counts. void: its league results count for nobody. walkovers: its results stand and
 * the rest were given away. second: the same, in the second stage. knockout: it left after the league, so its league place stands.
 */
export type Withdrawn = "void" | "walkovers" | "second" | "knockout";
export type Seed = { seed: number; team: number | null; group: number | null; withdrawn: Withdrawn | null };
/** home and away are seed numbers. away is null when home has a bye. */
export type Match = { id: number; stage: Stage; group: number | null; round: number; slot: number; home: number; away: number | null; conditions: Conditions | null; result: Result | null };
export type Submission = { id: number; matchId: number; result: Result; byId: string; byName: string; side: Side | null; at: number; status: "pending" | "disputed" };
/**
 * What is known of a tournament played before it was added here. entrants are the playoff teams in the order they
 * were placed, whatever the table says. from and to are when it was played. notes say what is unusual about the record.
 * unlisted teams are left out of the table, because none of their matches had a result. Their opponents' matches still count.
 * replacement is a second match for the last place in the final of IPL playoffs, played because the winner of Qualifier 2 left. Its winner goes to the final instead.
 * when says roughly when it finished, if that is all anyone knows. to then only puts it in order, and is never shown.
 * champion holds seeds, for a tournament with nothing else known. It has no matches and no ratings, and adding it again in full replaces it.
 */
export type Past = { from: number | null; to: number; entrants: number[] | null; notes: string[]; unlisted?: number[]; replacement?: { home: number; away: number }; when?: string; champion?: { first: number; second: number | null } };
export type State = {
  id: number; guild: string; name: string; format: Format; structure: Structure; settings: Settings; teamCount: number | null;
  status: "setup" | "active" | "finished" | "cancelled"; archived: boolean; image: number | null; finishedAt: number | null;
  /** The organizer's rulings on level teams, as lists of seeds. Rulings on the second stage hold each seed plus SECOND_STAGE. */
  orders: number[][];
  /** Conditions already drawn for knockout matches that don't exist yet: "1:g0" is round 1 for group 0's winner, "2:0" round 2, slot 0. */
  planned: Record<string, Conditions>;
  /** Only for a tournament played before it was added here. */
  past: Past | null;
  options: Options; entries: Entry[]; seeds: Seed[]; matches: Match[]; submissions: Submission[]; version: number;
};

export const SECOND_STAGE = 100;
export const starterOptions: Options = file;

export function mustOrganize(actor: Actor): void {
  if (!actor.organizer) throw new RuleError("Only a tournament organizer can do that.");
}

/** Reads a whole tournament. Throws if this server has no such tournament. */
export async function load(db: D1Database, guild: string, id: number): Promise<State> {
  const [t, entries, seeds, matches, submissions, version] = await db.batch<any>([
    db.prepare("SELECT t.*, g.options FROM tournaments t LEFT JOIN guilds g ON g.id = t.guild WHERE t.id = ? AND t.guild = ?").bind(id, guild),
    db.prepare("SELECT p.team_id, t.name, t.image, p.player_id, p.player_name FROM pool p JOIN teams t ON t.id = p.team_id WHERE p.tournament_id = ? ORDER BY p.team_id").bind(id),
    db.prepare("SELECT * FROM seeds WHERE tournament_id = ? ORDER BY seed").bind(id),
    db.prepare("SELECT * FROM matches WHERE tournament_id = ? ORDER BY id").bind(id),
    db.prepare("SELECT * FROM submissions WHERE tournament_id = ? AND status IN ('pending', 'disputed') ORDER BY id").bind(id),
    db.prepare("SELECT max(version) AS v FROM versions WHERE tournament_id = ?").bind(id),
  ]);
  const row = t!.results[0];
  if (!row) throw new RuleError("I couldn't find that tournament in this server.");
  const json = (s: string | null) => (s ? JSON.parse(s) : null);
  return {
    id, guild, name: row.name, format: row.format, structure: row.structure, settings: { ...defaultSettings(row.format), ...json(row.settings) }, teamCount: row.team_count,
    status: row.status, archived: !!row.archived, image: row.image, finishedAt: row.finished_at, orders: json(row.orders), planned: json(row.planned), past: json(row.past),
    options: json(row.options) ?? starterOptions,
    entries: entries!.results.map(e => ({ team: e.team_id, name: e.name, image: e.image, playerId: e.player_id, playerName: e.player_name })),
    seeds: seeds!.results.map(s => ({ seed: s.seed, team: s.team_id, group: s.group_no, withdrawn: s.withdrawn })),
    matches: matches!.results.map(m => ({ id: m.id, stage: m.stage, group: m.group_no, round: m.round, slot: m.slot, home: m.home, away: m.away, conditions: json(m.conditions), result: json(m.result) })),
    submissions: submissions!.results.map(s => ({ id: s.id, matchId: s.match_id, result: json(s.result), byId: s.by_id, byName: s.by_name, side: s.side, at: s.at, status: s.status })),
    version: version!.results[0]?.v ?? 0,
  };
}

export type Change<T> = { statements: D1PreparedStatement[]; value: T };

/**
 * Makes one change to a tournament, all or nothing. If someone else changed it first, fn runs again
 * on the new state, so it must decide everything from the state it is given.
 */
export async function change<T>(db: D1Database, id: number, actor: Actor, fn: (s: State) => Change<T> | Promise<Change<T>>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const s = await load(db, actor.guild, id);
    if (s.status === "cancelled") throw new RuleError("That tournament was cancelled, so it can't be changed.");
    const { statements, value } = await fn(s);
    try {
      await db.batch([db.prepare("INSERT INTO versions (tournament_id, version) VALUES (?, ?)").bind(id, s.version + 1), ...statements]);
      return value;
    } catch (e) {
      if (!/UNIQUE constraint failed: versions/.test(String(e))) throw e;
    }
  }
  throw new RuleError("Several people changed this tournament at once. Try again.");
}

export type Note = { tournament?: number; match?: number; label?: string; before?: string | null; after?: string | null };

export const history = (db: D1Database, actor: Actor, what: string, n: Note = {}): D1PreparedStatement =>
  db.prepare("INSERT INTO history (guild, tournament_id, match_id, label, at, by_id, by_name, what, before, after) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(actor.guild, n.tournament ?? null, n.match ?? null, n.label ?? null, Date.now(), actor.id, actor.name, what, n.before ?? null, n.after ?? null);

/** Adds any number of matches in one statement, since the free plan limits statements per request. */
export const insertMatches = (db: D1Database, id: number, matches: Omit<Match, "id">[]): D1PreparedStatement =>
  db.prepare(`INSERT INTO matches (tournament_id, stage, group_no, round, slot, home, away, conditions, result)
    SELECT ?1, j.value->>'stage', j.value->>'group', j.value->>'round', j.value->>'slot', j.value->>'home', j.value->>'away', j.value->>'conditions', j.value->>'result'
    FROM json_each(?2) j ORDER BY j.key`).bind(id, JSON.stringify(matches));

export const started = (s: State): boolean => !!s.past?.champion || s.submissions.length > 0 || s.matches.some(m => m.result);

/** A random team that has not been drawn into a seed yet. */
export function undrawn(s: State, rng: Rng): Entry | null {
  const drawn = new Set(s.seeds.map(x => x.team)), left = s.entries.filter(e => !drawn.has(e.team));
  return left.length ? left[Math.floor(rng() * left.length)]! : null;
}
export const entryOf = (s: State, seed: number): Entry | null => {
  const team = s.seeds.find(x => x.seed === seed)?.team;
  return team == null ? null : s.entries.find(e => e.team === team) ?? null;
};
export const seedName = (s: State, seed: number): string => entryOf(s, seed)?.name ?? `Seed ${seed}`;
export const conditionsText = (c: Conditions): string =>
  `${c.venue}, ${c.pitch} pitch, ${c.age}, ${c.cracks === "None" ? "no" : c.cracks.toLowerCase()} cracks, ${c.hardness.toLowerCase()}`;
