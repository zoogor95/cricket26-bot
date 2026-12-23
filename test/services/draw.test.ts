import { describe, expect, test } from "vitest";
import { drawNext, fillSeed, generateFixtures, resetDraw } from "../../src/services/draw.ts";
import { addTeams, createTournament } from "../../src/services/setup.ts";
import { load, undrawn } from "../../src/services/store.ts";
import { db, newGuild, organizer, ready, rows, seeded } from "../helpers.ts";

const state = (x: { guild: string; tid: number }) => load(db, x.guild, x.tid);

test("fixtures come first, with seeds only", async () => {
  const org = organizer(newGuild());
  const tid = await createTournament(db, { name: "Cup", format: "T20", structure: "GROUPS_KO", teamCount: 6 }, org);
  await generateFixtures(db, tid, org, seeded(1));
  const s = await load(db, org.guild, tid);
  expect(s.seeds.map(x => [x.seed, x.team, x.group])).toEqual([[1, null, 0], [2, null, 1], [3, null, 1], [4, null, 0], [5, null, 0], [6, null, 1]]);
  expect(s.matches).toHaveLength(6);
  expect(new Set(s.matches.map(m => m.conditions!.venue)).size).toBe(6);
  await addTeams(db, tid, "A,B,C,D,E", org);
  await expect(drawNext(db, tid, org, seeded(1))).rejects.toThrow(/1 more team/);
  await expect(addTeams(db, tid, "F,G", org)).rejects.toThrow(/6/);
  await addTeams(db, tid, "F", org);
  expect((await drawNext(db, tid, org, seeded(1))).seed).toBe(1);
});

test.each([["RR", 6, 15], ["RR_PLAYOFFS", 8, 28], ["GROUPS_KO", 16, 24], ["KO", 16, 8]] as const)("%s of %i makes %i matches", async (structure, teams, n) =>
  expect((await state(await ready({ teams, structure, draw: false }))).matches).toHaveLength(n));

test("a 16-team double round robin is stored", async () => {
  const s = await state(await ready({ teams: 16, settings: { double: true }, draw: false }));
  expect(s.matches).toHaveLength(240);
  expect(new Set(s.matches.map(m => m.round)).size).toBe(30);
});

describe("a chosen number of matches per team", () => {
  const count = (s: { matches: { home: number; away: number | null }[] }, seed: number) => s.matches.filter(m => m.home === seed || m.away === seed).length;
  test("the draw is over seeds, and teams go into them later", async () => {
    const x = await ready({ teams: 10, structure: "RR_PLAYOFFS", settings: { leagueGames: 6 }, draw: false }), s = await state(x);
    expect(s.matches).toHaveLength(30);
    expect(s.seeds.map(q => [q.seed, q.team, count(s, q.seed)])).toEqual(Array.from({ length: 10 }, (_, i) => [i + 1, null, 6]));
    expect(new Set(s.matches.map(m => m.round))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    await drawNext(db, x.tid, x.org, seeded(1));
    expect((await state(x)).matches).toEqual(s.matches);
  });
  test("remaking the fixtures draws them again", async () => {
    const x = await ready({ teams: 10, settings: { leagueGames: 6, conditions: false }, draw: false }), pairs = async () => (await state(x)).matches.map(m => `${m.home}-${m.away}`);
    const before = await pairs();
    await generateFixtures(db, x.tid, x.org, seeded(77));
    expect(await pairs()).not.toEqual(before);
  });
  test("a number that can't work is refused, and nothing changes", async () => {
    const x = await ready({ teams: 9, draw: false }), before = await state(x);
    await expect(generateFixtures(db, x.tid, x.org, seeded(1), { leagueGames: 5 })).rejects.toThrow(/9 teams can't play 5 matches each/);
    expect(await state(x)).toEqual(before);
  });
  test("a second stage still follows, and is not limited", async () => {
    const x = await ready({ teams: 8, structure: "TWO_RR", settings: { leagueGames: 4 }, draw: false });
    expect((await state(x)).matches).toHaveLength(16);
  });
});

test("byes are kept in the bracket without conditions", async () => {
  const s = await state(await ready({ teams: 6, structure: "KO", draw: false }));
  expect(s.matches.filter(m => m.away === null).map(m => [m.home, m.conditions])).toEqual([[1, null], [2, null]]);
  expect(s.matches).toHaveLength(4);
});

test("conditions can be switched off or limited to a region", async () => {
  expect((await state(await ready({ draw: false, settings: { conditions: false } }))).matches.every(m => m.conditions === null)).toBe(true);
  const s = await state(await ready({ draw: false, settings: { regions: ["Wales"] } }));
  expect(new Set(s.matches.map(m => m.conditions!.venue))).toEqual(new Set(["Sophia Gardens"]));
});

test("seeds fill lowest first, each with a different team, until none are left", async () => {
  const x = await ready({ teams: 5, draw: false });
  const drawn = [];
  for (let i = 0; i < 5; i++) drawn.push(await drawNext(db, x.tid, x.org, seeded(i)));
  expect(drawn.map(d => d.seed)).toEqual([1, 2, 3, 4, 5]);
  expect(new Set(drawn.map(d => d.team.id)).size).toBe(5);
  await expect(drawNext(db, x.tid, x.org, seeded(9))).rejects.toThrow(/All seeds/);
  expect((await state(x)).seeds.map(s => s.team)).toEqual(drawn.map(d => d.team.id));
});

test("two draws at once fill two different seeds", async () => {
  const x = await ready({ teams: 6, draw: false });
  const two = await Promise.all([drawNext(db, x.tid, x.org, seeded(1)), drawNext(db, x.tid, x.org, seeded(1))]);
  expect(two.map(d => d.seed).sort()).toEqual([1, 2]);
  expect(two[0]!.team.id).not.toBe(two[1]!.team.id);
});

test("every undrawn team is equally likely", async () => {
  const s = await state(await ready({ teams: 6, draw: false })), rng = seeded(42), n = new Map<number, number>();
  for (let i = 0; i < 6000; i++) { const t = undrawn(s, rng)!.team; n.set(t, (n.get(t) ?? 0) + 1); }
  expect(n.size).toBe(6);
  for (const count of n.values()) expect(Math.abs(count - 1000)).toBeLessThan(120);
});

test("the draw can be reset, and is recorded", async () => {
  const x = await ready({ teams: 4 });
  await resetDraw(db, x.tid, x.org);
  expect((await state(x)).seeds.every(s => s.team === null)).toBe(true);
  expect((await rows("SELECT what FROM history WHERE tournament_id = ?", x.tid)).map(r => r.what)).toEqual(expect.arrayContaining(["Seed 1 drawn", "draw reset"]));
});

test("nothing can be reset, redrawn or regenerated after a result", async () => {
  const x = await ready({ teams: 4 }), m = (await state(x)).matches[0]!;
  await db.prepare("UPDATE matches SET result = ? WHERE id = ?").bind(JSON.stringify({ outcome: "home", walkover: true }), m.id).run();
  await expect(resetDraw(db, x.tid, x.org)).rejects.toThrow(/result/);
  await expect(generateFixtures(db, x.tid, x.org, x.rng)).rejects.toThrow(/result/);
});

test("regenerating replaces the fixtures and clears the draw", async () => {
  const x = await ready({ teams: 4 });
  await generateFixtures(db, x.tid, x.org, seeded(3), { double: true });
  const s = await state(x);
  expect([s.matches.length, s.settings.double, s.seeds.every(q => q.team === null)]).toEqual([12, true, true]);
});

test("the organizer can fill seeds by hand only when random draw is off", async () => {
  const a = await ready({ teams: 4, draw: false });
  await expect(fillSeed(db, a.tid, 1, a.teams[0]!.id, a.org)).rejects.toThrow(/random/);
  const b = await ready({ teams: 4, draw: false, settings: { randomDraw: false } });
  await expect(drawNext(db, b.tid, b.org, b.rng)).rejects.toThrow(/by hand/);
  await fillSeed(db, b.tid, 3, b.teams[0]!.id, b.org);
  await expect(fillSeed(db, b.tid, 2, b.teams[0]!.id, b.org)).rejects.toThrow(/already/);
  expect((await state(b)).seeds[2]!.team).toBe(b.teams[0]!.id);
});
