import { PLAYOFF_NAMES, finalPairs, firstRound, nextRound, playoffRound, winsNeeded, type Pairing, type Playoffs } from "../core/bracket.ts";
import { RuleError, type Result, type Rng, type Side } from "../core/model.ts";
import { roundRobin } from "../core/schedule.ts";
import { knockoutWinner, leagueWinner } from "../core/score.ts";
import { rankAcrossGroups, table, type Row } from "../core/standings.ts";
import { venuesUsed, withConditions, type NewMatch } from "./draw.ts";
import { SECOND_STAGE, seedName, type Match, type Stage, type State } from "./store.ts";

/** In these rows, team is a seed number. */
export type GroupTable = { stage: "league" | "second" | "group"; group: number | null; rows: Row[]; complete: boolean };
export type Event =
  | { type: "result"; matchId: number } | { type: "table" }
  | { type: "round"; stage: Stage; round: number; redrawn: boolean }
  | { type: "second"; redrawn: boolean }
  | { type: "won"; champion: number; runnerUp: number | null }
  | { type: "needsOrganizer"; reason: "level"; seeds: number[] }
  | { type: "needsOrganizer"; reason: "dispute" | "knockout"; matchId: number };

export const isKnockout = (m: Pick<Match, "stage">) => m.stage === "knockout" || m.stage === "third";
/** Whether one of the teams has to go through, so a tie or no result isn't the end of it. */
export const needsWinner = (m: Pick<Match, "stage">) => isKnockout(m) || m.stage === "playin";
const voided = (s: State, seed: number | null) => s.seeds.find(x => x.seed === seed)?.withdrawn === "void";
/** Whether a match still counts: byes and games against a team whose results were voided don't. */
export const counts = (s: State, m: Match) => m.away !== null && (isKnockout(m) || (!voided(s, m.home) && !voided(s, m.away)));
/** Whether to list a match. A past tournament also lists the ones that were cancelled when a team left. */
export const listed = (s: State, m: Match) => counts(s, m) || (!!s.past && m.away !== null);
const busy = (s: State, m: Match) => !!m.result || s.submissions.some(x => x.matchId === m.id);

const seedsIn = (matches: Match[]) => [...new Set(matches.flatMap(m => [m.home, m.away].filter(x => x !== null)))];

/** Every league table. With two stages the first stage comes first, and the second follows once it has fixtures. */
export function tables(s: State): GroupTable[] {
  if (s.structure === "KO") return [];
  const played = (all: Match[]) => all.filter(m => m.result && counts(s, m)).map(m => ({ home: m.home, away: m.away!, result: m.result! }));
  const make = (stage: GroupTable["stage"], group: number | null, all: number[], carried: Match[] = []): GroupTable => {
    const seeds = all.filter(x => s.seeds.find(q => q.seed === x)!.withdrawn !== "void" && !s.past?.unlisted?.includes(x)), orders = s.orders.flat();
    // When all but one team has withdrawn, no matches count and the group is over.
    const made = s.matches.filter(m => m.stage === stage && m.group === group), matches = made.filter(m => counts(s, m));
    const manual = stage === "second" ? orders.filter(x => x > SECOND_STAGE).map(x => x - SECOND_STAGE) : orders;
    return { stage, group, rows: table(seeds, played([...carried, ...made]), s.format, s.settings.points, manual), complete: made.length > 0 && matches.every(m => m.result) };
  };
  if (s.structure === "GROUPS_KO") return [...new Set(s.seeds.map(x => x.group!))].sort((a, b) => a - b).map(g => make("group", g, s.seeds.filter(x => x.group === g).map(x => x.seed)));
  const first = make("league", null, s.seeds.map(x => x.seed)), through = seedsIn(s.matches.filter(m => m.stage === "second")).sort((a, b) => a - b);
  if (!through.length) return [first];
  const league = s.matches.filter(m => m.stage === "league"), inIt = (m: Match) => [through.includes(m.home), through.includes(m.away!)];
  const carried = s.settings.carry === "all" ? league.filter(m => inIt(m).some(Boolean)) : s.settings.carry === "between" ? league.filter(m => inIt(m).every(Boolean)) : [];
  return [first, make("second", null, through, carried)];
}

/** Teams that can still qualify or win. */
const eligible = (s: State, t: GroupTable) => t.rows.filter(r => { const w = s.seeds.find(x => x.seed === r.team)!.withdrawn; return w === null || w === "knockout" || (w === "second" && t.stage === "league"); });

/** The level teams around a place in the table, or null if that place is settled. */
export function levelAt(rows: Row[], index: number): number[] | null {
  const at = rows[index];
  if (!at?.level) return null;
  const same = rows.filter(r => r.level && r.points === at.points && r.won === at.won && r.rate[0] * at.rate[1] === at.rate[0] * r.rate[1]);
  return same.length > 1 ? same.map(r => r.team) : null;
}

/** Seeds for the first knockout round, best first; or the level teams holding it up; or null while games remain. */
export function qualifiers(s: State): { seeds: number[]; groupOf?: Map<number, number> } | { level: number[] } | null {
  if (s.past?.entrants) return { seeds: s.past.entrants };
  const all = tables(s).filter(t => s.structure !== "TWO_RR" || t.stage === "second");
  if (!all.length || !all.every(t => t.complete)) return null;
  const places = s.structure === "GROUPS_KO" ? s.settings.qualifiers : s.settings.playoffTeams;
  const lists = all.map(t => eligible(s, t));
  for (const rows of lists) for (let i = 0; i < places; i++) { const level = levelAt(rows, i); if (level) return { level }; }
  if (s.structure !== "GROUPS_KO") return { seeds: lists[0]!.slice(0, places).map(r => r.team) };
  const seeds: number[] = [];
  for (let i = 0; i < places; i++) seeds.push(...rankAcrossGroups(lists.flatMap(rows => rows[i] ?? []), s.format).map(r => r.team));
  return { seeds, groupOf: new Map(s.seeds.map(x => [x.seed, x.group!])) };
}

/** The teams that play the second stage, with the two still to meet for its last place if there is a qualifier, or the level teams across the cut-off that hold it up, or null while games remain. */
export function secondStage(s: State): { seeds: number[]; playin?: [number, number] } | { level: number[] } | null {
  const t = tables(s)[0]!, cut = s.settings.secondTeams;
  if (!t.complete) return null;
  const rows = eligible(s, t), seeds = rows.map(r => r.team), playin = s.settings.secondQualifier && rows.length > cut;
  for (const line of playin ? [cut - 1, cut + 1] : [cut]) { const level = levelAt(rows, line - 1); if (level?.includes(seeds[line]!)) return { level }; }
  return playin ? { seeds: seeds.slice(0, cut - 1), playin: [seeds[cut - 1]!, seeds[cut]!] } : { seeds: seeds.slice(0, cut) };
}

/** Which side won a match, or goes through in a knockout. */
export const wonBy = (m: Pick<Match, "stage">, r: Result): Side | null => (needsWinner(m) ? knockoutWinner(r) : leagueWinner(r));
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

/** How the playoffs run. The special styles need four or five teams. If withdrawals leave fewer, five become the four-team playoffs, and four an ordinary bracket. */
export function playoffStyle(s: State): Playoffs {
  if (s.settings.playoffs === "semis" || (s.structure !== "RR_PLAYOFFS" && s.structure !== "TWO_RR")) return "semis";
  const second = seedsIn(s.matches.filter(m => m.stage === "second"));
  const left = s.seeds.filter(x => (x.withdrawn === null || x.withdrawn === "knockout") && (!second.length || second.includes(x.seed)));
  return left.length < 4 ? "semis" : s.settings.playoffs === "five" && left.length < 5 ? "ipl" : s.settings.playoffs;
}
/** The playoff matches of each round, by slot. */
export function playoffNames(s: State): string[][] {
  const names = PLAYOFF_NAMES[playoffStyle(s) as keyof typeof PLAYOFF_NAMES];
  return s.past?.replacement ? names.map((x, i) => (i === 1 ? [...x, "Replacement qualifier"] : x)) : names;
}
/** The round the final is in, once the knockouts exist. */
export const finalRound = (s: State): number => {
  const style = playoffStyle(s);
  return style === "semis" ? Math.max(1, Math.ceil(Math.log2(seedsIn(inRound(s, "knockout", 1)).length || 1))) : PLAYOFF_NAMES[style].length;
};
export const isFinal = (s: State, m: Match) => m.stage === "knockout" && m.round === finalRound(s);

/** The final's games so far, each side's wins, and who has won it. */
export function finalSeries(s: State): { games: Match[]; wins: Map<number, number>; winner: number | null } {
  const games = inRound(s, "knockout", finalRound(s)), wins = new Map<number, number>();
  for (const m of games) { const w = winnerOf(m); if (w !== null) wins.set(w, (wins.get(w) ?? 0) + 1); }
  return { games, wins, winner: [...wins].find(([, n]) => n >= winsNeeded(s.settings.finalGames))?.[0] ?? null };
}

const stageName = (s: State, m: Match) => (m.stage === "group" ? `Group ${"ABCDE"[m.group!]}` : m.stage === "second" ? "Second stage" : s.structure === "TWO_RR" ? "First stage" : null);
export function matchLabel(s: State, m: Match): string {
  if (m.stage === "third") return "Third-place match";
  if (m.stage === "playin") return "Second stage qualifier";
  if (m.stage !== "knockout") {
    const stage = stageName(s, m), which = s.past ? `match ${m.slot + 1}` : `round ${m.round}`;
    return stage ? `${stage}, ${which}` : which[0]!.toUpperCase() + which.slice(1);
  }
  if (isFinal(s, m)) return s.settings.finalGames > 1 ? `Final, game ${m.slot + 1}` : "Final";
  const style = playoffStyle(s);
  return style === "semis" ? `${roundName(inRound(s, "knockout", m.round).length)} ${m.slot + 1}` : playoffNames(s)[m.round - 1]![m.slot]!;
}
/** The heading a match is listed under. */
export function sectionName(s: State, m: Match): string {
  if (s.past && !counts(s, m)) return "Cancelled matches, not counted";
  if (!needsWinner(m) && s.past) return `${stageName(s, m) ?? "League"} matches`;
  if (m.stage !== "knockout") return matchLabel(s, m);
  if (isFinal(s, m)) return "Final";
  const name = roundName(inRound(s, "knockout", m.round).length);
  return playoffStyle(s) !== "semis" ? matchLabel(s, m) : name.startsWith("Round of") ? name : `${name}s`;
}

/** Who won, once it is certain. */
export function standing(s: State): { champion: number | null; runnerUp: number | null } {
  const none = { champion: null, runnerUp: null }, only = s.past?.champion;
  if (only) return { champion: only.first, runnerUp: only.second };
  if (s.structure === "RR") {
    const t = tables(s)[0];
    if (!t?.complete) return none;
    const rows = eligible(s, t);
    if (!rows.length || levelAt(rows, 0)) return none;
    return { champion: rows[0]!.team, runnerUp: rows[1] && !levelAt(rows, 1) ? rows[1].team : null };
  }
  const { games, winner } = finalSeries(s);
  return winner === null ? none : { champion: winner, runnerUp: games[0]!.home === winner ? games[0]!.away : games[0]!.home };
}
export const finished = (s: State) => standing(s).champion !== null && s.matches.every(m => m.stage !== "third" || m.result);

/** Whether a team in the knockouts can still win them, or has a match left to play. */
export function stillIn(s: State, seed: number): boolean {
  const mine = s.matches.filter(m => isKnockout(m) && (m.home === seed || m.away === seed)), last = mine.at(-1), q = last ? null : qualifiers(s);
  // The best teams in step-by-step playoffs wait for their first match.
  if (!last) return !!q && "seeds" in q && q.seeds.includes(seed);
  const winner = winnerOf(last);
  return mine.some(m => !m.result) || winner === null || winner === seed || (["ipl", "five"].includes(playoffStyle(s)) && last.round === 1 && last.slot === 0);
}

/** Whether a team is in the second stage, or can still reach it once the first stage is over. */
export function inSecondStage(s: State, seed: number): boolean {
  const has = (stage: Stage) => s.matches.some(m => m.stage === stage && (m.home === seed || m.away === seed));
  if (s.matches.some(m => m.stage === "second")) return has("second");
  const q = secondStage(s);
  return has("playin") || (!!q && "seeds" in q && q.seeds.includes(seed));
}

/** Brings the second stage and the knockouts into line with the results, changing s. Refuses if that would change a match already scored. */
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
  const style = playoffStyle(s), most = s.settings.finalGames;
  /** exact means the slots matter, or are games between the same two teams. Which side is home never does then. */
  const sync = (stage: "knockout" | "third", round: number, pairs: Pairing[] | null, exact = style !== "semis") => {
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
    if (exact && now.every((m, i) => key(m.home, m.away) === key(pairs[i]!.home, pairs[i]!.away))) return;
    // With two matches or fewer the slots don't affect who meets next, so the same pairs are the same round.
    if (!exact && pairs.length <= 2 && new Set([...now.map(m => key(m.home, m.away)), ...pairs.map(p => key(p.home, p.away))]).size === pairs.length) return;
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

  /** The final's games: as many as there are now, or enough for one side to win it. */
  const syncFinal = (round: number, pair: Pairing | null) => {
    if (most === 1 || !pair || pair.away === null) return sync("knockout", round, pair && [pair]);
    sync("knockout", round, finalPairs(pair, inRound(s, "knockout", round).length || winsNeeded(most)), true);
  };
  /** Adds a deciding game while the sides are level, and takes it away when it is no longer needed. */
  const settleFinal = (round: number) => {
    const start = inRound(s, "knockout", round);
    walkovers(start);
    if (most === 1 || start[0]!.away === null) return;
    for (let n = winsNeeded(most); ; n++) {
      const now = inRound(s, "knockout", round), games = now.slice(0, n), wins = games.map(winnerOf);
      const over = n === most || wins.includes(null) || wins.some(w => wins.filter(x => x === w).length >= winsNeeded(most));
      if (over) return remove(now.slice(n));
      if (now.length > n) continue;
      const p = finalPairs({ slot: 0, home: start[0]!.home, away: start[0]!.away }, n + 1)[n]!, m: NewMatch = { stage: "knockout", group: null, round, slot: n, home: p.home, away: p.away, conditions: null, result: null };
      s.matches.push({ ...m, conditions: conditions(m), id: --nextId });
      walkovers(inRound(s, "knockout", round));
    }
  };
  const syncSecond = () => {
    const q = secondStage(s), later = () => s.matches.filter(m => m.stage === "second" || isKnockout(m));
    let seeds = q && "seeds" in q ? q.seeds : null, playin = s.matches.find(m => m.stage === "playin");
    const pair = q && "seeds" in q ? q.playin : undefined;
    if (playin && !(pair?.includes(playin.home) && pair.includes(playin.away!))) { remove([...later(), playin]); playin = undefined; }
    if (pair) {
      if (!playin) {
        const m: NewMatch = { stage: "playin", group: null, round: 1, slot: 0, home: pair[0], away: pair[1], conditions: null, result: null };
        playin = { ...withConditions(s, [m], rng)[0]!, id: --nextId };
        s.matches.push(playin);
      }
      walkovers([playin]);
      const winner = winnerOf(playin);
      seeds = winner === null ? null : [...seeds!, winner];
    }
    const now = s.matches.filter(m => m.stage === "second");
    if (seeds && now.length && seedsIn(now).sort().join() === [...seeds].sort().join()) return;
    remove(later());
    if (!seeds || seeds.length < 2) return;
    const fresh: NewMatch[] = roundRobin(seeds, s.settings.secondDouble).flatMap((pairs, r) => pairs.map(([home, away], slot) => ({ stage: "second", group: null, round: r + 1, slot, home, away, conditions: null, result: null })));
    s.matches.push(...withConditions(s, fresh, rng).map(m => ({ ...m, id: --nextId })));
    walkovers(s.matches.filter(m => m.stage === "second"));
  };

  if (s.structure === "RR") return;
  // What was recorded of a past tournament stays as it was, whatever its table says.
  if (s.structure === "TWO_RR" && !s.past) syncSecond();
  if (s.structure !== "KO" && !(s.past && style === "semis")) {
    const q = qualifiers(s), seeds = q && "seeds" in q ? q : null;
    if (seeds && style !== "semis") sync("knockout", 1, playoffRound(style, 1, seeds.seeds, () => 0, () => 0));
    else if (seeds?.seeds.length === 2) syncFinal(1, firstRound(seeds.seeds)[0]!);
    else sync("knockout", 1, seeds && firstRound(seeds.seeds, seeds.groupOf));
  }
  for (let round = 1; ; round++) {
    const now = inRound(s, "knockout", round), last = finalRound(s);
    if (!now.length) break;
    if (round === last) { settleFinal(round); break; }
    walkovers(now);
    const winners = now.map(winnerOf), settled = winners.every(w => w !== null), q = style === "semis" ? null : qualifiers(s);
    const won = (r: number, slot: number) => winnerOf(inRound(s, "knockout", r)[slot]!), lost = (r: number, slot: number) => (won(r, slot) === null ? null : loserOf(inRound(s, "knockout", r)[slot]!));
    const again = s.past?.replacement, decider = (r: number, slot: number) => won(r, again && r === 2 ? 1 : slot);
    const next = style === "semis" ? (settled ? nextRound(winners as number[]) : null) : playoffRound(style, round + 1, (q as { seeds: number[] }).seeds, decider, lost);
    if (again && round === 1) next?.push({ slot: 1, ...again });
    if (round + 1 === last) syncFinal(round + 1, next && next[0]!); else sync("knockout", round + 1, next);
    if (style === "semis" && now.length === 2 && s.settings.thirdPlace && settled) {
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
  if (scrapped || results.some(m => !needsWinner(m)) || JSON.stringify(old.orders) !== JSON.stringify(s.orders)) events.push({ type: "table" });
  for (const m of results) if (needsWinner(m) && m.result && winnerOf(m) === null) events.push({ type: "needsOrganizer", reason: "knockout", matchId: m.id });
  const seen = new Set<string>();
  for (const m of s.matches.filter(needsWinner)) {
    const before = was.get(m.id), key = `${m.stage}:${m.round}`;
    if (seen.has(key) || (before && before.home === m.home && before.away === m.away)) continue;
    seen.add(key);
    events.push({ type: "round", stage: m.stage, round: m.round, redrawn: !!before || old.matches.some(x => x.stage === m.stage && x.round === m.round) });
  }
  const second = (x: State) => x.matches.filter(m => m.stage === "second").map(m => m.id);
  if (second(s).some(id => id < 0)) events.push({ type: "second", redrawn: second(old).length > 0 });
  const level = levelNow(s);
  if (level) events.push({ type: "needsOrganizer", reason: "level", seeds: level });
  const a = finished(old) ? standing(old) : null, b = finished(s) ? standing(s) : null;
  if (b && (a?.champion !== b.champion || a?.runnerUp !== b.runnerUp)) events.push({ type: "won", champion: b.champion!, runnerUp: b.runnerUp });
  return events;
}

/** Level teams the organizer has to put in order before the tournament can move on. */
export function levelNow(s: State): number[] | null {
  if (s.structure === "KO") return null;
  if (s.structure === "TWO_RR" && !s.past && !s.matches.some(m => m.stage === "second")) { const q = secondStage(s); return q && "level" in q ? q.level : null; }
  if (s.structure !== "RR") { const q = qualifiers(s); return q && "level" in q ? q.level : null; }
  const t = tables(s)[0];
  if (!t?.complete) return null;
  const rows = eligible(s, t);
  return levelAt(rows, 0) ?? levelAt(rows, 1);
}

export const sideName = (s: State, m: Match, side: "home" | "away") => (side === "home" ? seedName(s, m.home) : m.away === null ? "Bye" : seedName(s, m.away));
