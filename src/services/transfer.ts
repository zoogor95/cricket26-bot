import type { Conditions } from "../core/conditions.ts";
import { RuleError, type Format, type Innings, type Rng, type Side } from "../core/model.ts";
import { defaultSettings, validate } from "../core/settings.ts";
import { advance, finished, standing } from "./progress.ts";
import { ratingStatements } from "./ranking.ts";
import { judge, type Input } from "./results.ts";
import { fillOwners, keyOf, named, tidy } from "./setup.ts";
import { entryOf, history, insertMatches, mustOrganize, starterOptions, type Actor, type Match, type State } from "./store.ts";

/** Discord members by the page's player id or name. Anyone missing keeps their page name until assigned. */
export type Members = Record<string, { id: string; name: string } | undefined>;

const bad = (why: string): never => { throw new RuleError(`I couldn't import that. ${why}`); };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown): any[] => (Array.isArray(v) ? v : bad("Some of it is missing. Copy it again from the tournament page."));
const FORMATS: Record<number, Format> = { 10: "T10", 20: "T20", 40: "FORTY" };

function readConditions(c: any): Conditions | null {
  if (!c) return null;
  const x = { venue: text(c.venue, 80), pitch: text(c.pitch, 40), age: text(c.age, 40), cracks: text(c.cracks, 40), hardness: text(c.hard, 40) };
  return Object.values(x).every(Boolean) ? x : bad("A match has incomplete conditions.");
}

function readResult(r: any, name: string, balls: number): Input {
  const side = (v: unknown): Side => (v === "h" ? "home" : v === "a" ? "away" : bad(`${name} has no winner.`));
  const innings = (i: any): Innings => {
    const ok = (n: unknown, top: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= top;
    if (!i || !ok(i.r, 9999) || !ok(i.w, 10) || !ok(i.b, balls)) bad(`${name} has a score that can't be right.`);
    return { runs: i.r, wickets: i.w, balls: i.b };
  };
  if (r.k === "walk") return { kind: "walkover", winner: side(r.win) };
  if (r.k === "none") return { kind: "none", ...(r.win ? { through: side(r.win) } : {}) };
  if (r.k !== "played" && r.k !== "short") return bad(`${name} has a result I don't recognise.`);
  const score = { home: [innings(r.h)], away: [innings(r.a)], battedFirst: side(r.first) };
  return r.k === "short" ? { kind: "shortened", score, winner: side(r.win) } : { kind: "played", score, ...(r.so ? { superOver: side(r.so) } : {}) };
}

/** Turns the page's export into a tournament, replaying every result through the bot's own rules. */
function rebuild(data: any, members: Members, guild: string, rng: Rng): { s: State; log: any[] } {
  if (data?.version !== 1 || data.structure !== "groups_knockout") bad("It isn't from the tournament page's \"Copy everything for the bot\" button.");
  const format = FORMATS[data.overs] ?? bad("Its match format isn't one I know.");
  const players = list(data.players), pool = list(data.pool), matches = list(data.matches), seedOf = new Map<unknown, number>(players.map((p, i) => [p?.id, i + 1]));
  if (players.length !== 6 || seedOf.size !== 6) bad("I expected 6 seeds in 2 groups of 3.");
  const groups = ["A", "B"].map(g => list(data.groups?.[g]).map(p => seedOf.get(p) ?? bad("A group has someone who isn't a seed.")));
  if (groups.some(g => g.length !== 3) || new Set(groups.flat()).size !== 6) bad("I expected 6 seeds in 2 groups of 3.");

  const people = [...players.map((p, i) => ({ ...p, seed: i + 1 })), ...pool.map(p => ({ ...p, seed: null }))].filter(p => tidy(text(p.name, 80)));
  const entries = people.map((p, i) => {
    const who = members[p.id] ?? members[p.name], player = tidy(text(p.name, 80));
    return { team: i + 1, name: named(text(p.team, 80) || player, "team"), image: null, playerId: who?.id ?? null, playerName: who?.name ?? player, seed: p.seed as number | null };
  });
  if (new Set(entries.map(e => keyOf(e.name))).size !== entries.length) bad("Two teams have the same name.");
  const ids = entries.flatMap(e => e.playerId ?? []);
  if (new Set(ids).size !== ids.length) bad("The same Discord member was chosen for two players.");

  const settings = { ...defaultSettings(format), double: !!data.double, groupCount: 2, regions: (Array.isArray(data.regions) ? data.regions : []).map((r: unknown) => text(r, 40)), noSmall: !!data.noSmall, conditionsLocked: !!data.locked, ...(data.trophy == null ? {} : { trophy: data.trophy }), ...(data.season == null ? {} : { season: data.season }) };
  validate(settings, "GROUPS_KO", format, 6);
  const byId = new Map(matches.map(m => [m?.id, m])), planned: Record<string, Conditions> = {};
  for (const [id, key] of [["s1", "1:g0"], ["s2", "1:g1"], ["f", "2:0"]] as const) { const c = readConditions(byId.get(id)?.conditions); if (c) planned[key] = c; }
  const s: State = { id: 0, guild, name: named(text(data.name, 80), "tournament", 60), format, structure: "GROUPS_KO", settings, teamCount: 6, status: "active", archived: false, image: null, finishedAt: null,
    orders: [], past: null, planned, options: starterOptions, submissions: [], version: 0, matches: [], entries,
    seeds: players.map((_, i) => ({ seed: i + 1, team: entries.find(e => e.seed === i + 1)?.team ?? null, group: groups[0]!.includes(i + 1) ? 0 : 1, withdrawn: null })) };
  if (data.order) for (const g of ["A", "B"]) if (data.order[g]) s.orders.push(list(data.order[g]).map(p => seedOf.get(p) ?? bad("The order of level teams doesn't match the seeds.")));

  const log: any[] = list(data.log).map(l => ({ ...l, label: null })), balls = data.overs * 6;
  const record = (page: any, m: Match, flip: boolean) => {
    const turn = (x: Side): Side => (flip ? (x === "home" ? "away" : "home") : x);
    const drawn = s.seeds[m.home - 1]!.team !== null && s.seeds[m.away! - 1]!.team !== null;
    if (!drawn) bad(`${page.id} has a result, but its teams haven't been drawn.`);
    const input = readResult(page.result, String(page.stage), balls) as any;
    if (flip) {
      for (const k of ["winner", "through", "superOver"]) if (input[k]) input[k] = turn(input[k]);
      if (input.score) input.score = { home: input.score.away, away: input.score.home, battedFirst: turn(input.score.battedFirst) };
    }
    m.result = judge(s, m, input);
  };
  const pairs: string[] = [];
  for (const page of matches.filter(m => /^[AB]\d$/.test(m?.id))) {
    const group = page.id[0] === "A" ? 0 : 1, home = seedOf.get(page.home) ?? 0, away = seedOf.get(page.away) ?? 0;
    if (home === away || !groups[group]!.includes(home) || !groups[group]!.includes(away)) bad(`${page.id} isn't between two teams in its group.`);
    const m: Match = { id: -1 - s.matches.length, stage: "group", group, round: Number(page.id.slice(1)), slot: 0, home, away, conditions: readConditions(page.conditions), result: null };
    pairs.push([group, Math.min(home, away), Math.max(home, away)].join("-"));
    s.matches.push(m);
    if (page.result) record(page, m, false);
    log.push(...list(page.history).map(l => ({ ...l, at_match: m })));
  }
  const legs = settings.double ? 2 : 1;
  if (pairs.length !== 6 * legs || new Set(pairs).size !== 6 || pairs.some(p => pairs.filter(q => q === p).length !== legs)) bad("Some group matches are missing or repeated.");
  s.matches.sort((a, b) => a.round - b.round || a.group! - b.group!);
  advance(s, rng);
  for (const id of ["s1", "s2", "f"]) {
    const page = byId.get(id) ?? bad("The knockout matches are missing."), home = seedOf.get(page.home), away = seedOf.get(page.away);
    const m = s.matches.find(x => x.stage === "knockout" && ((x.home === home && x.away === away) || (x.home === away && x.away === home)) && x.round === (id === "f" ? 2 : 1));
    if (page.result) {
      if (!m) return bad(`${text(page.stage, 40)} has a result, but the results before it don't lead to those teams.`);
      record(page, m, m.home !== home);
      advance(s, rng);
    }
    log.push(...list(page.history).map(l => ({ ...l, at_match: m, label: text(page.stage, 40) })));
  }
  return { s, log };
}

export type PoolRow = { key: string; name: string; id: string | null; player: string | null; seed: number | null };
export type KnownTeam = { key: string; id: number; name: string; image: number | null; owner_id: string | null; owner_name: string | null };
/** The teams this server already has under these names, or under older names of theirs. */
export const knownTeams = async (db: D1Database, guild: string, keys: string[]): Promise<KnownTeam[]> =>
  (await db.prepare(`SELECT k.key, t.id, t.name, t.image, t.owner_id, t.owner_name FROM (SELECT key, id FROM teams WHERE guild = ?1 UNION SELECT key, team_id FROM team_aliases WHERE guild = ?1) k JOIN teams t ON t.id = k.id
    WHERE k.key IN (SELECT value FROM json_each(?2))`).bind(guild, JSON.stringify(keys)).all<KnownTeam>()).results;
export const nameTaken = async (db: D1Database, guild: string, name: string) =>
  !!(await db.prepare("SELECT 1 FROM tournaments WHERE guild = ? AND status != 'cancelled' AND name = ? COLLATE NOCASE").bind(guild, name).first());

/** The rebuilt entries have stand-in team ids, so the real ones are looked up from the seeds just saved. */
function importedTrophy(db: D1Database, s: State, id: number, actor: Actor, at: number): D1PreparedStatement[] {
  const { champion, runnerUp } = standing(s), first = entryOf(s, champion!)!, second = runnerUp === null ? null : entryOf(s, runnerUp);
  return [
    db.prepare(`INSERT INTO trophies (tournament_id, guild, team_id, player_name, runner_up_id, runner_up_player, won_at)
      VALUES (?1, ?2, (SELECT team_id FROM seeds WHERE tournament_id = ?1 AND seed = ?3), ?4, (SELECT team_id FROM seeds WHERE tournament_id = ?1 AND seed = ?5), ?6, ?7)`)
      .bind(id, actor.guild, champion, first.playerName, runnerUp, second?.playerName ?? null, at),
    history(db, actor, "trophy awarded", { tournament: id, after: first.name })];
}

/** Brings in a tournament from the tournament page. Saves everything or nothing. Returns the new tournament's id. */
export async function importTournament(db: D1Database, exported: string, members: Members, actor: Actor, rng: Rng): Promise<number> {
  mustOrganize(actor);
  if (exported.length > 500_000) bad("It is too long.");
  let data: any;
  try { data = JSON.parse(exported); } catch { bad("The text is incomplete or isn't an export. Copy it again from the tournament page."); }
  const { s, log } = rebuild(data, members, actor.guild, rng), seedByTeam = new Map(s.seeds.map(x => [x.team, x.seed]));
  if (await nameTaken(db, actor.guild, s.name))
    bad(`There is already a tournament called ${s.name} here.`);

  const pool = s.entries.map(e => ({ key: keyOf(e.name), name: e.name, id: e.playerId, player: e.playerName, seed: seedByTeam.get(e.team) ?? null }));
  const known = await knownTeams(db, actor.guild, pool.map(p => p.key));
  if (new Set(known.map(k => k.id)).size !== known.length) bad("Two of its teams are the same team here.");
  // A team keeps the owner it has here. A finished tournament keeps who played in it.
  if (!finished(s)) for (const k of known) {
    const p = pool.find(q => q.key === k.key)!;
    if (!k.owner_id || !p.id || p.id === k.owner_id) continue;
    p.id = k.owner_id; p.player = k.owner_name;
    const twice = pool.find(q => q !== p && q.id === k.owner_id && known.find(x => x.key === q.key)?.owner_id !== q.id);
    if (twice) bad(`${k.owner_name} owns ${k.name} here, but it gives them ${twice.name}. Change the owner of ${k.name} first.`);
  }
  const place = (m: Match | undefined) => (m ? { stage: m.stage, round: m.round, group: m.group ?? -1, slot: m.slot } : {});
  const rows = log.map(l => ({ at: Date.parse(l.at) || Date.now(), by: text(l.by, 80) || "Tournament page", what: text(l.what, 200) || "changed",
    from: text(l.from, 1000) || null, to: text(l.to, 1000) || null, label: l.label ?? null, ...place(l.at_match) })).sort((a, b) => a.at - b.at);
  return saveWhole(db, s, pool, known, rows, "tournament imported", Date.now(), actor);
}

/** Saves a tournament built in memory, with its teams, results, trophy and ratings, in one go. at is when it finished, if it has. replaces is a tournament with only its champion, which becomes this one. Returns its id. */
export async function saveWhole(db: D1Database, s: State, pool: PoolRow[], known: KnownTeam[], rows: object[], what: string, at: number, actor: Actor, replaces?: { id: number; version: number }): Promise<number> {
  const found = new Set(known.map(k => k.key)), fresh = pool.filter(p => !found.has(p.key));
  const id = replaces?.id ?? (await db.prepare("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'tournaments'), 0) + 1 AS id").first<number>("id"))!;
  const team = "coalesce((SELECT id FROM teams WHERE guild = ?2 AND key = j.value->>'key'), (SELECT team_id FROM team_aliases WHERE guild = ?2 AND key = j.value->>'key'))";
  const over = finished(s);
  await db.batch([
    db.prepare(`INSERT INTO tournaments (id, guild, name, format, structure, settings, team_count, status, orders, planned, created_at, finished_at, past) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ${replaces ? "ON CONFLICT (id) DO UPDATE SET (name, format, structure, settings, team_count, finished_at, past) = (excluded.name, excluded.format, excluded.structure, excluded.settings, excluded.team_count, excluded.finished_at, excluded.past)" : ""}`)
      .bind(id, actor.guild, s.name, s.format, s.structure, JSON.stringify(s.settings), s.teamCount, over ? "finished" : "active", JSON.stringify(s.orders), JSON.stringify(s.planned), Date.now(), over ? at : null, s.past && JSON.stringify(s.past)),
    // Fails here, saving nothing, if someone else changed it in the meantime.
    db.prepare("INSERT INTO versions (tournament_id, version) VALUES (?, ?)").bind(id, (replaces?.version ?? 0) + 1),
    ...(replaces ? ["pool", "seeds", "trophies"].map(t => db.prepare(`DELETE FROM ${t} WHERE tournament_id = ?`).bind(id)) : []),
    db.prepare("INSERT OR IGNORE INTO teams (guild, name, key) SELECT ?1, value->>'name', value->>'key' FROM json_each(?2)").bind(actor.guild, JSON.stringify(fresh)),
    db.prepare(`INSERT INTO pool (tournament_id, team_id, player_id, player_name) SELECT ?1, ${team}, j.value->>'id', j.value->>'player' FROM json_each(?3) j`).bind(id, actor.guild, JSON.stringify(pool)),
    db.prepare("UPDATE teams SET (owner_id, owner_name) = (SELECT player_id, player_name FROM pool WHERE tournament_id = ?1 AND team_id = teams.id) WHERE owner_id IS NULL AND id IN (SELECT team_id FROM pool WHERE tournament_id = ?1 AND player_id IS NOT NULL)").bind(id),
    // Whoever owned a team in a past tournament owns it now, even if only their name is known.
    ...(s.past ? [db.prepare("UPDATE teams SET owner_name = (SELECT player_name FROM pool WHERE tournament_id = ?1 AND team_id = teams.id) WHERE owner_id IS NULL AND owner_name IS NULL AND id IN (SELECT team_id FROM pool WHERE tournament_id = ?1 AND player_name IS NOT NULL)").bind(id)] : []),
    fillOwners(db, id),
    db.prepare(`INSERT INTO seeds (tournament_id, seed, team_id, group_no, withdrawn) SELECT ?1, j.value->>'seed', ${team}, j.value->>'group', j.value->>'withdrawn' FROM json_each(?3) j`)
      .bind(id, actor.guild, JSON.stringify(s.seeds.map(x => ({ seed: x.seed, group: x.group, withdrawn: x.withdrawn, key: pool.find(p => p.seed === x.seed)?.key ?? null })))),
    insertMatches(db, id, s.matches),
    db.prepare(`INSERT INTO history (guild, tournament_id, match_id, label, at, by_id, by_name, what, before, after)
      SELECT ?1, ?2, (SELECT id FROM matches m WHERE m.tournament_id = ?2 AND m.stage = j.value->>'stage' AND m.round = j.value->>'round' AND ifnull(m.group_no, -1) = j.value->>'group' AND m.slot = j.value->>'slot'),
        j.value->>'label', j.value->>'at', 'import', j.value->>'by', j.value->>'what', j.value->>'from', j.value->>'to' FROM json_each(?3) j ORDER BY j.key`).bind(actor.guild, id, JSON.stringify(rows)),
    history(db, actor, what, { tournament: id, after: s.name }),
    ...(over ? [...importedTrophy(db, s, id, actor, at), ...ratingStatements(db, s, id)] : []),
  ]);
  return id;
}
