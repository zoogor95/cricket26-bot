import { generate, type Conditions } from "../core/conditions.ts";
import { RuleError, other, type Outcome, type Result, type Rng, type Score, type Side } from "../core/model.ts";
import { formatInnings, knockoutWinner, limitedResult, margin, shortenedResult, testResult, toldResult } from "../core/score.ts";
import { trophyStatements } from "./cabinet.ts";
import { ratingStatements } from "./ranking.ts";
import { venuesUsed } from "./draw.ts";
import { advance, counts, eventsBetween, finished, inSecondStage, isKnockout, levelAt, matchLabel, needsWinner, sideName, stillIn, tables, type Event } from "./progress.ts";
import { change, conditionsText, entryOf, SECOND_STAGE, history, insertMatches, mustOrganize, seedName, type Actor, type Match, type State, type Submission } from "./store.ts";

export { standing, tables, type Event } from "./progress.ts";

/** What someone enters for a match. The result is always worked out from this, never taken on trust. */
export type Input =
  | { kind: "played"; score: Score; claimed?: Exclude<Outcome, "none">; superOver?: Side }
  | { kind: "told"; score: Score; superOver?: Side }
  | { kind: "shortened"; score: Score; winner: Side; by?: string }
  | { kind: "walkover" | "won"; winner: Side }
  | { kind: "none"; through?: Side }
  | { kind: "unplayed" | "unfinished" };
export type Submitted = { status: "recorded" | "pending"; submission?: number; events: Event[] };

export function judge(s: State, m: Match, input: Input): Result {
  switch (input.kind) {
    case "walkover": return { outcome: input.winner, walkover: true };
    case "won": return { outcome: input.winner, unscored: true };
    case "none": return { outcome: "none", ...(input.through ? { through: input.through } : {}) };
    case "unplayed": case "unfinished":
      if (needsWinner(m)) throw new RuleError("Only a league match can be marked as never played or never finished.");
      return { outcome: "none", uncounted: input.kind };
    case "shortened":
      if (s.format === "TEST") throw new RuleError("A Test can't be recorded as shortened. Record it as a draw.");
      return shortenedResult(input.score, input.winner, input.by);
    case "told":
      if (s.format === "TEST") throw new RuleError("A Test can't be recorded as told. Enter its innings and result.");
      return toldResult(input.score, needsWinner(m) || s.settings.leagueSuperOver, input.superOver);
    case "played":
      if (s.format !== "TEST") return limitedResult(input.score, s.format, needsWinner(m) || s.settings.leagueSuperOver, input.superOver);
      if (!input.claimed) throw new RuleError("Say whether the Test was won, drawn or tied.");
      return testResult(input.score, input.claimed);
  }
}

/** What happened, without the scores. */
export function headline(s: State, m: Match, r: Result): string {
  const side = r.outcome === "home" || r.outcome === "away" ? r.outcome : null, through = r.superOver ?? r.through;
  return r.uncounted ? (r.uncounted === "unplayed" ? "Never played" : "Never finished, not counted") : side ? `${sideName(s, m, side)} won${r.unscored ? ", score not known" : ` ${margin(r)}`}`
    : r.superOver ? `Tied, ${sideName(s, m, r.superOver)} won the Super Over`
    : `${r.outcome === "none" ? "No result" : r.outcome === "tie" ? "Match tied" : "Match drawn"}${through ? `, ${sideName(s, m, through)} go through` : ""}`;
}

export function resultText(s: State, m: Match, r: Result | null): string | null {
  if (!r) return null;
  const head = headline(s, m, r);
  if (!r.score) return head;
  const innings = (x: Side) => `${sideName(s, m, x)} ${r.score![x].map(formatInnings).join(" & ")}`;
  return `${head} (${innings(r.score.battedFirst)}, ${innings(other(r.score.battedFirst))})`;
}
const label = (s: State, m: Match) => `${matchLabel(s, m)}: ${sideName(s, m, "home")} v ${sideName(s, m, "away")}`;

async function owner(db: D1Database, table: "matches" | "submissions", id: number, actor: Actor): Promise<number> {
  const row = await db.prepare(`SELECT x.tournament_id AS id FROM ${table} x JOIN tournaments t ON t.id = x.tournament_id WHERE x.id = ? AND t.guild = ?`).bind(id, actor.guild).first<{ id: number }>();
  if (!row) throw new RuleError(table === "matches" ? "I couldn't find that match in this server." : "I couldn't find that score in this server.");
  return row.id;
}

/** Runs the consequences of whatever fn changed in s, and saves the difference. */
function apply(db: D1Database, s: State, actor: Actor, rng: Rng, edit: () => void): { statements: D1PreparedStatement[]; events: Event[] } {
  const old = structuredClone(s);
  edit();
  advance(s, rng);
  const was = new Map(old.matches.map(m => [m.id, JSON.stringify(m)])), kept = new Set(s.matches.map(m => m.id));
  const gone = old.matches.filter(m => !kept.has(m.id)).map(m => m.id), fresh = s.matches.filter(m => m.id < 0), now = s.past?.to ?? Date.now();
  const changed = s.matches.filter(m => m.id > 0 && was.get(m.id) !== JSON.stringify(m));
  const rescored = changed.filter(m => JSON.stringify(m.result) !== JSON.stringify(old.matches.find(x => x.id === m.id)!.result)).map(m => m.id);
  const done = finished(s), status = done ? "finished" : "active", statements: D1PreparedStatement[] = [];
  if (gone.length) statements.push(db.prepare("DELETE FROM matches WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(gone)));
  if (changed.length) statements.push(db.prepare(`UPDATE matches SET home = j.value->>'home', away = j.value->>'away', conditions = j.value->>'conditions', result = j.value->>'result'
    FROM json_each(?) j WHERE matches.id = j.value->>'id'`).bind(JSON.stringify(changed)));
  if (rescored.length) statements.push(db.prepare("UPDATE submissions SET status = 'replaced' WHERE status IN ('pending', 'disputed') AND match_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(rescored)));
  if (fresh.length) statements.push(insertMatches(db, s.id, fresh));
  if (s.status !== status) statements.push(db.prepare("UPDATE tournaments SET status = ?, finished_at = ? WHERE id = ?").bind(status, done ? now : null, s.id));
  statements.push(...trophyStatements(db, old, s, actor, now));
  if (done || finished(old)) statements.push(...ratingStatements(db, s));
  return { statements, events: eventsBetween(old, s) };
}

const matchIn = (s: State, id: number): Match => {
  const m = s.matches.find(x => x.id === id);
  if (!m) throw new RuleError("That match has changed. Look at the fixtures and try again.");
  return m;
};
const sideOf = (s: State, m: Match, actor: Actor): Side | null =>
  entryOf(s, m.home)?.playerId === actor.id ? "home" : m.away !== null && entryOf(s, m.away)?.playerId === actor.id ? "away" : null;

export async function submit(db: D1Database, matchId: number, input: Input, actor: Actor, rng: Rng, options: { override?: boolean } = {}): Promise<Submitted> {
  const id = await owner(db, "matches", matchId, actor);
  const done = await change<Submitted>(db, id, actor, s => {
    const m = matchIn(s, matchId), side = sideOf(s, m, actor);
    if (!side && !actor.organizer) throw new RuleError("Only an organizer or the two participants can enter this score.");
    if (m.away === null) throw new RuleError("That team has a bye, so there is no match to score.");
    if (!entryOf(s, m.home) || !entryOf(s, m.away)) throw new RuleError("Both teams need to be drawn before this match can be scored.");
    if (!counts(s, m)) throw new RuleError("One of these teams withdrew and its results don't count.");
    if (!actor.organizer && input.kind !== "played") throw new RuleError("Ask an organizer to record a walkover, a shortened match, an unusual score or no result.");
    const result = judge(s, m, input), before = resultText(s, m, m.result), after = resultText(s, m, result);
    const note = { tournament: id, match: matchId, label: label(s, m), before, after };
    const direct = actor.organizer && (!side || !!options.override);
    if (direct || !s.settings.opponentConfirms) {
      const what = direct && side ? "organizer override" : m.result ? "score corrected" : "score recorded";
      const { statements, events } = apply(db, s, actor, rng, () => { m.result = result; });
      return { value: { status: "recorded", events }, statements: [...statements, history(db, actor, what, note)] };
    }
    // Find out now, not when the opponent confirms, if this correction can't be made.
    const trial = structuredClone(s);
    trial.submissions = trial.submissions.filter(x => x.matchId !== matchId);
    matchIn(trial, matchId).result = result;
    advance(trial, rng);
    return { value: { status: "pending", events: [] }, statements: [
      db.prepare("UPDATE submissions SET status = 'replaced' WHERE match_id = ? AND status IN ('pending', 'disputed')").bind(matchId),
      db.prepare("INSERT INTO submissions (tournament_id, match_id, result, by_id, by_name, side, at, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')")
        .bind(id, matchId, JSON.stringify(result), actor.id, actor.name, side, Date.now()),
      history(db, actor, m.result ? "correction entered" : "score entered", note)] };
  });
  if (done.status === "recorded") return done;
  const row = await db.prepare("SELECT max(id) AS id FROM submissions WHERE match_id = ? AND by_id = ?").bind(matchId, actor.id).first<{ id: number }>();
  return { ...done, submission: row!.id };
}

const openSubmission = (s: State, id: number): Submission => {
  const x = s.submissions.find(q => q.id === id);
  if (!x) throw new RuleError("That score has already been dealt with. Look at the match for the latest.");
  return x;
};
function mustOppose(s: State, m: Match, x: Submission, actor: Actor): void {
  const opponent = x.side && entryOf(s, x.side === "home" ? m.away! : m.home)?.playerId === actor.id;
  if (x.byId === actor.id || (!opponent && !actor.organizer)) throw new RuleError("Only the opponent or an organizer can do that.");
}

export async function confirm(db: D1Database, submission: number, actor: Actor, rng: Rng): Promise<{ events: Event[]; matchId: number }> {
  return change(db, await owner(db, "submissions", submission, actor), actor, s => {
    const x = openSubmission(s, submission), m = matchIn(s, x.matchId);
    mustOppose(s, m, x, actor);
    const before = resultText(s, m, m.result), after = resultText(s, m, x.result), name = label(s, m);
    s.submissions = s.submissions.filter(q => q.matchId !== m.id);
    const { statements, events } = apply(db, s, actor, rng, () => { m.result = x.result; });
    return { value: { events, matchId: m.id }, statements: [
      db.prepare("UPDATE submissions SET status = 'confirmed' WHERE id = ?").bind(submission), ...statements,
      history(db, actor, "score confirmed", { tournament: s.id, match: m.id, label: name, before, after })] };
  });
}

export async function dispute(db: D1Database, submission: number, actor: Actor): Promise<{ events: Event[]; matchId: number }> {
  return change(db, await owner(db, "submissions", submission, actor), actor, s => {
    const x = openSubmission(s, submission), m = matchIn(s, x.matchId);
    mustOppose(s, m, x, actor);
    if (x.status === "disputed") throw new RuleError("That score is already disputed. An organizer will settle it.");
    return { value: { events: [{ type: "needsOrganizer", reason: "dispute", matchId: m.id }], matchId: m.id }, statements: [
      db.prepare("UPDATE submissions SET status = 'disputed' WHERE id = ?").bind(submission),
      history(db, actor, "score disputed", { tournament: s.id, match: m.id, label: label(s, m), before: resultText(s, m, x.result) })] };
  });
}

/** Throws out a waiting or disputed score. Any earlier confirmed result stands. */
export async function rejectSubmission(db: D1Database, submission: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  await change(db, await owner(db, "submissions", submission, actor), actor, s => {
    const x = openSubmission(s, submission), m = matchIn(s, x.matchId);
    return { value: undefined, statements: [
      db.prepare("UPDATE submissions SET status = 'rejected' WHERE id = ?").bind(submission),
      history(db, actor, "score rejected", { tournament: s.id, match: m.id, label: label(s, m), before: resultText(s, m, x.result) })] };
  });
}

export async function voidResult(db: D1Database, matchId: number, actor: Actor, rng: Rng): Promise<{ events: Event[] }> {
  mustOrganize(actor);
  return change(db, await owner(db, "matches", matchId, actor), actor, s => {
    const m = matchIn(s, matchId), before = resultText(s, m, m.result), name = label(s, m);
    if (!m.result) throw new RuleError("That match has no result to void.");
    s.submissions = s.submissions.filter(x => x.matchId !== matchId);
    const { statements, events } = apply(db, s, actor, rng, () => { m.result = null; });
    return { value: { events }, statements: [...statements, history(db, actor, "result voided", { tournament: s.id, match: matchId, label: name, before })] };
  });
}

/** Puts a team through when a knockout match has no winner. */
export async function decide(db: D1Database, matchId: number, side: Side, actor: Actor, rng: Rng): Promise<{ events: Event[] }> {
  mustOrganize(actor);
  return change(db, await owner(db, "matches", matchId, actor), actor, s => {
    const m = matchIn(s, matchId);
    if (!needsWinner(m) || !m.result) throw new RuleError("Only a knockout match with a result can be decided this way.");
    const { through: _, ...plain } = m.result, before = resultText(s, m, m.result);
    if (knockoutWinner(plain)) throw new RuleError("That match already has a winner.");
    const { statements, events } = apply(db, s, actor, rng, () => { m.result = { ...plain, through: side }; });
    return { value: { events }, statements: [...statements, history(db, actor, "winner decided by organizer", { tournament: s.id, match: matchId, label: label(s, m), before, after: resultText(s, m, m.result) })] };
  });
}

/** Records the organizer's order for teams that every tie-break leaves level. teams are listed best first. */
export async function settleOrder(db: D1Database, id: number, teams: number[], actor: Actor, rng: Rng): Promise<{ events: Event[] }> {
  mustOrganize(actor);
  return change(db, id, actor, s => {
    const seeds = teams.map(t => s.seeds.find(x => x.team === t)?.seed ?? 0), wanted = new Set(seeds);
    const both = tables(s), second = both.some(t => t.stage === "second"), all = both.filter(t => t.complete && (!second || t.stage === "second")), level = new Set<number>();
    const saved = seeds.map(x => (second ? x + SECOND_STAGE : x));
    for (const t of all) t.rows.forEach((r, i) => {
      const cluster = levelAt(t.rows, i);
      if (cluster && wanted.has(r.team)) for (const c of cluster) level.add(c);
    });
    if (wanted.size !== teams.length || !wanted.size || level.size !== wanted.size || seeds.some(x => !level.has(x)))
      throw new RuleError("List every team that is level, and only those, once all their games are in.");
    const { statements, events } = apply(db, s, actor, rng, () => { s.orders = [...s.orders.filter(o => !o.some(x => saved.includes(x))), saved]; });
    return { value: { events }, statements: [
      db.prepare("UPDATE tournaments SET orders = ? WHERE id = ?").bind(JSON.stringify(s.orders), id), ...statements,
      history(db, actor, "level teams put in order", { tournament: id, after: seeds.map(x => seedName(s, x)).join(", ") })] };
  });
}

export async function withdrawTeam(db: D1Database, id: number, team: number, actor: Actor, rng: Rng): Promise<{ events: Event[] }> {
  mustOrganize(actor);
  return change(db, id, actor, s => {
    const seed = s.seeds.find(x => x.team === team);
    if (!seed) throw new RuleError("That team hasn't been drawn into this tournament. Remove it instead.");
    const name = seedName(s, seed.seed);
    if (seed.withdrawn) throw new RuleError(`${name} has already withdrawn.`);
    if (s.status === "finished") throw new RuleError("That tournament has already finished.");
    if (s.seeds.filter(x => !x.withdrawn).length <= 2) throw new RuleError("That would leave one team. Cancel the tournament instead.");
    const mine = s.matches.filter(m => m.home === seed.seed || m.away === seed.seed), knockouts = s.matches.some(isKnockout);
    const second = s.matches.some(m => m.stage === "second" || m.stage === "playin");
    if (knockouts && !stillIn(s, seed.seed)) throw new RuleError(`${name} is already out of the knockouts.`);
    if (!knockouts && second && !inSecondStage(s, seed.seed)) throw new RuleError(`${name} is already out, because it didn't reach the second stage.`);
    const games = mine.filter(m => !isKnockout(m)), played = games.filter(m => m.result).length;
    const how = knockouts ? "knockout" : second ? "second" : played * 2 < games.length ? "void" : "walkovers";
    const { statements, events } = apply(db, s, actor, rng, () => {
      seed.withdrawn = how;
      s.submissions = s.submissions.filter(x => !mine.some(m => m.id === x.matchId));
      if (how === "walkovers" || how === "second") for (const m of games) if (!m.result && counts(s, m)) m.result = { outcome: m.home === seed.seed ? "away" : "home", walkover: true };
    });
    const meaning = { void: "its results no longer count", walkovers: "its remaining games are walkovers", second: "its remaining games are walkovers", knockout: "its opponent goes through" }[how];
    return { value: { events }, statements: [
      db.prepare("UPDATE seeds SET withdrawn = ? WHERE tournament_id = ? AND seed = ?").bind(how, id, seed.seed),
      db.prepare("UPDATE submissions SET status = 'replaced' WHERE status IN ('pending', 'disputed') AND match_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(mine.map(m => m.id))),
      ...statements, history(db, actor, "team withdrawn", { tournament: id, after: `${name}: ${meaning}` })] };
  });
}

function mustBeOpen(s: State): void {
  if (!s.settings.conditions) throw new RuleError("Venues and conditions are switched off for this tournament.");
  if (s.settings.conditionsLocked) throw new RuleError("Venues and conditions are locked for this tournament. Unlock them first.");
}
const changeable = (s: State, m: Match) => counts(s, m) && !m.result && !s.submissions.some(x => x.matchId === m.id);

async function changeConditions(db: D1Database, matchId: number, actor: Actor, pick: (s: State, m: Match) => Conditions, what: string): Promise<Conditions> {
  mustOrganize(actor);
  return change(db, await owner(db, "matches", matchId, actor), actor, s => {
    const m = matchIn(s, matchId);
    mustBeOpen(s);
    if (!changeable(s, m)) throw new RuleError("That match has a result, so its conditions can't change.");
    const next = pick(s, m);
    return { value: next, statements: [
      db.prepare("UPDATE matches SET conditions = ? WHERE id = ?").bind(JSON.stringify(next), matchId),
      history(db, actor, what, { tournament: s.id, match: matchId, label: label(s, m), before: m.conditions && conditionsText(m.conditions), after: conditionsText(next) })] };
  });
}

export const setConditions = (db: D1Database, matchId: number, patch: Partial<Conditions>, actor: Actor): Promise<Conditions> =>
  changeConditions(db, matchId, actor, (s, m) => {
    const o = s.options, lists = { venue: o.venues.map(v => v.n), pitch: o.pitches, age: o.ages, cracks: o.cracks, hardness: o.hardness };
    const next = { ...m.conditions, ...patch } as Conditions;
    for (const k of Object.keys(lists) as (keyof Conditions)[]) {
      if (!next[k]) throw new RuleError(`Choose the ${k === "age" ? "pitch age" : k}.`);
      if (patch[k] !== undefined && !lists[k].includes(patch[k])) throw new RuleError(`"${patch[k].slice(0, 40)}" isn't on the ${k === "age" ? "pitch age" : k} list.`);
    }
    return next;
  }, "conditions changed");

export const reroll = (db: D1Database, matchId: number, actor: Actor, rng: Rng): Promise<Conditions> =>
  changeConditions(db, matchId, actor, s => generate(s.options, rng, s.settings, venuesUsed(s)), "conditions redrawn");

/** Redraws every match not played yet. Returns how many changed. */
export async function rerollAll(db: D1Database, id: number, actor: Actor, rng: Rng): Promise<number> {
  mustOrganize(actor);
  return change(db, id, actor, s => {
    mustBeOpen(s);
    const todo = s.matches.filter(m => changeable(s, m)), used = s.matches.filter(m => !todo.includes(m)).flatMap(m => m.conditions?.venue ?? []);
    if (!todo.length) throw new RuleError("There are no unplayed matches to redraw.");
    const next = todo.map(m => { const conditions = generate(s.options, rng, s.settings, used); used.push(conditions.venue); return { id: m.id, conditions }; });
    const list = (of: (m: Match, i: number) => Conditions | null) => todo.map((m, i) => { const c = of(m, i); return `${label(s, m)}: ${c ? conditionsText(c) : "none"}`; }).join("\n");
    return { value: todo.length, statements: [
      db.prepare("UPDATE matches SET conditions = j.value->>'conditions' FROM json_each(?) j WHERE matches.id = j.value->>'id'").bind(JSON.stringify(next)),
      db.prepare("UPDATE tournaments SET planned = '{}' WHERE id = ?").bind(id),
      history(db, actor, "all unplayed conditions redrawn", { tournament: id, before: list(m => m.conditions), after: list((_, i) => next[i]!.conditions) })] };
  });
}
