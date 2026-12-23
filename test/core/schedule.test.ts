import { describe, expect, test } from "vitest";
import { limitedRobin, roundRobin, splitGroups, suggestGroups } from "../../src/core/schedule.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const sizes = ids(16).slice(1);
import { seeded } from "../helpers.ts";
const pair = ([a, b]: [number, number]) => [a, b].sort((x, y) => x - y).join("-");

describe.each(sizes)("round robin of %i", n => {
  const single = roundRobin(ids(n), false), double = roundRobin(ids(n), true);
  test("everyone meets once, or twice with sides swapped", () => {
    const all = single.flat();
    expect(all).toHaveLength((n * (n - 1)) / 2);
    expect(new Set(all.map(pair)).size).toBe(all.length);
    expect(double.flat()).toHaveLength(all.length * 2);
    expect(new Set(double.flat().map(p => p.join("-"))).size).toBe(all.length * 2);
  });
  test("the second half repeats the first with sides swapped", () =>
    expect(double).toEqual([...single, ...single.map(r => r.map(([h, a]) => [a, h]))]));
  test("nobody plays twice in a round and one team rests when odd", () => {
    for (const round of double) {
      expect(new Set(round.flat()).size).toBe(round.length * 2);
      expect(round).toHaveLength(Math.floor(n / 2));
    }
    expect(single).toHaveLength(n % 2 ? n : n - 1);
  });
  test("home and away are shared out evenly", () => {
    for (const id of ids(n)) {
      const home = single.flat().filter(p => p[0] === id).length;
      expect(Math.abs(home - (n - 1 - home))).toBeLessThanOrEqual(1);
    }
  });
});

describe.each(sizes)("a limited round robin of %i", n => {
  const games = ids(2 * (n - 1)).filter(g => (g * n) % 2 === 0), draws = games.flatMap(g => [1, 2, 3].map(x => ({ g, rounds: limitedRobin(ids(n), g, seeded(x)) })));
  test("every team gets exactly that many, half of them at home", () => {
    for (const { g, rounds } of draws) for (const id of ids(n)) {
      const mine = rounds.flat().filter(p => p.includes(id)), home = mine.filter(p => p[0] === id).length;
      expect(mine).toHaveLength(g);
      expect(Math.abs(home - (g - home))).toBeLessThanOrEqual(1);
    }
  });
  test("nobody meets twice before meeting everyone, and then the other way round", () => {
    for (const { g, rounds } of draws) {
      const all = rounds.flat(), once = (n * (n - 1)) / 2;
      expect(new Set(all.slice(0, once).map(pair)).size).toBe(Math.min(once, all.length));
      expect(new Set(all.map(p => p.join("-"))).size).toBe(all.length);
      if (g >= n - 1) expect(new Set(all.map(pair)).size).toBe(once);
    }
  });
  test("nobody plays twice in a round, and there are no more rounds than needed", () => {
    for (const { g, rounds } of draws) {
      for (const round of rounds) expect(new Set(round.flat()).size).toBe(round.length * 2);
      const least = (x: number) => (n % 2 === 0 ? x : x && Math.min(n, x + 1)), full = n - 1;
      expect(rounds).toHaveLength(g > full ? least(full) + least(g - full) : least(g));
    }
  });
});

test("a limited round robin is a different draw each time", () => {
  const draw = (x: number) => limitedRobin(ids(10), 6, seeded(x)).flat().map(pair).sort().join();
  expect(draw(1)).toBe(draw(1));
  expect(new Set(ids(20).map(draw)).size).toBe(20);
  // Every pair can come up: each of the 45 should meet in about two draws of three.
  const met = new Map<string, number>();
  for (const x of ids(300)) for (const p of limitedRobin(ids(10), 6, seeded(x)).flat()) met.set(pair(p), (met.get(pair(p)) ?? 0) + 1);
  expect(met.size).toBe(45);
  for (const times of met.values()) { expect(times).toBeGreaterThan(150); expect(times).toBeLessThan(250); }
});

test.each([[6, 15], [8, 28], [16, 120]])("%i teams make %i matches", (n, m) =>
  expect(roundRobin(ids(n), false).flat()).toHaveLength(m));

test("groups are filled in snake order and differ by at most one", () => {
  expect(splitGroups(ids(6), 2)).toEqual([[1, 4, 5], [2, 3, 6]]);
  for (let n = 6; n <= 16; n++) for (let g = 2; g <= Math.min(5, Math.floor(n / 3)); g++) {
    const groups = splitGroups(ids(n), g), s = groups.map(x => x.length);
    expect(groups.flat().sort((a, b) => a - b)).toEqual(ids(n));
    expect(Math.max(...s) - Math.min(...s)).toBeLessThanOrEqual(1);
    expect(Math.min(...s)).toBeGreaterThanOrEqual(3);
  }
});

test("suggests groups of about four", () => {
  expect([6, 8, 11, 12, 16].map(suggestGroups)).toEqual([2, 2, 3, 3, 4]);
  for (let n = 6; n <= 16; n++) expect(Math.floor(n / suggestGroups(n))).toBeGreaterThanOrEqual(3);
});
