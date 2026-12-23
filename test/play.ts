import type { Format, Innings, Rng, Score, Side } from "../src/core/model.ts";
import { oversOf } from "../src/core/model.ts";
import type { Match, State } from "../src/services/store.ts";
import type { Input } from "../src/services/results.ts";

const between = (rng: Rng, a: number, b: number) => a + Math.floor(rng() * (b - a + 1));

/** A random, believable, valid result for a match. */
export function randomInput(rng: Rng, f: Format, knockout: boolean): Input {
  const battedFirst: Side = rng() < 0.5 ? "home" : "away", x = rng();
  if (!knockout && x < 0.04) return { kind: "none" };
  if (x < 0.08) return { kind: "walkover", winner: battedFirst };
  const make = (a: Innings[], b: Innings[]): Score => (battedFirst === "home" ? { home: a, away: b, battedFirst } : { home: b, away: a, battedFirst });
  if (f === "TEST") {
    const n = between(rng, 200, 400), m = between(rng, 150, 390), p = between(rng, 100, 300), out = (runs: number): Innings => ({ runs, wickets: 10, balls: null });
    const target = n + p - m;
    if (rng() < 0.25) return { kind: "played", score: make([out(n), out(p)], [out(m), { runs: Math.min(50, target - 1), wickets: 3, balls: null }]), claimed: "draw" };
    return rng() < 0.5 && target > 0
      ? { kind: "played", score: make([out(n), out(p)], [out(m), { runs: target + 1, wickets: between(rng, 0, 9), balls: null }]), claimed: battedFirst === "home" ? "away" : "home" }
      : { kind: "played", score: make([out(n + 300), out(p)], [out(m), out(20)]), claimed: battedFirst };
  }
  const full = oversOf(f)! * 6, first = between(rng, 60, 220), wickets = between(rng, 2, 10);
  const a: Innings = { runs: first, wickets, balls: wickets === 10 ? between(rng, 30, full) : full };
  const second = rng() < 0.05 ? first : Math.min(between(rng, 50, 230), first + between(rng, 1, 7));
  const b: Innings = second > first ? { runs: second, wickets: between(rng, 0, 9), balls: between(rng, 30, full) } : { runs: second, wickets: between(rng, 3, 9), balls: full };
  return { kind: "played", score: make([a], [b]), superOver: battedFirst };
}
export const isKnockout = (m: Match) => m.stage === "knockout" || m.stage === "third";
export const openMatches = (s: State) => s.matches.filter(m => !m.result && m.away !== null);
/** A 20-over win for one side by a set number of runs. */
export const win = (side: Side, by = 20): Input => ({ kind: "played", score: {
  battedFirst: side, home: [{ runs: side === "home" ? 100 + by : 100, wickets: 5, balls: 120 }], away: [{ runs: side === "away" ? 100 + by : 100, wickets: 5, balls: 120 }] } });
