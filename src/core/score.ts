import { RuleError, other, oversOf, type Format, type Innings, type Outcome, type Result, type Score, type Side } from "./model.ts";

const FORM = /^(\d{1,4})(?:\s*[/-]\s*(\d{1,2})|\s+all\s*out)?\s*(d|dec|declared)?(?:(?:\s*\(\s*|\s+)(\d{1,3})(?:\.(\d))?\s*(?:overs?|ov)?\s*\)?)?$/i;

/** past lets a side that was all out go without its overs, because old records don't always have them. */
export function parseInnings(text: string, f: Format, past = false): Innings {
  const limit = oversOf(f);
  const example = limit === null ? "402/6d or 250 all out" : `180/5 (${limit}) or 150 all out (${limit - 2}.3)`;
  const fail = (why: string): never => { throw new RuleError(`${why} Write it like ${example}.`); };
  const m = FORM.exec(text.trim());
  if (!m) return fail(`I couldn't read the score "${text.trim().slice(0, 40)}".`);
  const runs = Number(m[1]), wickets = m[2] === undefined ? 10 : Number(m[2]);
  if (wickets > 10) return fail("A side can lose at most 10 wickets.");
  let balls: number | null = null;
  if (m[4] !== undefined) {
    const extra = Number(m[5] ?? 0);
    if (extra > 5) return fail("An over has 6 balls, so the number after the dot goes up to 5.");
    balls = Number(m[4]) * 6 + extra;
  }
  if (limit !== null) {
    if (balls === null && !(past && wickets === 10)) return fail("The overs are missing.");
    if (balls !== null && balls > limit * 6) return fail(`This format is ${limit} overs a side.`);
    if (m[3]) return fail("Innings are only declared in Tests.");
  }
  if (m[3] && wickets === 10) return fail("A side that is all out can't declare.");
  return { runs, wickets, balls, ...(m[3] ? { declared: true } : {}) };
}

export function formatInnings(i: Innings): string {
  const overs = i.balls === null ? "" : ` (${Math.floor(i.balls / 6)}${i.balls % 6 ? "." + (i.balls % 6) : ""})`;
  return (i.wickets === 10 ? `${i.runs} all out` : `${i.runs}/${i.wickets}${i.declared ? "d" : ""}`) + overs;
}

function single(score: Score): [Innings, Innings] {
  const a = score[score.battedFirst], b = score[other(score.battedFirst)];
  if (a.length !== 1 || b.length !== 1) throw new RuleError("Each side bats once in this format.");
  return [a[0]!, b[0]!];
}

/** Level scores, a no-ball and a six is the furthest a side can finish ahead when it wins batting last. */
const FURTHEST = 7;
function mustBeChase(lead: number): void {
  if (lead > FURTHEST) throw new RuleError(`A chase stops once the target is passed, so it can't finish ${lead} runs ahead. Check who batted first.`);
}

export function limitedResult(score: Score, f: Format, mustDecide: boolean, superOver?: Side): Result {
  const [a, b] = single(score), first = score.battedFirst, second = other(first), full = oversOf(f)! * 6;
  const over = (i: Innings) => i.wickets === 10 || i.balls === full;
  const hint = "Correct the score, or ask an organizer to record it as a shortened match.";
  if (!over(a)) throw new RuleError(`The side batting first wasn't all out and didn't bat its full overs. ${hint}`);
  if (b.runs > a.runs) {
    if (b.wickets === 10) throw new RuleError("A side that passes the target can't also be all out. Check the wickets, and who batted first.");
    mustBeChase(b.runs - a.runs);
    return { outcome: second, score };
  }
  if (!over(b)) throw new RuleError(`The chase stopped before it was finished. ${hint}`);
  if (b.runs < a.runs) return { outcome: first, score };
  if (mustDecide && !superOver) throw new RuleError("The scores are level, so this match needs a Super Over winner.");
  return { outcome: "tie", score, ...(mustDecide && superOver ? { superOver } : {}) };
}

export function shortenedResult(score: Score, winner: Side, by?: string): Result {
  single(score);
  if (by && !/^[1-9]\d{0,2} (runs?|wickets?)$/.test(by)) throw new RuleError("Write the margin like 23 runs or 4 wickets.");
  return { outcome: winner, score, shortened: true, ...(by ? { by } : {}) };
}

/** Scores kept as they were told, without checking that the innings were finished. More runs still wins. */
export function toldResult(score: Score, mustDecide: boolean, superOver?: Side): Result {
  const [a, b] = single(score), first = score.battedFirst;
  if (a.runs !== b.runs) return { outcome: a.runs > b.runs ? first : other(first), score, asTold: true };
  if (mustDecide && !superOver) throw new RuleError("The scores are level, so this match needs a Super Over winner.");
  return { outcome: "tie", score, asTold: true, ...(mustDecide && superOver ? { superOver } : {}) };
}

const total = (i: Innings[]) => i.reduce((n, x) => n + x.runs, 0);

/** The innings of a Test in the order they were played. */
function order(s: Score): { side: Side; innings: Innings }[] {
  const a = s.battedFirst, b = other(a);
  // One innings against two can only be a follow-on, even if nobody ticked it.
  const followOn = s.followOn || (s[a].length === 1 && s[b].length === 2);
  const sides = followOn ? [a, b, b, a] : [a, b, a, b];
  const used = { home: 0, away: 0 }, played: { side: Side; innings: Innings }[] = [];
  for (const side of sides) {
    const innings = s[side][used[side]];
    if (!innings) break;
    used[side]++;
    played.push({ side, innings });
  }
  if (!played.length) throw new RuleError("Enter at least one innings, or ask an organizer to record no result.");
  if (used.home !== s.home.length || used.away !== s.away.length || (s.followOn && played.length < 3))
    throw new RuleError("Those innings don't fit a Test. Each side bats up to twice, in turn unless one follows on.");
  return played;
}

/** The result the scores prove, or null if the match was still open. */
function decided(s: Score, played: { side: Side; innings: Innings }[]): Side | "tie" | null {
  const last = played.at(-1)!, opp = other(last.side);
  if (s[last.side].length < 2) return null;
  const mine = total(s[last.side]), theirs = total(s[opp]), out = last.innings.wickets === 10;
  if (mine > theirs) {
    if (s[opp].length < 2) return null;
    if (out) throw new RuleError("A side that passes the target can't also be all out. Check the wickets.");
    mustBeChase(mine - theirs);
    return last.side;
  }
  if (!out) return null;
  if (mine < theirs) return opp;
  return s[opp].length === 2 ? "tie" : null;
}

/** What the scores prove if the innings were played in this order. Throws if they can't have been. */
function proven(score: Score): Side | "tie" | null {
  const played = order(score);
  for (const p of played.slice(0, -1))
    if (p.innings.wickets < 10 && !p.innings.declared)
      throw new RuleError(`${formatInnings(p.innings)} was followed by another innings, so it needs a declaration. Write it like ${p.innings.runs}/${p.innings.wickets}d.`);
  return decided(score, played);
}

/** The smallest lead that can enforce a follow-on, which is in a one-day match. */
const FOLLOW_ON = 75;

export function testResult(score: Score, claimed: Exclude<Outcome, "none">): Result {
  const first = score[score.battedFirst], second = score[other(score.battedFirst)], fits: { score: Score; actual: Side | "tie" | null }[] = [];
  // With two innings each, nobody says whether a side followed on. The wickets and declarations show which order is possible.
  const maybe = !score.followOn && first.length === 2 && second.length === 2 && first[0]!.runs - second[0]!.runs >= FOLLOW_ON;
  let problem: unknown;
  for (const s of maybe ? [score, { ...score, followOn: true }] : [score])
    try { fits.push({ score: s, actual: proven(s) }); } catch (e) { problem ??= e; }
  if (!fits.length) throw problem;
  const match = fits.find(f => (f.actual ?? "draw") === claimed);
  if (match) return { outcome: claimed, score: match.score };
  const { actual } = fits[0]!;
  throw new RuleError(actual === null ? "Nobody had won or tied when those scores ended, so this is a draw. Check the scores or the result."
    : actual === "tie" ? "Those scores are a tie." : "Those scores show a different winner. Check the scores or the result.");
}

export function knockoutWinner(r: Result): Side | null {
  if (r.through) return r.through;
  if (r.outcome === "home" || r.outcome === "away") return r.outcome;
  if (r.superOver) return r.superOver;
  if (r.outcome === "none" || !r.score) return null;
  const h = r.score.home[0]?.runs ?? 0, a = r.score.away[0]?.runs ?? 0;
  return h === a ? null : h > a ? "home" : "away";
}

/** Who won a league match, counting a Super Over where the tournament uses them. */
export const leagueWinner = (r: Result): Side | null => (r.outcome === "home" || r.outcome === "away" ? r.outcome : r.superOver ?? null);

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What follows "won": "by 30 runs", "in a Super Over". For anything else: "tied", "drawn", "no result". */
export function margin(r: Result): string {
  if (r.superOver) return "in a Super Over";
  if (r.outcome === "tie") return "tied";
  if (r.outcome === "draw") return "drawn";
  if (r.outcome === "none") return "no result";
  if (r.walkover) return "by walkover";
  if (r.shortened) return r.by ? `by ${r.by} (DLS)` : "in a shortened match";
  const s = r.score!, won = s[r.outcome], lost = s[other(r.outcome)];
  const lead = total(won) - total(lost);
  if (won.length < lost.length) return `by an innings and ${count(lead, "run")}`;
  const lastSide = s.home.length + s.away.length === 2 ? other(s.battedFirst) : order(s).at(-1)!.side;
  return lastSide === r.outcome ? `by ${count(10 - won.at(-1)!.wickets, "wicket")}` : `by ${count(lead, "run")}`;
}
