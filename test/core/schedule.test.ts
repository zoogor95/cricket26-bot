import { describe, expect, test } from "vitest";
import { roundRobin, splitGroups, suggestGroups } from "../../src/core/schedule.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const sizes = ids(16).slice(1);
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
