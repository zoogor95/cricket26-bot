import { describe, expect, test } from "vitest";
import { firstRound, nextRound, type Pairing } from "../../src/core/bracket.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
/** Plays a bracket where the better seed always wins; returns each round's pairings. */
function play(seeds: number[]): Pairing[][] {
  const rank = (id: number) => seeds.indexOf(id), rounds = [firstRound(seeds)];
  while (rounds.at(-1)!.length > 1)
    rounds.push(nextRound(rounds.at(-1)!.map(p => (p.away === null || rank(p.home) < rank(p.away) ? p.home : p.away))));
  return rounds;
}

describe.each(ids(16).slice(1))("knockout of %i", n => {
  const rounds = play(ids(n)), first = rounds[0]!;
  const byes = first.filter(p => p.away === null).map(p => p.home).sort((a, b) => a - b);
  test("everyone appears once in the first round", () =>
    expect(first.flatMap(p => (p.away === null ? [p.home] : [p.home, p.away])).sort((a, b) => a - b)).toEqual(ids(n)));
  test("byes go to the top seeds, only in the first round", () => {
    expect(byes).toEqual(ids(2 ** Math.ceil(Math.log2(n)) - n));
    for (const r of rounds.slice(1)) expect(r.every(p => p.away !== null)).toBe(true);
  });
  test("the top two seeds can only meet in the final", () =>
    expect([rounds.at(-1)![0]!.home, rounds.at(-1)![0]!.away].sort()).toEqual([1, 2]));
  test("slots are numbered in order", () =>
    rounds.forEach(r => expect(r.map(p => p.slot)).toEqual(r.map((_, i) => i))));
});

test("four seeds play 1 v 4 and 2 v 3", () =>
  expect(firstRound([1, 2, 3, 4]).map(p => [p.home, p.away])).toEqual([[1, 4], [2, 3]]));

test("two groups with two qualifiers cross over", () => {
  // A1=11 B1=21 A2=12 B2=22, group winners seeded first
  for (const seeds of [[11, 21, 12, 22], [11, 21, 22, 12], [21, 11, 12, 22], [21, 11, 22, 12]]) {
    const pairs = firstRound(seeds, new Map(seeds.map(s => [s, Math.floor(s / 10)]))).map(p => [p.home, p.away]);
    expect(pairs).toContainEqual([11, 22]);
    expect(pairs).toContainEqual([21, 12]);
  }
});

test("teams from the same group are kept apart in the first round where possible", () => {
  for (let groups = 2; groups <= 5; groups++) for (let q = 1; q <= 4; q++) {
    if (groups * q > 16 || groups * q < 2) continue;
    const seeds = ids(q).flatMap(r => ids(groups).map(g => g * 10 + r));
    const groupOf = new Map(seeds.map(s => [s, Math.floor(s / 10)]));
    const first = firstRound(seeds, groupOf);
    expect(first.filter(p => p.away !== null && groupOf.get(p.home) === groupOf.get(p.away))).toEqual([]);
    const plain = firstRound(seeds);
    expect(first.map(p => [p.home, p.away === null])).toEqual(plain.map(p => [p.home, p.away === null]));
  }
});

test("an unavoidable clash still gives a full bracket", () =>
  expect(firstRound([1, 2, 3, 4], new Map([[1, 1], [2, 1], [3, 1], [4, 1]]))).toHaveLength(2));
