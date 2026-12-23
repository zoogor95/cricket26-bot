import { firstRound, nextRound, type Pairing } from "../core/bracket.ts";
import { RuleError, type Rng } from "../core/model.ts";
import { knockoutWinner } from "../core/score.ts";
import { rankAcrossGroups, table, type Row } from "../core/standings.ts";
import { venuesUsed, withConditions, type NewMatch } from "./draw.ts";
import { seedName, type Match, type Stage, type State } from "./store.ts";

/** In these rows, team is a seed number. */
export type GroupTable = { group: number | null; rows: Row[]; complete: boolean };
export type Event =
  | { type: "result"; matchId: number } | { type: "table" }
  | { type: "round"; stage: Stage; round: number; redrawn: boolean }
  | { type: "won"; champion: number; runnerUp: number | null }
  | { type: "needsOrganizer"; reason: "level"; seeds: number[] }
  | { type: "needsOrganizer"; reason: "dispute" | "knockout"; matchId: number };

export const isKnockout = (m: Pick<Match, "stage">) => m.stage === "knockout" || m.stage === "third";
const voided = (s: State, seed: number | null) => s.seeds.find(x => x.seed === seed)?.withdrawn === "void";
/** Whether a match still counts: byes and games against a team whose results were voided don't. */
export const counts = (s: State, m: Match) => m.away !== null && (isKnockout(m) || (!voided(s, m.home) && !voided(s, m.away)));
const busy = (s: State, m: Match) => !!m.result || s.submissions.some(x => x.matchId === m.id);

export function tables(s: State): GroupTable[] {
  if (s.structure === "KO") return [];
  const groups = s.structure === "GROUPS_KO" ? [...new Set(s.seeds.map(x => x.group!))].sort((a, b) => a - b) : [null];
  return groups.map(group => {
    const seeds = s.seeds.filter(x => x.group === group && x.withdrawn !== "void").map(x => x.seed);
    // When all but one team has withdrawn, no matches count and the group is over.
    const made = s.matches.filter(m => !isKnockout(m) && m.group === group), matches = made.filter(m => counts(s, m));
    const played = matches.filter(m => m.result).map(m => ({ home: m.home, away: m.away!, result: m.result! }));
    return { group, rows: table(seeds, played, s.format, s.settings.points, s.orders.flat()), complete: made.length > 0 && played.length === matches.length };
  });
}

/** Teams that can still qualify or win. */
const eligible = (s: State, t: GroupTable) => t.rows.filter(r => { const w = s.seeds.find(x => x.seed === r.team)!.withdrawn; return w === null || w === "knockout"; });

/** The level teams around a place in the table, or null if that place is settled. */
export function levelAt(rows: Row[], index: number): number[] | null {
  const at = rows[index];
  if (!at?.level) return null;
  const same = rows.filter(r => r.level && r.points === at.points && r.won === at.won && r.rate[0] * at.rate[1] === at.rate[0] * r.rate[1]);
  return same.length > 1 ? same.map(r => r.team) : null;
}

/** Seeds for the first knockout round, best first; or the level teams holding it up; or null while games remain. */
function qualifiers(s: State): { seeds: number[]; groupOf?: Map<number, number> } | { level: number[] } | null {
  const all = tables(s);
  if (!all.every(t => t.complete)) return null;
  const places = s.structure === "GROUPS_KO" ? s.settings.qualifiers : s.settings.playoffTeams;
  const lists = all.map(t => eligible(s, t));
  for (const rows of lists) for (let i = 0; i < places; i++) { const level = levelAt(rows, i); if (level) return { level }; }
  if (s.structure === "RR_PLAYOFFS") return { seeds: lists[0]!.slice(0, places).map(r => r.team) };
  const seeds: number[] = [];
  for (let i = 0; i < places; i++) seeds.push(...rankAcrossGroups(lists.flatMap(rows => rows[i] ?? []), s.format).map(r => r.team));
  return { seeds, groupOf: new Map(s.seeds.map(x => [x.seed, x.group!])) };
}

export const winnerOf = (m: Match): number | null => {
  if (m.away === null) return m.home;
  const side = m.result && knockoutWinner(m.result);
  return side ? (side === "home" ? m.home : m.away) : null;
};
export const loserOf = (m: Match) => (winnerOf(m) === m.home ? m.away! : m.home);
const inRound = (s: State, stage: Stage, round: number) => s.matches.filter(m => m.stage === stage && m.round === round).sort((a, b) => a.slot - b.slot);

export function roundName(size: number): string {
  return size === 1 ? "Final" : size === 2 ? "Semi-final" : size === 4 ? "Quarter-final" : `Round of ${size * 2}`;
}
export function matchLabel(s: State, m: Match): string {
  if (m.stage === "third") return "Third-place match";
  if (m.stage === "league") return `Round ${m.round}`;
  if (m.stage === "group") return `Group ${"ABCDE"[m.group!]}, round ${m.round}`;
  const size = inRound(s, "knockout", m.round).length;
  return size === 1 ? "Final" : `${roundName(size)} ${m.slot + 1}`;
}

/** Who won, once it is certain. */
export function standing(s: State): { champion: number | null; runnerUp: number | null } {
  const none = { champion: null, runnerUp: null };
  if (s.structure === "RR") {
    const t = tables(s)[0];
    if (!t?.complete) return none;
    const rows = eligible(s, t);
    if (!rows.length || levelAt(rows, 0)) return none;
    return { champion: rows[0]!.team, runnerUp: rows[1] && !levelAt(rows, 1) ? rows[1].team : null };
  }
  const last = Math.max(0, ...s.matches.filter(m => m.stage === "knockout").map(m => m.round)), final = inRound(s, "knockout", last);
  const champion = final.length === 1 ? winnerOf(final[0]!) : null;
  return champion === null ? none : { champion, runnerUp: loserOf(final[0]!) };
}
export const finished = (s: State) => standing(s).champion !== null && s.matches.every(m => m.stage !== "third" || m.result);

/** Brings the knockouts into line with the results, changing s. Refuses if that would change a match already scored. */
export function advance(s: State, rng: Rng): void {
  let nextId = Math.min(0, ...s.matches.map(m => m.id));
  const refuse = (m: Match): never => {
    const has = m.result ? "already has a result. Void that result first" : "has a score waiting to be confirmed. Void or settle that first";
    throw new RuleError(`This changes who plays in the ${matchLabel(s, m).toLowerCase()}, which ${has}.`);
  };
  const remove = (gone: Match[]) => {
    const blocked = gone.find(m => busy(s, m));
    if (blocked) refuse(blocked);
    s.matches = s.matches.filter(m => !gone.includes(m));
  };
  const conditions = (m: NewMatch) => {
    if (m.away === null) return null;
    const group = s.seeds.find(x => x.seed === m.home)?.group, key = m.round === 1 && group != null ? `1:g${group}` : `${m.round}:${m.slot}`;
    const planned = m.stage === "knockout" ? s.planned[key] : undefined;
    return planned ?? withConditions(s, [m], rng, venuesUsed(s))[0]!.conditions;
  };
  const sync = (stage: "knockout" | "third", round: number, pairs: Pairing[] | null) => {
    if (!pairs) return remove(s.matches.filter(m => isKnockout(m) && (stage === "third" ? m.stage === "third" : m.round >= round)));
    let now = inRound(s, stage, round);
    if (now.length && now.length !== pairs.length) { remove(s.matches.filter(m => isKnockout(m) && m.round >= round)); now = []; }
    if (!now.length) {
      for (const p of pairs) {
        const m: NewMatch = { stage, group: null, round, slot: p.slot, home: p.home, away: p.away, conditions: null, result: null };
        s.matches.push({ ...m, conditions: conditions(m), id: --nextId });
      }
      return;
    }
    const key = (a: number, b: number | null) => (b === null ? `${a}` : [a, b].sort((x, y) => x - y).join("-"));
    // With two matches or fewer the slots don't affect who meets next, so the same pairs are the same round.
    if (pairs.length <= 2 && new Set([...now.map(m => key(m.home, m.away)), ...pairs.map(p => key(p.home, p.away))]).size === pairs.length) return;
    const changed = now.filter((m, i) => m.home !== pairs[i]!.home || m.away !== pairs[i]!.away);
    if (!changed.length) return;
    const blocked = (stage === "knockout" && round === 1 ? s.matches.filter(isKnockout) : changed).find(m => busy(s, m));
    if (blocked) refuse(blocked);
    for (const m of changed) {
      const p = pairs[m.slot]!;
      m.home = p.home; m.away = p.away;
      if (p.away === null) m.conditions = null;
      else m.conditions ??= conditions(m);
    }
  };
  /** A withdrawn team gives its opponent a walkover. */
  const walkovers = (matches: Match[]) => {
    const gone = (seed: number | null) => !!s.seeds.find(x => x.seed === seed)?.withdrawn;
    for (const m of matches) if (m.away !== null && !m.result && (gone(m.home) || gone(m.away)))
      m.result = gone(m.home) && gone(m.away) ? { outcome: "none", through: "home" } : { outcome: gone(m.home) ? "away" : "home", walkover: true };
  };

  if (s.structure === "RR") return;
  if (s.structure !== "KO") {
    const q = qualifiers(s);
    sync("knockout", 1, q && "seeds" in q ? firstRound(q.seeds, q.groupOf) : null);
  }
  for (let round = 1; ; round++) {
    const now = inRound(s, "knockout", round);
    if (!now.length) break;
    walkovers(now);
    if (now.length === 1) break;
    const winners = now.map(winnerOf), settled = winners.every(w => w !== null);
    sync("knockout", round + 1, settled ? nextRound(winners as number[]) : null);
    if (now.length === 2 && s.settings.thirdPlace && settled) {
      sync("third", round + 1, now.every(m => m.away !== null) ? [{ slot: 0, home: loserOf(now[0]!), away: loserOf(now[1]!) }] : null);
      walkovers(inRound(s, "third", round + 1));
    }
  }
}

/** What people should be told, given a tournament before and after a change. */
export function eventsBetween(old: State, s: State): Event[] {
  const events: Event[] = [], was = new Map(old.matches.map(m => [m.id, m]));
  const results = s.matches.filter(m => m.id > 0 && JSON.stringify(m.result) !== JSON.stringify(was.get(m.id)?.result ?? null));
  for (const m of results) if (m.result) events.push({ type: "result", matchId: m.id });
  const scrapped = old.matches.some(m => m.result && counts(old, m) && s.matches.some(x => x.id === m.id && !counts(s, x)));
  if (scrapped || results.some(m => !isKnockout(m)) || JSON.stringify(old.orders) !== JSON.stringify(s.orders)) events.push({ type: "table" });
  for (const m of results) if (isKnockout(m) && m.result && winnerOf(m) === null) events.push({ type: "needsOrganizer", reason: "knockout", matchId: m.id });
  const seen = new Set<string>();
  for (const m of s.matches.filter(isKnockout)) {
    const before = was.get(m.id), key = `${m.stage}:${m.round}`;
    if (seen.has(key) || (before && before.home === m.home && before.away === m.away)) continue;
    seen.add(key);
    events.push({ type: "round", stage: m.stage, round: m.round, redrawn: !!before || old.matches.some(x => x.stage === m.stage && x.round === m.round) });
  }
  const level = levelNow(s);
  if (level) events.push({ type: "needsOrganizer", reason: "level", seeds: level });
  const a = finished(old) ? standing(old) : null, b = finished(s) ? standing(s) : null;
  if (b && (a?.champion !== b.champion || a?.runnerUp !== b.runnerUp)) events.push({ type: "won", champion: b.champion!, runnerUp: b.runnerUp });
  return events;
}

/** Level teams the organizer has to put in order before the tournament can move on. */
export function levelNow(s: State): number[] | null {
  if (s.structure === "KO") return null;
  if (s.structure !== "RR") { const q = qualifiers(s); return q && "level" in q ? q.level : null; }
  const t = tables(s)[0];
  if (!t?.complete) return null;
  const rows = eligible(s, t);
  return levelAt(rows, 0) ?? levelAt(rows, 1);
}

export const sideName = (s: State, m: Match, side: "home" | "away") => (side === "home" ? seedName(s, m.home) : m.away === null ? "Bye" : seedName(s, m.away));
