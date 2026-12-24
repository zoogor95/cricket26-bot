import { TROPHIES, type TrophyKind } from "../../public/trophy.js";
import type { Conditions } from "../core/conditions.ts";
import { other, type Format, type Result, type Side } from "../core/model.ts";
import { formatInnings } from "../core/score.ts";
import { gamesEach, type Settings } from "../core/settings.ts";
import type { Cabinet } from "../services/cabinet.ts";
import { SITTING_OUT, type Ranked } from "../services/ranking.ts";
import type { Average, HighLow, Stats, Won } from "../services/stats.ts";
import { counts, finalRound, finalSeries, listed, matchLabel, needsWinner, playoffNames, playoffStyle, roundName, sectionName, standing, tables, wonBy } from "../services/progress.ts";
import { headline } from "../services/results.ts";
import { conditionsText, entryOf, seedName, started, type Match, type Past, type State } from "../services/store.ts";

/** id is null for a seed that hasn't been drawn. */
export type TeamView = { id: number | null; name: string; player: string | null; image: number | null };
export type Head = { tournament: string | null; logo: number | null; title: string; page?: [number, number] };
/** where is the venue and conditions. scores are in the same order as the teams. */
export type MatchLine = { home: TeamView; away: TeamView | null; scores: [string, string] | null; note: string | null; winner: Side | null; where: string | null; /** Which match this is, where the round's name doesn't say. */ name?: string };
export type TableRow = { team: TeamView; played: number; won: number; lost: number; tied: number; drawn: number; noResult: number; points: number; rate: string; level: boolean; withdrawn: boolean };

export type Announcement = { kind: "announcement"; head: Head; banner: number | null; facts: [string, string][]; groups: { title: string | null; teams: TeamView[] }[] };
export type Fixtures = { kind: "fixtures"; head: Head; sections: { title: string; resting: string[]; matches: MatchLine[] }[] };
export type DrawView = { kind: "draw"; head: Head; seed: number; team: TeamView; group: string | null; left: number };
export type ResultView = { kind: "result"; head: Head; first: { team: TeamView; innings: string[] }; second: { team: TeamView; innings: string[] }; winner: "first" | "second" | null; headline: string; pending: boolean; where: string | null };
export type TableView = { kind: "table"; head: Head; rateName: "NRR" | "Ratio"; /** Which matches the rate leaves out. */ note: string | null; groups: { title: string | null; through: number; rows: TableRow[] }[] };
export type BracketView = { kind: "bracket"; head: Head; rounds: { title: string; matches: (MatchLine | null)[] }[]; third: MatchLine | null };
export type Winner = { kind: "winner"; head: Head; banner: number | null; champion: TeamView; runnerUp: TeamView | null; how: string };
export type CabinetView = { kind: "cabinet"; head: Head; team: TeamView; record: [string, number][]; items: { place: 1 | 2; tournament: string; format: string; kind: TrophyKind; season: number | null; player: string | null; date: string; month: string }[] };
export type ConditionsView = { kind: "conditions"; head: Head; conditions: Conditions };
export type RankingView = { kind: "ranking"; head: Head; note: string | null; rows: { team: TeamView; place: number | null; rating: string; played: string; latest: string }[] };
/** averages are written with the number of innings, like "143.5 (14)". chases have chasing first, then defending, like "70% (7/10)". */
export type StatsView = { kind: "stats"; head: Head; recordNotes: string[]; averageNotes: string[]; records: { title: string; rows: { team: TeamView; score: string; detail: string }[] }[]; averages: { team: TeamView; first: string; second: string }[]; chaseNotes: string[]; chases: { team: TeamView; first: string; second: string }[] };
export const STATS = { highest: "Highest scores", lowest: "Lowest scores", averages: "Average totals", chasing: "Chasing and defending" } as const;
export type View = StatsView | RankingView | Announcement | Fixtures | DrawView | ResultView | TableView | BracketView | Winner | CabinetView | ConditionsView;

export const FORMAT_NAMES: Record<Format, string> = { T10: "T10", T20: "T20", FORTY: "40 Over", TEST: "Test" };
export const STRUCTURE_NAMES = { RR: "Round robin", RR_PLAYOFFS: "Round robin, then playoffs", TWO_RR: "Two round robins, then playoffs", GROUPS_KO: "Groups, then knockouts", KO: "Knockout" } as const;
/** How a tournament was played, or that nobody knows. */
export const structureText = (s: Pick<State, "structure" | "past">) => (s.past?.champion ? "No scores recorded" : STRUCTURE_NAMES[s.structure]);
export const PLAYOFF_STYLES = { semis: "Semi-finals", ipl: "Qualifiers and Eliminator (IPL)", steps: "Step by step", five: "Five teams (Qualifiers and Eliminators)" } as const;
const groupName = (n: number) => `Group ${"ABCDE"[n]}`;

const head = (s: State, title: string): Head => ({ tournament: s.name, logo: s.image, title });
function team(s: State, seed: number): TeamView {
  const e = entryOf(s, seed);
  return e ? { id: e.team, name: e.name, player: e.playerName, image: e.image } : { id: null, name: `Seed ${seed}`, player: null, image: null };
}
const innings = (r: Result, side: Side) => (r.score?.[side] ?? []).map(formatInnings);

function line(s: State, m: Match): MatchLine {
  const r = m.result, away = m.away === null ? null : team(s, m.away);
  const winner = r && wonBy(m, r);
  return { home: team(s, m.home), away, winner, where: m.conditions && conditionsText(m.conditions),
    scores: r?.score ? [innings(r, "home").join(" & "), innings(r, "away").join(" & ")] : null, note: r ? headline(s, m, r) : null };
}

export function announcement(s: State): Announcement {
  const groups = [...new Set(s.seeds.map(x => x.group))].sort((a, b) => (a ?? 0) - (b ?? 0));
  const each = s.structure === "GROUPS_KO" ? `Top ${s.settings.qualifiers} from each group` : s.structure === "RR_PLAYOFFS" ? `Top ${s.settings.playoffTeams}` : s.structure === "TWO_RR" ? `Top ${s.settings.secondTeams}, then top ${s.settings.playoffTeams}` : null, style = playoffStyle(s);
  const only = !!s.past?.champion, played: [string, string][] = s.past ? [[s.past.when ? "When" : "Played", pastDates(s.past)]] : [];
  return { kind: "announcement", head: head(s, s.past ? "Past tournament" : "New tournament"), banner: s.image,
    facts: [...played, ["Match format", FORMAT_NAMES[s.format]], [only ? "Results" : "Structure", structureText(s)], ...(only ? [] : [["Teams", String(s.seeds.length || s.entries.length)] as [string, string]]),
      ...(only ? [] : s.past ? [["Matches", String(s.matches.filter(m => counts(s, m) && !m.result?.uncounted).length)] as [string, string]] : s.matches.length ? [["Matches to start", String(s.matches.filter(m => m.away !== null).length)] as [string, string]] : []),
      ...(gamesEach(s) === null ? [] : [["Matches per team", String(gamesEach(s))] as [string, string]]), ...(each ? [["Qualify", each] as [string, string]] : []), ...(style !== "semis" ? [["Playoffs", PLAYOFF_STYLES[style]] as [string, string]] : []), ...(s.structure !== "RR" && s.settings.finalGames > 1 ? [["Final", `Best of ${s.settings.finalGames}`] as [string, string]] : [])],
    groups: s.past?.champion ? [{ title: "Champions", teams: [team(s, s.past.champion.first)] }, ...(s.past.champion.second === null ? [] : [{ title: "Runner-up", teams: [team(s, s.past.champion.second)] }])]
      : groups.length ? groups.map(g => ({ title: g === null ? null : groupName(g), teams: s.seeds.filter(x => x.group === g).map(x => team(s, x.seed)) }))
      : [{ title: null, teams: s.entries.map(e => ({ id: e.team, name: e.name, player: e.playerName, image: e.image })) }] };
}

/** All fixtures, or those that pick chooses. */
export function fixturesView(s: State, pick: (m: Match) => boolean = () => true, title = "Fixtures"): Fixtures {
  const sections = new Map<string, Fixtures["sections"][number]>();
  for (const m of s.matches.filter(m => pick(m) && (listed(s, m) || m.away === null))) {
    const name = sectionName(s, m), section = sections.get(name) ?? { title: name, resting: [], matches: [] };
    if (m.away === null) section.resting.push(team(s, m.home).name); else section.matches.push(line(s, m));
    sections.set(name, section);
  }
  for (const [name, section] of sections) {
    const m = s.matches.find(x => sectionName(s, x) === name);
    if (!m || needsWinner(m) || s.past) continue;
    const inStage = s.matches.filter(x => x.stage === m.stage && x.group === m.group), here = new Set(inStage.flatMap(x => [x.home, x.away])), playing = new Set(inStage.filter(x => x.round === m.round).flatMap(x => [x.home, x.away]));
    section.resting = s.seeds.filter(x => (m.stage === "second" ? here.has(x.seed) : x.group === m.group) && x.withdrawn !== "void" && !playing.has(x.seed)).map(x => team(s, x.seed).name);
  }
  return { kind: "fixtures", head: head(s, title), sections: [...sections.values()] };
}

export function drawView(s: State, seed: number): DrawView {
  const group = s.seeds.find(x => x.seed === seed)?.group ?? null;
  return { kind: "draw", head: head(s, "The draw"), seed, team: team(s, seed), group: group === null ? null : groupName(group), left: s.seeds.filter(x => x.team === null).length };
}

/** A match's result, or one still waiting to be confirmed. */
export function resultView(s: State, m: Match, r: Result = m.result!, pending = false): ResultView {
  const first = r.score?.battedFirst ?? "home", second = other(first), won = line(s, { ...m, result: r }).winner;
  const side = (x: Side) => ({ team: team(s, x === "home" ? m.home : m.away!), innings: innings(r, x) });
  return { kind: "result", head: head(s, matchLabel(s, m)), first: side(first), second: side(second), winner: won === null ? null : won === first ? "first" : "second",
    headline: headline(s, m, r), pending, where: m.conditions && conditionsText(m.conditions) };
}

export const signed = (n: number) => { const t = Math.abs(n).toFixed(3); return t === "0.000" ? t : (n < 0 ? "-" : "+") + t; };

/** Says which teams the table leaves out, and which shortened matches net run rate does. */
function leftOut(s: State): string | null {
  return [unlisted(s), shortenedOut(s)].filter(Boolean).join(" ") || null;
}
function unlisted(s: State): string | null {
  const names = (s.past?.unlisted ?? []).map(x => seedName(s, x));
  const cancelled = s.past ? s.seeds.filter(x => x.withdrawn === "void").map(x => seedName(s, x.seed)) : [];
  return [...(names.length ? [`Not in the table: ${names.join(", ")}. None of their matches had a result.`] : []), ...(cancelled.length ? [`Not in the table: ${cancelled.join(", ")}. Their matches don't count.`] : [])].join(" ") || null;
}
function shortenedOut(s: State): string | null {
  const all = s.matches.filter(m => m.result?.shortened && !needsWinner(m) && counts(s, m));
  if (all.length > 3) return `${all.length} matches were shortened, so they are left out of net run rate.`;
  return all.map(m => `${matchLabel(s, m)}, ${seedName(s, m.home)} v ${seedName(s, m.away!)}, was shortened, so it is left out of net run rate.`).join(" ") || null;
}

export function tableView(s: State): TableView {
  const through = s.structure === "GROUPS_KO" ? s.settings.qualifiers : s.structure === "RR_PLAYOFFS" || s.structure === "TWO_RR" ? s.settings.playoffTeams : 0, begun = started(s), all = tables(s);
  const title = (t: (typeof all)[number]) => (t.group !== null ? groupName(t.group) : s.structure !== "TWO_RR" ? null : t.stage === "second" ? "Second stage" : "First stage");
  return { kind: "table", head: head(s, "Table"), rateName: s.format === "TEST" ? "Ratio" : "NRR", note: leftOut(s), groups: (s.structure === "TWO_RR" ? all.reverse() : all).map(t => ({
    title: title(t), through: s.structure === "TWO_RR" && t.stage === "league" ? s.settings.secondTeams - (s.settings.secondQualifier ? 1 : 0) : through,
    rows: t.rows.map(r => ({ team: team(s, r.team), played: r.played, won: r.won, lost: r.lost, tied: r.tied, drawn: r.drawn, noResult: r.noResult, points: r.points,
      rate: s.format === "TEST" ? r.ratio.toFixed(3) : signed(r.nrr), level: begun && t.complete && r.level, withdrawn: !!s.seeds.find(x => x.seed === r.team)!.withdrawn })) })) };
}

/** The knockouts so far, with later rounds left open. Null if they haven't been reached. */
export function bracketView(s: State): BracketView | null {
  const all = s.matches.filter(m => m.stage === "knockout"), rounds: BracketView["rounds"] = [];
  if (!all.some(m => m.round === 1)) return null;
  const style = playoffStyle(s), last = finalRound(s), games = s.settings.finalGames;
  for (let round = 1; round <= last; round++) {
    const now = all.filter(m => m.round === round), names = style === "semis" ? null : playoffNames(s)[round - 1]!;
    const size = round === last ? Math.max(1, now.length) : names ? names.length : 2 ** (last - round), many = size > 1 && !!names;
    const title = round === last ? (games > 1 ? `Final, best of ${games}` : "Final") : names ? (many && round === 1 ? "First playoffs" : names[0]!) : size === 8 ? roundName(size) : `${roundName(size)}s`;
    const name = (slot: number) => (round === last ? (games > 1 ? `Game ${slot + 1}` : undefined) : many ? names![slot] : undefined);
    rounds.push({ title, matches: Array.from({ length: size }, (_, slot) => { const m = now.find(x => x.slot === slot), n = name(slot); return m ? { ...line(s, m), ...(n ? { name: n } : {}) } : null; }) });
  }
  const third = s.matches.find(m => m.stage === "third");
  return { kind: "bracket", head: head(s, "Knockouts"), rounds, third: third ? line(s, third) : null };
}

export function winnerView(s: State): Winner | null {
  const { champion, runnerUp } = standing(s);
  if (champion === null) return null;
  const winner = { kind: "winner" as const, head: head(s, "Champions"), banner: s.image, champion: team(s, champion), runnerUp: runnerUp === null ? null : team(s, runnerUp) };
  if (s.past?.champion) return { ...winner, how: "The scores aren't known" };
  const { games, wins } = finalSeries(s), final = s.structure === "RR" ? null : games.at(-1)!;
  const top = final ? null : tables(s)[0]!.rows.find(r => r.team === champion)!;
  return { ...winner, how: final ? (s.settings.finalGames > 1 ? `${seedName(s, champion)} won the final ${wins.get(champion)}-${runnerUp === null ? 0 : wins.get(runnerUp) ?? 0}` : headline(s, final, final.result!)) : `Top of the table with ${top!.points} points` };
}

export const TROPHY_CHOICES: Record<Settings["trophy"], string> = { format: "The format's own", IPL: TROPHIES.IPL, WORLD: TROPHIES.WORLD };
/** What a trophy's plate says beyond the match format, like "IPLxPSL edition, Season 4". Empty for a plain one. */
const editionText = (kind: TrophyKind, format: Format, season: number | null) => [...(kind === format ? [] : [TROPHIES[kind]]), ...(season === null ? [] : [`Season ${season}`])].join(", ");
export const edition = (s: Pick<State, "format" | "settings">): string => editionText(s.settings.trophy === "format" ? s.format : s.settings.trophy, s.format, s.settings.season);
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const day = (at: number) => { const d = new Date(at); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** When a past tournament was played, as closely as anyone knows. */
export const pastDates = (p: Pick<Past, "from" | "to" | "when">) => p.when ?? (p.from === null || p.from === p.to ? day(p.to) : `${day(p.from)} to ${day(p.to)}`);
export const finishedText = (at: number | null, past: Past | null) => past?.when ?? (at ? `Finished ${day(at)}` : null);

export function cabinetView(c: Cabinet): CabinetView {
  const item = (place: 1 | 2) => (t: Cabinet["trophies"][number]) => ({ place, tournament: t.tournament, format: [FORMAT_NAMES[t.format], editionText(t.kind, t.format, t.season)].filter(Boolean).join(", "), kind: t.kind, season: t.season, player: t.player, date: t.when ?? day(t.at),
    month: t.when ?? `${MONTH_NAMES[new Date(t.at).getUTCMonth()]} ${new Date(t.at).getUTCFullYear()}` });
  return { kind: "cabinet", head: { tournament: null, logo: null, title: "Trophy cabinet" }, team: { id: c.id, name: c.name, player: null, image: c.image },
    record: [["Titles", c.trophies.length], ["Runner-up", c.runnerUps.length], ["Played in", c.tournaments], ["Won", c.won], ["Lost", c.lost], ...(c.tied ? [["Tied", c.tied] as [string, number]] : []), ...(c.drawn ? [["Drawn", c.drawn] as [string, number]] : [])],
    items: [...c.trophies.map(item(1)), ...c.runnerUps.map(item(2))] };
}

export const conditionsView = (conditions: Conditions, title: string, tournament: string | null = null): ConditionsView =>
  ({ kind: "conditions", head: { tournament, logo: null, title }, conditions });

export const rankingView = (all: Ranked[], format?: Format): RankingView => ({ kind: "ranking", head: { tournament: null, logo: null, title: `${format ? FORMAT_NAMES[format] : "Overall"} ranking` },
  note: all.some(r => r.out) ? `Sitting out: missed the last ${SITTING_OUT} tournaments. The rating is kept until they play again.` : null,
  rows: all.map((r, i) => ({ place: r.out ? null : i + 1, team: { id: r.id, name: r.name, player: null, image: r.image }, rating: r.rating.toFixed(1), played: `${r.tournaments} of ${r.of}`, latest: r.latest.toFixed(1) })) });

const LOWEST = "Lowest scores are innings that were all out or used every over, leaving out shortened matches.";
/** tournament is its name, when the numbers are for one tournament. */
export function statsView({ scope, ...s }: Stats, tournament: string | null): StatsView {
  const one = (t: { id: number | null; name: string; image: number | null }): TeamView => ({ id: t.id, name: t.name, player: null, image: t.image }), mean = (a: Average) => (a.average === null ? "–" : `${a.average.toFixed(1)} (${a.innings})`);
  const rows = (all: HighLow[]) => all.map(x => ({ team: one(x.team), score: x.score, detail: `v ${x.against}${tournament ? "" : `, ${x.tournament}`}` }));
  const share = (w: Won) => (w.of ? `${Math.round((w.won / w.of) * 100)}% (${w.won}/${w.of})` : "–");
  const mixed = tournament || scope.format ? [] : ["This mixes every match format. Choose one for a fair comparison."];
  const tests = scope.format ? scope.format === "TEST" : [...s.highest, ...s.lowest].some(x => x.format === "TEST");
  return { kind: "stats", head: { tournament, logo: null, title: tournament ? "Statistics" : `${scope.overall ? "Overall" : "Ranked"}${scope.format ? ` ${FORMAT_NAMES[scope.format]}` : ""} statistics` },
    records: s.highest.length ? [{ title: STATS.highest, rows: rows(s.highest) }, { title: STATS.lowest, rows: rows(s.lowest) }] : [],
    averages: s.averages.map(r => ({ team: one(r.team), first: mean(r.first), second: mean(r.second) })),
    chases: s.chases.map(r => ({ team: one(r.team), first: share(r.chasing), second: share(r.defending) })),
    recordNotes: s.highest.length ? [...mixed, LOWEST] : [],
    chaseNotes: s.chases.length ? [...mixed, "Matches won batting second, and batting first. Tests, ties, walkovers and shortened matches are left out."] : [],
    averageNotes: s.averages.length ? [...mixed, `The number of innings is in brackets. A side batting second stops once it passes the target.${tests ? " In Tests, only each side's first innings counts." : ""} Shortened matches are left out.`] : [] };
}

/** Just one kind of statistic, or null if there is nothing for it. */
export function onlyStat(v: StatsView, type: keyof typeof STATS): StatsView | null {
  const none = { records: [], recordNotes: [], averages: [], averageNotes: [], chases: [], chaseNotes: [] };
  if (type === "averages") return v.averages.length ? { ...v, ...none, averages: v.averages, averageNotes: v.averageNotes } : null;
  if (type === "chasing") return v.chases.length ? { ...v, ...none, chases: v.chases, chaseNotes: v.chaseNotes } : null;
  const records = v.records.filter(r => r.title === STATS[type] && r.rows.length);
  return records.length ? { ...v, ...none, records, recordNotes: v.recordNotes.filter(n => type === "lowest" || n !== LOWEST) } : null;
}

/** Packs lists into pages holding at most max items, keeping each list together where it fits. */
function pack<T, I>(lists: T[], items: (t: T) => I[], withItems: (t: T, items: I[]) => T, max: number, maxLists = Infinity): T[][] {
  const out: T[][] = [];
  let room = 0;
  for (const list of lists) for (let from = 0, all = items(list); from === 0 || from < all.length; from += max) {
    const part = all.slice(from, from + max), cost = Math.max(1, part.length);
    if (cost > room || out.at(-1)!.length >= maxLists) { out.push([]); room = max; }
    out.at(-1)!.push(withItems(list, part));
    room -= cost;
  }
  return out;
}

/** Splits a view into cards that can be read on a phone. */
export function pages(v: View): View[] {
  let all: View[] = [v];
  if (v.kind === "fixtures") all = pack(v.sections, x => x.matches, (x, matches) => ({ ...x, matches }), 8, 4).map(sections => ({ ...v, sections }));
  if (v.kind === "table") all = pack(v.groups, x => x.rows, (x, rows) => ({ ...x, rows }), 16).map(groups => ({ ...v, groups }));
  if (v.kind === "bracket" && v.rounds[0]!.matches.length > 4) all = [{ ...v, rounds: v.rounds.slice(0, 1), third: null }, { ...v, rounds: v.rounds.slice(1) }];
  if (v.kind === "cabinet" && v.items.length > 7) all = Array.from({ length: Math.ceil(v.items.length / 7) }, (_, i) => ({ ...v, items: v.items.slice(i * 7, i * 7 + 7) }));
  if (v.kind === "ranking" && v.rows.length > 16) all = Array.from({ length: Math.ceil(v.rows.length / 16) }, (_, i) => ({ ...v, rows: v.rows.slice(i * 16, i * 16 + 16) }));
  if (v.kind === "stats") {
    const none = { records: [], recordNotes: [], averages: [], averageNotes: [], chases: [], chaseNotes: [] }, sixteen = <T>(rows: T[]) => Array.from({ length: Math.ceil(rows.length / 16) }, (_, i) => rows.slice(i * 16, i * 16 + 16));
    all = [...(v.records.length ? [{ ...v, ...none, records: v.records, recordNotes: v.recordNotes }] : []), ...sixteen(v.averages).map(averages => ({ ...v, ...none, averages, averageNotes: v.averageNotes })), ...sixteen(v.chases).map(chases => ({ ...v, ...none, chases, chaseNotes: v.chaseNotes }))];
  }
  if (!all.length) all = [v];
  return all.length === 1 ? all : all.map((p, i) => ({ ...p, head: { ...p.head, page: [i + 1, all.length] } }));
}
