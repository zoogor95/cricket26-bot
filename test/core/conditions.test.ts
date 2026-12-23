import { expect, test } from "vitest";
import file from "../../game-options.json";
import { generate, type Options } from "../../src/core/conditions.ts";
import { RuleError } from "../../src/core/model.ts";

const all = { regions: [], noSmall: false };
const o: Options = file;
/** Repeatable random numbers (mulberry32). */
const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const country = (name: string) => o.venues.find(v => v.n === name)!.c;

test("the options file has 70 different grounds and the organizer's lists", () => {
  expect(new Set(o.venues.map(v => v.n)).size).toBe(70);
  expect(o.pitches).toEqual(["Dry", "Dusty", "Grassy", "Grassy/Dry", "Grassy/Dusty", "Standard"]);
  expect([o.ages, o.cracks, o.hardness]).toEqual([["Day 1", "Day 2"], ["None", "Light", "Heavy"], ["Soft", "Medium", "Hard"]]);
});

test("every value comes from the lists", () => {
  const rng = seeded(1);
  for (let i = 0; i < 300; i++) {
    const c = generate(o, rng, all);
    expect([o.pitches.includes(c.pitch), o.ages.includes(c.age), o.cracks.includes(c.cracks), o.hardness.includes(c.hardness)]).toEqual([true, true, true, true]);
  }
});

test("no ground repeats until all are used", () => {
  const rng = seeded(2), used: string[] = [];
  for (let i = 0; i < 140; i++) used.push(generate(o, rng, all, used).venue);
  expect(new Set(used.slice(0, 70)).size).toBe(70);
  expect(new Set(used.slice(70)).size).toBe(70);
});

test("a requested ground is kept, even one the filter leaves out", () => {
  const rng = seeded(3);
  expect(generate(o, rng, all, [], "Lord's").venue).toBe("Lord's");
  expect(generate(o, rng, { regions: ["India"], noSmall: true }, ["Taunton County Ground"], "Taunton County Ground").venue).toBe("Taunton County Ground");
});

test("filters limit the grounds", () => {
  const rng = seeded(4), small = new Set(o.venues.filter(v => v.small).map(v => v.n));
  expect(small.size).toBe(10);
  for (let i = 0; i < 300; i++) {
    expect(country(generate(o, rng, { regions: ["England"], noSmall: false }).venue)).toBe("England");
    expect(small.has(generate(o, rng, { regions: [], noSmall: true }).venue)).toBe(false);
  }
});

test("a filter with no grounds is refused", () => {
  expect(() => generate(o, seeded(5), { regions: ["Atlantis"], noSmall: false })).toThrow(RuleError);
  expect(() => generate({ ...o, venues: [] }, seeded(5), all)).toThrow(RuleError);
});

test("pitches lean towards the region but stay varied", () => {
  const tally = (venue: string, seed: number) => {
    const rng = seeded(seed), n: Record<string, number> = {};
    for (let i = 0; i < 5000; i++) { const p = generate(o, rng, all, [], venue).pitch; n[p] = (n[p] ?? 0) + 1; }
    return n;
  };
  const india = tally("Eden Gardens", 6), england = tally("Lord's", 7), unknown = tally("Some new ground", 8);
  expect(india.Dusty!).toBeGreaterThan(england.Dusty! * 1.5);
  expect(england.Grassy!).toBeGreaterThan(india.Grassy! * 1.5);
  for (const t of [india, england]) expect(Object.keys(t).sort()).toEqual([...o.pitches].sort());
  for (const p of o.pitches) expect(Math.abs(unknown[p]! - 5000 / 6)).toBeLessThan(120);
});
