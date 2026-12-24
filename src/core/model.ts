export type Format = "T10" | "T20" | "FORTY" | "TEST";
/** TWO_RR is a round robin whose best teams play a second one before the playoffs. */
export type Structure = "RR" | "RR_PLAYOFFS" | "TWO_RR" | "GROUPS_KO" | "KO";
export type Side = "home" | "away";
export type Outcome = Side | "tie" | "draw" | "none";
/** balls is null for a Test innings entered without overs, or a side that was all out in a past tournament when nobody knows its overs. Ten wickets means all out. */
export type Innings = { runs: number; wickets: number; balls: number | null; declared?: boolean };
export type Score = { home: Innings[]; away: Innings[]; battedFirst: Side; followOn?: boolean };
/** by is a shortened match's margin, like "23 runs". asTold means the scores are kept as someone remembers them, though they break the usual rules. uncounted is a league match that never happened, or was started and never finished: it is in nobody's matches and gives no points. unscored means only the winner is known. */
export type Result = { outcome: Outcome; score?: Score; walkover?: boolean; shortened?: boolean; by?: string; asTold?: boolean; uncounted?: "unplayed" | "unfinished"; unscored?: boolean; superOver?: Side; through?: Side };
export type Rng = () => number;

/** A rule the user broke. The message is shown to them as written. */
export class RuleError extends Error { override name = "RuleError"; }

export const other = (s: Side): Side => (s === "home" ? "away" : "home");
export const oversOf = (f: Format): number | null => ({ T10: 10, T20: 20, FORTY: 40, TEST: null })[f];
