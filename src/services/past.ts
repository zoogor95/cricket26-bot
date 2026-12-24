import { FORMAT_NAMES, STRUCTURE_NAMES, bracketView, day, edition, pastDates, signed, structureText, tableView, winnerView, type BracketView, type TableView } from "../cards/views.ts";
import { finalPairs, firstRound, winsNeeded, type Pairing } from "../core/bracket.ts";
import { RuleError, other, type Format, type Outcome, type Result, type Score, type Side, type Structure } from "../core/model.ts";
import { knockoutWinner, parseInnings } from "../core/score.ts";
import { defaultSettings, gamesEach, validate } from "../core/settings.ts";
import { readWords, ruleLabels } from "../discord/settings.ts";
import { advance, counts, finished, isKnockout, levelNow, matchLabel, needsWinner, playoffStyle, qualifiers, secondStage, standing, tables } from "./progress.ts";
import { judge, type Input } from "./results.ts";
import { keyOf, named, tidy } from "./setup.ts";
import { SECOND_STAGE, entryOf, mustOrganize, seedName, starterOptions, type Actor, type Match, type Stage, type State } from "./store.ts";
import { knownTeams, saveWhole, type KnownTeam, type PoolRow } from "./transfer.ts";

/** What adding a past tournament would save. notes are kept with it. warnings are only for whoever is adding it. */
export type Check = {
  name: string; format: string; structure: string; dates: string; teams: number; results: number; /** What the champions win, like "T20, Season 6". */ trophy: string; champion: string; runnerUp: string | null; how: string;
  table: TableView | null; bracket: BracketView | null; notes: string[]; warnings: string[];
};
type Part = "first" | "playin" | "second" | "knockout";
type Line = { at: number; text: string; part: Part; cells: string[] };
type Team = { short: string; name: string; owner: string | null };
/** One result as written: seeds, and what to record with the first side at home. */
type Game = { n: number; part: Part; group: number | null; home: number; away: number; input: Input; superOver: boolean; replacement: boolean };

const fail = (why: string): never => { throw new RuleError(why); };
/** Runs fn, saying where in the text a broken rule was found. */
function within<T>(where: string, fn: () => T): T {
  try { return fn(); } catch (e) { if (e instanceof RuleError) throw new RuleError(`${where}: ${e.message}`); throw e; }
}
const HEADINGS: [RegExp, Part | "teams"][] = [
  [/^teams$/i, "teams"], [/^(league|groups?|matches|results|first stage|round one)$/i, "first"], [/^(second stage )?qualifier$/i, "playin"],
  [/^(second stage|second round|round two)$/i, "second"], [/^(playoffs?|knockouts?)$/i, "knockout"]];
const PLAYOFF_WORD = /^(final|semi-?finals?|quarter-?finals?|third[ -]place( match)?|eliminator( [12])?|qualifier [12]|playoffs?|knockouts?)$/i;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const nth = (n: number) => `${n}${["th", "st", "nd", "rd"][n] ?? "th"}`;
const noon = (text: string, what: string): number => {
  const at = Date.parse(`${text}T12:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(text) || !Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== text) fail(`${what} needs a real date, written like 2023-10-02.`);
  if (at > Date.now() + 86_400_000) fail(`${what} is in the future. This is for tournaments that are over.`);
  return at;
};

/** Reads when it finished: a date, or roughly, like "before 2023-10-02". to only puts a rough one in order. */
function finish(text: string): { to: number; when?: string } {
  const [, how, a, b] = /^(before|after|between) (\S+)(?: and (\S+))?$/i.exec(text) ?? [], word = how?.toLowerCase(), example = 'Write Finished like 2023-10-02, before 2023-10-02, after 2023-10-02, or between 2023-10-02 and 2023-11-05.', DAY = 86_400_000;
  if (!word) return /^\d{4}-/.test(text) ? { to: noon(text, "Finished") } : fail(example);
  if ((word === "between") !== !!b) fail(example);
  const from = noon(a!, "Finished"), to = b ? noon(b, "Finished") : from + (word === "before" ? -DAY : DAY);
  if (b && from >= to) fail("Finished: the first of the two dates has to be the earlier one.");
  return { to, when: `Finished ${word} ${day(from)}${b ? ` and ${day(to)}` : ""}` };
}

/** Splits the text into its labelled lines, teams and results. */
function split(text: string): { labels: Map<string, string>; notes: string[]; teams: Team[]; lines: Line[] } {
  if (text.length > 100_000) fail("That is too long for one tournament.");
  const labels = new Map<string, string>(), notes: string[] = [], teams: Team[] = [], lines: Line[] = [];
  let part: Part | "teams" | null = null;
  for (const [i, raw] of text.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = raw.trim(), heading = HEADINGS.find(([re]) => re.test(line.replace(/:$/, "")))?.[1];
    if (!line || line.startsWith("#")) continue;
    if (heading) { part = heading; continue; }
    if (!line.includes("|")) {
      const m = /^([^:]{1,60}):\s*(.+)$/.exec(line);
      if (!m) fail(`Line ${i + 1}: I don't understand "${line.slice(0, 60)}". Start with lines like "Tournament: Winter Cup".`);
      const key = tidy(m![1]!).toLowerCase();
      if (key === "note") notes.push(m![2]!.slice(0, 300));
      else if (labels.has(key)) fail(`Line ${i + 1}: "${m![1]}" is there twice.`);
      else labels.set(key, m![2]!.trim());
      continue;
    }
    const cells = line.split("|").map(tidy);
    if (part === "teams") teams.push(within(`Line ${i + 1}`, () => ({ short: named(cells[0]!, "team"), name: named(cells[1]!, "team"), owner: cells[2]?.slice(0, 80) || null })));
    else if (part) lines.push({ at: i + 1, text: line, part, cells });
    else fail(`Line ${i + 1}: put a heading like Teams, League or Playoffs above this.`);
  }
  return { labels, notes, teams, lines };
}

/** Reads one line like "29 | BB 109/10 (16.1) | KK 76/9 (8.3) | DLS BB by 23 runs". */
function readGame(l: Line, s: State, teams: Team[]): Game {
  const [number, ...rest] = l.cells, words = teams.flatMap((t, i) => [t.short, t.name].map(w => ({ word: w.toLowerCase(), seed: i + 1 }))).sort((a, b) => b.word.length - a.word.length);
  if (!/^\d{1,4}$/.test(number!) || Number(number) < 1) fail(`Line ${l.at}: start each result with its number.`);
  const n = Number(number);
  return within(`Match ${n}`, () => {
    let part = l.part, group: number | null = null;
    if (PLAYOFF_WORD.test(rest[0]!)) { part = "knockout"; rest.shift(); }
    else if (s.structure === "GROUPS_KO" && /^[A-E]$/i.test(rest[0]!)) group = "ABCDE".indexOf(rest.shift()!.toUpperCase());
    if (s.structure === "KO") part = "knockout";
    if (part === "first" && s.structure === "GROUPS_KO" && group === null) fail("say which group it was in, like 1 | A | ...");
    if (rest.length < 2) fail("it needs two teams, with | between them.");
    const team = (text: string): [number, string] => {
      const t = words.find(w => text.toLowerCase() === w.word || text.toLowerCase().startsWith(`${w.word} `));
      return t ? [t.seed, text.slice(t.word.length).trim()] : fail(`I don't know the team in "${text.slice(0, 40)}". Use a short name from the Teams list.`);
    };
    const [home, a] = team(rest[0]!), [away, b] = team(rest[1]!), marks = rest.slice(2).filter(Boolean);
    if (home === away) fail(`${teams[home - 1]!.name} can't play itself.`);
    const sideFor = (text: string): Side => { const [seed, more] = team(text); return more ? fail(`I don't understand "${text}".`) : seed === home ? "home" : seed === away ? "away" : fail(`${teams[seed - 1]!.name} wasn't in it.`); };
    const saw: { told?: true; followOn?: true; claimed?: Exclude<Outcome, "none">; superOver?: Side; through?: Side; short?: { winner: Side; by?: string }; walkover?: Side; won?: Side; none?: true; uncounted?: "unplayed" | "unfinished"; replacement?: true } = {};
    for (const mark of marks) {
      const m = /^(AS TOLD|F\/O|DRAW|TIE|NO RESULT|NOT PLAYED|NOT FINISHED|REPLACEMENT|(?:SO|THROUGH|WALKOVER|WON|SHORTENED|DLS) (.+))$/i.exec(mark), what = m?.[1]!.split(" ")[0]!.toUpperCase();
      if (!m) fail(`I don't understand "${mark.slice(0, 40)}".`);
      if (what === "REPLACEMENT") { if (part !== "knockout") fail("a REPLACEMENT is a match in the playoffs."); saw.replacement = true; }
      else if (what === "AS") saw.told = true; else if (what === "F/O") saw.followOn = true; else if (what === "DRAW" || what === "TIE") saw.claimed = what === "DRAW" ? "draw" : "tie"; else if (what === "NO") saw.none = true; else if (what === "NOT") saw.uncounted = /PLAYED$/i.test(mark) ? "unplayed" : "unfinished";
      else if (what === "SO") saw.superOver = sideFor(m![2]!); else if (what === "THROUGH") saw.through = sideFor(m![2]!); else if (what === "WALKOVER") saw.walkover = sideFor(m![2]!); else if (what === "WON") saw.won = sideFor(m![2]!);
      else { const by = / by (\d{1,3} (?:runs?|wickets?))$/i.exec(m![2]!); saw.short = { winner: sideFor(by ? m![2]!.slice(0, by.index) : m![2]!), ...(by ? { by: by[1]!.toLowerCase() } : {}) }; }
    }
    const game = (input: Input): Game => ({ n, part, group, home, away, input, superOver: !!saw.superOver, replacement: !!saw.replacement });
    if (saw.uncounted) {
      if (a || b) fail(saw.uncounted === "unplayed" ? "a match that was never played has no scores. If it was started, use NOT FINISHED and keep the score in a Note." : "a match that was never finished doesn't count, so it takes no scores. Keep them in a Note.");
      return game({ kind: saw.uncounted });
    }
    if (saw.won) return a || b ? fail("WON is for a match with no scores, where only the winner is known. Leave out WON, or the scores.") : game({ kind: "won", winner: saw.won });
    if (saw.none || saw.walkover) {
      if (a || b) fail("a walkover or a match with no result has no scores. Leave them out, or mark it SHORTENED with its winner.");
      return game(saw.walkover ? { kind: "walkover", winner: saw.walkover } : { kind: "none", ...(saw.through ? { through: saw.through } : {}) });
    }
    if (saw.through) fail("THROUGH is only for a match with no result.");
    const innings = (text: string) => text.split("&").filter(x => x.trim()).map(x => parseInnings(x.replace(/\(\s*\?\s*\)/, ""), s.format, true));
    const score: Score = { battedFirst: "home", home: innings(a), away: innings(b), ...(saw.followOn ? { followOn: true } : {}) }, so = saw.superOver ? { superOver: saw.superOver } : {};
    if (saw.short) return game({ kind: "shortened", score, ...saw.short });
    if (saw.told) return game({ kind: "told", score, ...so });
    return game({ kind: "played", score, ...so, ...(saw.claimed ? { claimed: saw.claimed } : {}) });
  });
}

/** Works out a result, trying each winner for a Test that doesn't say it was drawn or tied. */
function settle(s: State, g: Game, stage: Stage): Result {
  const m: Match = { id: 0, stage, group: null, round: 1, slot: 0, home: g.home, away: g.away, conditions: null, result: null }, { input } = g;
  if (s.format === "TEST" && input.kind === "played" && !input.claimed) {
    for (const claimed of ["home", "away"] as const) try { return judge(s, m, { ...input, claimed }); } catch (e) { if (!(e instanceof RuleError)) throw e; }
    const drawn = (() => { try { return judge(s, m, { ...input, claimed: "draw" }); } catch { return null; } })();
    if (drawn) fail("nobody had won when those scores ended. Write DRAW at the end if that is right.");
    return judge(s, m, { ...input, claimed: "tie" });
  }
  const r = judge(s, m, input), claimed = input.kind === "played" && s.format !== "TEST" ? input.claimed : undefined;
  if (claimed && r.outcome !== claimed) fail("those scores aren't level.");
  if (g.superOver && !r.superOver) fail(r.outcome === "tie" ? 'level scores count as a tie here. Add the line "Tied league matches: Super Over decides".' : "the scores aren't level, so there was no Super Over.");
  return r;
}
const swap = (x: Side | undefined) => x && other(x);
/** The same result with the sides the other way round. */
const turned = (r: Result): Result => ({ ...r, outcome: r.outcome === "home" || r.outcome === "away" ? other(r.outcome) : r.outcome,
  ...(r.score ? { score: { ...r.score, home: r.score.away, away: r.score.home, battedFirst: other(r.score.battedFirst) } } : {}), ...(r.superOver ? { superOver: swap(r.superOver)! } : {}), ...(r.through ? { through: swap(r.through)! } : {}) });

type Tie = { n: number; home: number; away: number; result: Result; winner: number };
const versus = (s: State, home: number, away: number) => `${seedName(s, home)} v ${seedName(s, away)}`;
const together = (a: { home: number; away: number | null }, b: { home: number; away: number | null }) => (a.home === b.home && a.away === b.away) || (a.home === b.away && a.away === b.home);

/** Works back from the final to who met in the first round. A team that appears a round late had a bye. */
function bracketOf(s: State, ties: Tie[]): Pairing[] {
  const lostBefore = (t: Tie, team: number) => ties.slice(0, ties.indexOf(t)).some(x => (x.home === team || x.away === team) && x.winner !== team);
  const twice = (t: Tie) => lostBefore(t, t.home) && lostBefore(t, t.away);
  const third = s.settings.thirdPlace ? ties.findLast(twice) : undefined, final = ties.findLast(t => t !== third)!;
  const finals = s.settings.finalGames > 1 ? ties.filter(t => together(t, final)) : [final], left = ties.filter(t => t !== third && !finals.includes(t));
  type Node = { tie: Tie; from: (Node | number)[] };
  const grow = (tie: Tie, limit: number): Node => ({ tie, from: [tie.home, tie.away].map(team => {
    const before = left.findLast(t => ties.indexOf(t) < limit && t.winner === team);
    if (!before) return team;
    left.splice(left.indexOf(before), 1);
    return grow(before, ties.indexOf(before));
  }) });
  const root = grow(finals[0]!, ties.indexOf(finals[0]!)), depth = (x: Node | number): number => (typeof x === "number" ? 0 : 1 + Math.max(...x.from.map(depth)));
  if (left.length) fail(`Match ${left[0]!.n}: ${versus(s, left[0]!.home, left[0]!.away)} doesn't lead to the final. Check the results around it.`);
  const flat = (x: Node | number, level: number): Omit<Pairing, "slot">[] => {
    if (typeof x === "number") return level === 1 ? [{ home: x, away: null }] : fail(`${seedName(s, x)} joins the knockouts more than one round late. Is a match missing?`);
    return level === 1 ? [{ home: x.tie.home, away: x.tie.away }] : x.from.flatMap(y => flat(y, level - 1));
  };
  const rounds = depth(root), first = flat(root, rounds).map((p, slot) => ({ ...p, slot }));
  return rounds === 1 ? finalPairs(first[0]!, winsNeeded(s.settings.finalGames)) : first;
}

/** Plays the recorded knockouts out in order, from this first round. */
function replay(s: State, ties: Tie[], entrants: number[], first: Pairing[] | null): State {
  const next = structuredClone(s), rng = () => 0;
  next.past!.entrants = next.structure === "KO" ? null : entrants;
  if (first) next.matches.push(...first.map((p, i): Match => ({ id: -1000 - i, stage: "knockout", group: null, round: 1, slot: p.slot, home: p.home, away: p.away, conditions: null, result: null })));
  advance(next, rng);
  for (const t of ties) within(`Match ${t.n}`, () => {
    const m = next.matches.find(x => isKnockout(x) && !x.result && x.away !== null && together(x, t));
    if (!m) fail(`${versus(s, t.home, t.away)} doesn't follow from the results before it.`);
    m!.result = m!.home === t.home ? t.result : turned(t.result);
    advance(next, rng);
  });
  const open = next.matches.find(m => isKnockout(m) && m.away !== null && !m.result);
  if (open || !finished(next)) fail(`The playoffs have no winner yet${open ? `: there is no result for ${matchLabel(next, open)}, ${versus(s, open.home, open.away!)}` : ""}.`);
  return next;
}

function knockouts(s: State, games: Game[]): State {
  if (!games.length) fail("The playoffs are missing. List them under a Playoffs heading.");
  const ties = games.map(g => within(`Match ${g.n}`, (): Tie => {
    const result = settle(s, g, "knockout"), w = knockoutWinner(result);
    return { n: g.n, home: g.home, away: g.away, result, winner: w ? (w === "home" ? g.home : g.away) : fail("it has no winner. Add who went through, like NO RESULT | THROUGH SS.") };
  }));
  const style = playoffStyle(s), extra = games.findIndex(g => g.replacement);
  if (extra >= 0 && style !== "ipl") fail(`Match ${games[extra]!.n}: REPLACEMENT is only for the playoff style with Qualifiers and an Eliminator (IPL).`);
  if (style === "semis") { const first = bracketOf(s, ties); return replay(s, ties, [...new Set(first.flatMap(p => [p.home, p.away].filter(x => x !== null)))], first); }
  const rows = tables(s).at(-1)!.rows.map(r => r.team), best = (t: Tie) => [t.home, t.away].sort((a, b) => rows.indexOf(a) - rows.indexOf(b));
  // The replacement isn't part of the style, so it is taken out to see who played in the rest.
  const again = ties[extra], [a, b, c] = ties.filter(t => t !== again), fresh = (t: Tie, old: Tie) => [t.home, t.away].find(x => x !== old.home && x !== old.away);
  if (!a || !b || !c) return fail("Those playoffs have more matches than are listed.");
  if (style === "steps") { const second = fresh(b, a), first = fresh(c, b); return second && first ? replay(s, ties, [first, second, ...best(a)], null) : fail("Those matches don't go step by step. Check the playoff style."); }
  // Only Qualifier 1 and the first Eliminator have two teams that hadn't played yet. They may be listed either way round: the Eliminator is the one whose winner is in the next match.
  const has = (t: Tie, team: number) => t.home === team || t.away === team, opening = ties.filter((t, i) => !ties.slice(0, i).some(q => has(q, t.home) || has(q, t.away)));
  const after = ties.find(t => !opening.includes(t)), low = after && opening.find(t => has(after, t.winner)), top = opening.find(t => t !== low);
  const third = style === "five" ? after && [after.home, after.away].find(x => !opening.some(t => has(t, x))) : null;
  if (again && low && after) {
    const loser = (t: Tie) => (t.winner === t.home ? t.away : t.home);
    if (!together(again, { home: loser(after), away: loser(low) })) fail(`Match ${again.n}: a REPLACEMENT is between the side that lost Qualifier 2 and the side that lost the Eliminator.`);
    s.past!.replacement = { home: again.home, away: again.away };
  }
  if (opening.length !== 2 || !low || !top || third === undefined) return fail("Those matches don't fit the playoff style. Check it, and the results.");
  return replay(s, ties, [...best(top), ...(third === null ? [] : [third]), ...best(low)], null);
}

/** Points out where the playoffs or the second stage don't follow from the table. */
function differences(s: State): string[] {
  const out: string[] = [], plain = { ...s, past: { ...s.past!, entrants: null } }, names = (seeds: number[]) => list(seeds.map(x => seedName(s, x)));
  if (s.structure === "TWO_RR") {
    const q = secondStage({ ...s, matches: s.matches.filter(m => m.stage === "league") }), second = s.matches.filter(m => m.stage === "second"), playin = s.matches.find(m => m.stage === "playin");
    if (q && "level" in q) out.push(`The first table leaves ${names(q.level)} level.`);
    else if (q) {
      if (playin && q.playin && !together(playin, { home: q.playin[0], away: q.playin[1] })) out.push(`The qualifier was ${versus(s, playin.home, playin.away!)}. By the table it would have been ${versus(s, ...q.playin)}.`);
      const through = new Set(second.flatMap(m => [m.home, m.away!])), missed = q.seeds.filter(x => !through.has(x));
      if (missed.length) out.push(`${names(missed)} didn't play the second stage, though the table puts ${missed.length === 1 ? "it" : "them"} through.`);
    }
  }
  if (!s.past!.entrants) return out;
  const q = qualifiers(plain), was = s.past!.entrants;
  if (q && "level" in q) return [...out, `The table leaves ${names(q.level)} level, so it doesn't say who should have met.`];
  if (!q) return out;
  if (playoffStyle(s) !== "semis") {
    const moved = was.map((x, i) => ({ x, i })).filter(({ x, i }) => x !== q.seeds[i]), places = (of: (i: number) => number) => list(moved.map(({ i }) => `${seedName(s, of(i))} ${nth(i + 1)}`));
    return moved.length ? [...out, `The playoffs were played with ${places(i => was[i]!)}. The table has ${places(i => q.seeds[i]!)}.`] : out;
  }
  const first = s.matches.filter(m => m.stage === "knockout" && m.round === 1), should = firstRound(q.seeds, q.groupOf);
  if (should.every(p => first.some(m => together(m, p)))) return out;
  return [...out, `By the table, the first knockout matches would have been ${list(should.map(p => (p.away === null ? `a bye for ${seedName(s, p.home)}` : versus(s, p.home, p.away))))}.`];
}

/** Points out pairs that met more or less often than the rules say. */
function pairings(s: State): string[] {
  const odd: string[] = [], games = gamesEach(s), few: string[] = [];
  const look = (seeds: number[], stage: Stage, times: number, most = times) => seeds.forEach((a, i) => { for (const b of seeds.slice(i + 1)) {
    const met = s.matches.filter(m => m.stage === stage && together(m, { home: a, away: b })).length;
    if (met < times || met > most) odd.push(`${versus(s, a, b)} (${met} of ${met > most ? most : times})`);
  } });
  const counted = s.seeds.filter(x => x.withdrawn !== "void");
  const times = s.settings.double ? 2 : 1, second = [...new Set(s.matches.filter(m => m.stage === "second").flatMap(m => [m.home, m.away!]))];
  if (s.structure === "GROUPS_KO") for (let g = 0; g < s.settings.groupCount!; g++) look(counted.filter(x => x.group === g).map(x => x.seed), "group", times);
  else if (games !== null) {
    look(s.seeds.map(x => x.seed), "league", Math.floor(games / (s.seeds.length - 1)), Math.ceil(games / (s.seeds.length - 1)));
    for (const { seed } of s.seeds) { const n = s.matches.filter(m => m.stage === "league" && (m.home === seed || m.away === seed)).length; if (n !== games) few.push(`${seedName(s, seed)} (${n})`); }
  } else if (s.structure !== "KO") look(counted.map(x => x.seed), "league", times);
  look(second, "second", s.settings.secondDouble ? 2 : 1);
  return [...(few.length ? [`Not ${games} matches each: ${few.join(", ")}.`] : []), ...(odd.length ? [`Not listed as often as the rules say: ${odd.slice(0, 10).join(", ")}${odd.length > 10 ? ` and ${odd.length - 10} more` : ""}.`] : [])];
}

/** Names the matches that count for nobody, because they never happened or never finished. */
function uncounted(s: State, why: "unplayed" | "unfinished"): string[] {
  const pairs: { text: string; m: Match; n: number }[] = [];
  for (const m of s.matches.filter(m => m.result?.uncounted === why)) { const p = pairs.find(x => together(x.m, m)); if (p) p.n++; else pairs.push({ text: versus(s, m.home, m.away!), m, n: 1 }); }
  return pairs.length ? [`Never ${why === "unplayed" ? "played" : "finished"}, so nobody got points: ${pairs.map(p => p.text + (p.n > 2 ? ` (${p.n} times)` : p.n > 1 ? " (twice)" : "")).join(", ")}.`] : [];
}

/** Says which matches run rate leaves out, and what counting them the ICC way would change: the side batting first gets the par score over the overs the chase lasted. */
function shortened(s: State): string[] {
  const all = s.matches.filter(m => m.result?.shortened && !needsWinner(m));
  if (!all.length) return [];
  const known = all.filter(m => m.result!.by?.includes("run") && m.result!.outcome === m.result!.score!.battedFirst);
  const text = `${list(all.map(m => `Match ${m.slot + 1}`))} ${all.length > 1 ? "were shortened, so they are" : "was shortened, so it is"} left out of net run rate.`;
  if (known.length < all.length) return [text];
  const icc = tables({ ...s, matches: s.matches.map(m => {
    if (!known.includes(m)) return m;
    const { score, by, outcome } = m.result!, first = score!.battedFirst, chase = score![other(first)][0]!, par = { runs: chase.runs + parseInt(by!), wickets: 0, balls: chase.balls };
    return { ...m, result: { outcome, score: { battedFirst: first, home: [first === "home" ? par : { ...chase, wickets: 0 }], away: [first === "away" ? par : { ...chase, wickets: 0 }] } } };
  }) });
  const now = tables(s), changes = now.flatMap((t, i) => t.rows.flatMap(r => { const x = icc[i]!.rows.find(q => q.team === r.team)!; return signed(x.nrr) === signed(r.nrr) ? [] : [`${seedName(s, r.team)} ${signed(x.nrr)} instead of ${signed(r.nrr)}`]; }));
  const same = now.every((t, i) => t.rows.every((r, j) => icc[i]!.rows[j]!.team === r.team));
  return [`${text} The ICC way of counting ${all.length > 1 ? "them" : "it"} would give ${list(changes)}. ${same ? "No team would change place." : `The order would be ${icc.map(t => t.rows.map(r => seedName(s, r.team)).join(", ")).join("; ")}.`}`];
}

/** Builds the whole tournament from the text, with every result put through the bot's own rules. */
function build(text: string, guild: string): { s: State; teams: Team[] } {
  const { labels, notes, teams, lines } = split(text);
  const need = (key: string, example: string) => labels.get(key.toLowerCase()) ?? fail(`Add a line saying the ${key.toLowerCase()}, like "${key}: ${example}".`);
  const pick = <T extends string>(key: string, names: Record<T, string>): T => {
    const v = need(key, Object.values<string>(names)[0]!).toLowerCase(), found = (Object.entries(names) as [T, string][]).find(([, n]) => n.toLowerCase() === v);
    return found?.[0] ?? fail(`"${key}" can be: ${Object.values(names).join("; ")}.`);
  };
  const name = named(need("Tournament", "Winter Cup"), "tournament", 60), format = pick<Format>("Format", FORMAT_NAMES), only = labels.has("champion");
  if (only && (labels.has("structure") || lines.length)) fail("The results show who won, so leave out the Champion line. If only the champion is known, leave out the Structure line and the results.");
  const structure = only ? "KO" : pick<Structure>("Structure", STRUCTURE_NAMES);
  const { to, when } = only && !labels.has("finished") ? { to: 0, when: "Date not known" } : finish(need("Finished", "2023-10-02")), started = labels.get("started"), from = started ? noon(started, "Started") : null;
  if (from !== null && when) fail("Leave out the Started line unless the exact Finished date is known too.");
  if (from !== null && from > to) fail("It can't finish before it started. Check the two dates.");

  const s: State = { id: 0, guild, name, format, structure, settings: { ...defaultSettings(format), conditions: false }, teamCount: teams.length, status: "finished", archived: false, image: null, finishedAt: to,
    orders: [], planned: {}, past: { from, to, entrants: null, notes: [], ...(when ? { when } : {}) }, options: starterOptions, submissions: [], version: 0, matches: [],
    entries: teams.map((t, i) => ({ team: i + 1, name: t.name, image: null, playerId: null, playerName: t.owner })), seeds: teams.map((_, i) => ({ seed: i + 1, team: i + 1, group: null, withdrawn: null })) };
  if (labels.has("teams meet") && labels.has("matches per team")) fail("Use either Teams meet or Matches per team, not both.");
  const rules = new Map([...labels].filter(([k]) => !["tournament", "format", "structure", "finished", "started", "level teams", "not in the table", "not counted", ...(only ? ["champion", "runner-up"] : [])].includes(k)));
  // Read in the settings panel's order, because some choices depend on the ones before.
  for (const label of ruleLabels(s)) {
    const value = rules.get(label.toLowerCase()), patch = value === undefined ? null : readWords(s, label, value);
    if (patch) { Object.assign(s.settings, patch); rules.delete(label.toLowerCase()); }
  }
  const [unknown] = rules.keys();
  if (unknown) fail(`I don't know the rule "${unknown.replace(/^./, c => c.toUpperCase())}" for this structure. Use the names on the Settings page.`);
  for (const [i, t] of teams.entries()) for (const u of teams.slice(i + 1)) if ([t.short, t.name].some(x => [u.short, u.name].some(y => keyOf(x) === keyOf(y)))) fail(`Two teams have the same name: ${t.name} and ${u.name}.`);
  const seedOf = (name: string) => 1 + teams.findIndex(t => [t.short, t.name].some(y => keyOf(name) === keyOf(y)));
  if (only) {
    validate(s.settings, structure, format, null);
    const seed = (label: string) => seedOf(labels.get(label.toLowerCase())!) || fail(`${label}: use a name from the Teams list.`);
    s.past!.champion = { first: seed("Champion"), second: labels.has("runner-up") ? seed("Runner-up") : null };
    if (s.past!.champion.first === s.past!.champion.second) fail("The runner-up can't be the champion too.");
    s.past!.notes = notes;
    return { s, teams };
  }

  const games = lines.map(l => readGame(l, s, teams)), seen = new Set<number>(), of = (part: Part) => games.filter(g => g.part === part);
  for (const g of games) { if (seen.has(g.n)) fail(`Match ${g.n} is listed twice.`); seen.add(g.n); }
  if (structure === "GROUPS_KO") {
    for (const g of of("first")) for (const seed of [g.home, g.away]) {
      const x = s.seeds[seed - 1]!;
      if (x.group !== null && x.group !== g.group) fail(`Match ${g.n}: ${teams[seed - 1]!.name} is in another group.`);
      x.group = g.group;
    }
    s.settings.groupCount = 1 + Math.max(0, ...s.seeds.map(x => x.group ?? 0));
  }
  validate(s.settings, structure, format, teams.length);
  const idle = s.seeds.find(x => !games.some(g => (structure === "KO" || g.part === "first") && (g.home === x.seed || g.away === x.seed)));
  if (idle) fail(`${teams[idle.seed - 1]!.name} is in the Teams list but has no ${structure === "KO" ? "" : "league "}match.`);
  if (structure === "RR" && of("knockout").length) fail("A round robin has no playoffs. Check the Structure line.");
  if (structure !== "TWO_RR" && (of("second").length || of("playin").length)) fail("Only two round robins have a second stage. Check the Structure line.");

  const stages: [Part, Stage][] = [["first", structure === "GROUPS_KO" ? "group" : "league"], ["playin", "playin"], ["second", "second"]];
  for (const [part, stage] of stages) for (const g of of(part)) s.matches.push({ id: -1 - s.matches.length, stage, group: g.group, round: 1, slot: g.n - 1, home: g.home, away: g.away, conditions: null, result: within(`Match ${g.n}`, () => settle(s, g, stage)) });
  if (structure === "TWO_RR" && !of("second").length) fail("The second stage is missing. List it under a Second stage heading.");
  if (labels.has("level teams")) {
    const order = labels.get("level teams")!.split(",").map(seedOf);
    if (order.some(x => !x) || new Set(order).size !== order.length) fail("Level teams: use names from the Teams list, best first, with commas between them.");
    s.orders = [order, order.map(x => x + SECOND_STAGE)];
  }

  /** The teams named on a line about the table. */
  const teamsOn = (label: string): number[] => {
    const value = labels.get(label.toLowerCase());
    if (value === undefined) return [];
    if (structure === "KO") fail(`A knockout has no table, so leave out the ${label} line.`);
    const seeds = value.split(",").map(seedOf);
    return seeds.some(x => !x) ? fail(`${label}: use names from the Teams list, with commas between them.`) : seeds;
  };
  for (const x of teamsOn("Not counted")) {
    if (games.some(g => g.part !== "first" && (g.home === x || g.away === x))) fail(`Not counted: ${teams[x - 1]!.name} played in the playoffs, so its matches count.`);
    s.seeds[x - 1]!.withdrawn = "void";
  }
  if (labels.has("not in the table")) {
    s.past!.unlisted = teamsOn("Not in the table");
    for (const x of s.past!.unlisted) if (games.some(g => (g.home === x || g.away === x) && !["none", "unplayed", "unfinished"].includes(g.input.kind))) fail(`Not in the table: ${teams[x - 1]!.name} has a match with a result, so it belongs in the table.`);
  }

  const done = structure === "RR" ? s : knockouts(s, of("knockout"));
  const level = structure === "RR" ? levelNow(done) : null;
  if (level) fail(`${list(level.map(x => seedName(s, x)))} are level after every tie-break. Add a line with the order they were given, best first, like "Level teams: ${level.map(x => teams[x - 1]!.short).join(", ")}".`);
  if (!finished(done)) fail("I couldn't work out a champion from those results.");
  const which = (test: (r: Result) => boolean) => done.matches.filter(m => m.result && test(m.result)).map(m => (isKnockout(m) ? matchLabel(done, m) : `Match ${m.slot + 1}`));
  const told = which(r => !!r.asTold), winners = which(r => !!r.unscored), overs = format === "TEST" ? [] : which(r => !!r.score && [...r.score.home, ...r.score.away].some(i => i.balls === null));
  done.past!.notes = [...notes, ...differences(done), ...(told.length ? [`${list(told)} ${told.length > 1 ? "are" : "is"} kept as told, though the overs or wickets are unusual.`] : []), ...shortened(done), ...uncounted(done, "unfinished"), ...uncounted(done, "unplayed"), ...pairings(done),
    ...(winners.length ? [`${list(winners)}: only the winner is known.`] : []), ...(overs.length ? [`Not all the overs are known in ${list(overs)}.`] : [])];
  return { s: done, teams };
}

/** Matches the text's teams to the ones here. A team that has an owner here keeps them. People are never matched by name. */
async function meet(db: D1Database, s: State, teams: Team[]): Promise<{ pool: PoolRow[]; known: KnownTeam[]; warnings: string[]; replaces?: { id: number; version: number } }> {
  const old = await db.prepare(`SELECT t.id, t.past->'champion' IS NOT NULL AS only, w.name AS champion, (SELECT max(version) FROM versions WHERE tournament_id = t.id) AS version FROM tournaments t LEFT JOIN trophies r ON r.tournament_id = t.id LEFT JOIN teams w ON w.id = r.team_id
    WHERE t.guild = ? AND t.status != 'cancelled' AND t.name = ? COLLATE NOCASE ORDER BY only LIMIT 1`).bind(s.guild, s.name).first<{ id: number; only: number; champion: string; version: number }>();
  if (old && !old.only) fail(`There is already a tournament called ${s.name} here.`);
  const known = await knownTeams(db, s.guild, teams.map(t => keyOf(t.name))), warnings: string[] = [], held = new Set<string>();
  if (new Set(known.map(k => k.id)).size !== known.length) fail("Two of its teams are the same team here.");
  const pool = teams.map((t, i): PoolRow => {
    const k = known.find(x => x.key === keyOf(t.name)), e = s.entries[i]!, player = k?.owner_name ?? t.owner;
    if (k?.owner_name && t.owner && keyOf(k.owner_name) !== keyOf(t.owner)) warnings.push(`${k.name} belongs to ${k.owner_name} here, so that is kept. The text says ${t.owner}.`);
    let id = k?.owner_id ?? null;
    if (id && held.has(id)) { warnings.push(`${player} owns two of these teams here. Only the first is linked to their Discord account.`); id = null; }
    if (id) held.add(id);
    Object.assign(e, { name: k?.name ?? t.name, image: k?.image ?? null, playerId: id, playerName: player });
    return { key: keyOf(t.name), name: t.name, id, player, seed: i + 1 };
  });
  const fresh = teams.filter(t => !known.some(k => k.key === keyOf(t.name))), nobody = pool.filter(p => !p.player);
  if (nobody.length) warnings.unshift(`No owner is given for ${list(nobody.map(p => p.name))}.`);
  if (fresh.length) warnings.unshift(`New teams, not in this server yet: ${list(fresh.map(t => t.name))}. Check the spelling.`);
  if (old) warnings.unshift(`This replaces the ${s.name} that is here, which only has its champion, ${old.champion}.`);
  return { pool, known, warnings, ...(old ? { replaces: { id: old.id, version: old.version } } : {}) };
}

/** Reads a past tournament and says what it would become, saving nothing. */
export async function checkPast(db: D1Database, text: string, actor: Actor): Promise<Check> {
  mustOrganize(actor);
  const { s, teams } = build(text, actor.guild), { warnings } = await meet(db, s, teams), w = winnerView(s)!, { runnerUp } = standing(s);
  return { name: s.name, format: FORMAT_NAMES[s.format], structure: structureText(s), dates: pastDates(s.past!), teams: teams.length, results: s.matches.filter(m => m.result && counts(s, m) && !m.result.uncounted).length,
    trophy: [FORMAT_NAMES[s.format], edition(s)].filter(Boolean).join(", "), champion: w.champion.name, runnerUp: runnerUp === null ? null : entryOf(s, runnerUp)!.name, how: w.how, table: s.structure === "KO" ? null : tableView(s), bracket: bracketView(s), notes: s.past!.notes, warnings };
}

/** Adds a past tournament with its real dates, in place of one with the same name that only had its champion. Saves everything or nothing, and posts nothing. Returns its id. */
export async function addPast(db: D1Database, text: string, actor: Actor): Promise<number> {
  mustOrganize(actor);
  const { s, teams } = build(text, actor.guild), { pool, known, replaces } = await meet(db, s, teams);
  return saveWhole(db, s, pool, known, [], replaces ? "past tournament replaced" : "past tournament added", s.past!.to, actor, replaces);
}
