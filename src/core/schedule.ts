import type { Rng } from "./model.ts";

/** Circle method: each round is a list of [home, away]. With an odd number, whoever is missing from a round rests. */
export function roundRobin(ids: number[], double: boolean): [number, number][][] {
  const even = ids.length % 2 === 0, circle = even ? ids.slice(0, -1) : ids, fixed = even ? ids.at(-1)! : null;
  const m = circle.length, at = (i: number) => circle[((i % m) + m) % m]!;
  const rounds = circle.map((_, r) => {
    const pairs: [number, number][] = [];
    if (fixed !== null) pairs.push(r % 2 ? [fixed, at(r)] : [at(r), fixed]);
    // Alternating by distance gives every team the same number of home games.
    for (let i = 1; i <= (m - 1) / 2; i++) pairs.push(i % 2 ? [at(r + i), at(r - i)] : [at(r - i), at(r + i)]);
    return pairs;
  });
  return double ? [...rounds, ...rounds.map(r => r.map(([h, a]): [number, number] => [a, h]))] : rounds;
}

type Pair = [home: number, away: number];
const key = ([a, b]: Pair) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function shuffled(ids: number[], rng: Rng): number[] {
  const list = [...ids];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j]!, list[i]!]; }
  return list;
}

/** Who is at home in each pair, so everyone's home and away games differ by one at most. Walks along unused matches, home to away: every team is left as often as it is reached. */
function homes(pairs: Pair[]): Map<string, number> {
  const ids = [...new Set(pairs.flat())], odd = ids.filter(id => pairs.filter(p => p.includes(id)).length % 2), home = new Map<string, number>();
  // Teams with an odd number of matches also meet nobody (null), which makes every number even.
  const links: { ends: (number | null)[]; used: boolean }[] = [...pairs, ...odd.map(id => [id, null])].map(ends => ({ ends, used: false }));
  for (const start of ids) for (let at: number | null = start; ;) {
    const link = links.find(l => !l.used && l.ends.includes(at));
    if (!link) break;
    const to: number | null = link.ends[link.ends[0] === at ? 1 : 0]!;
    link.used = true;
    if (at !== null && to !== null) home.set(key([at, to]), at);
    at = to;
  }
  return home;
}

/** A random round robin of this many matches each. Nobody meets twice until everyone has met, and then it is the other way round. teams x games must be even. */
export function limitedRobin(ids: number[], games: number, rng: Rng): Pair[][] {
  const all = ids.length - 1;
  const some = (n: number): Pair[][] => {
    const rounds = roundRobin(shuffled(ids, rng), false);
    if (ids.length % 2 === 0 || n === all) return rounds.slice(0, ids.length % 2 ? undefined : n);
    // One team rests in each round, so n + 1 rounds leave the teams that never rested with a match too many. They all meet each other in the middle round, after its first n / 2 matches.
    const kept = rounds.slice(0, n + 1), [middle] = kept.splice(n / 2, 1);
    return [...kept, middle!.slice(0, n / 2)];
  };
  const first = some(Math.min(games, all)), again = games > all ? some(games - all) : [], twice = new Set(again.flat().map(key));
  // A pair that meets twice is at home once each, so only the others need sharing out.
  const home = homes(first.flat().filter(p => !twice.has(key(p))));
  for (const p of first.flat()) if (twice.has(key(p))) home.set(key(p), p[0]);
  const face = (rounds: Pair[][], back: boolean) => rounds.map(r => r.map(([a, b]): Pair => ((home.get(key([a, b])) === a) !== back ? [a, b] : [b, a])));
  return [...face(first, false), ...face(again, true)];
}

/** Deals seeds out in snake order: 1 2 3, then 6 5 4, then 7 8 9. */
export function splitGroups(seeds: number[], count: number): number[][] {
  const groups: number[][] = Array.from({ length: count }, () => []);
  seeds.forEach((s, i) => {
    const row = Math.floor(i / count), col = i % count;
    groups[row % 2 ? count - 1 - col : col]!.push(s);
  });
  return groups;
}

export const suggestGroups = (n: number): number => Math.max(2, Math.min(5, Math.floor(n / 3), Math.round(n / 4)));
