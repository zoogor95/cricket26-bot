import { describe, expect, test } from "vitest";
import exportsFile from "../fixtures/page-exports.json";
import { finalPlaces, rateTournament, runningRanking, weighted } from "../../src/services/ranking.ts";
import { submit, voidResult, withdrawTeam } from "../../src/services/results.ts";
import { addTeams, createTournament, mergeTeams } from "../../src/services/setup.ts";
import { drawNext, generateFixtures } from "../../src/services/draw.ts";
import { importTournament } from "../../src/services/transfer.ts";
import { entryOf, load } from "../../src/services/store.ts";
import { rankingView } from "../../src/cards/views.ts";
import { toHtml } from "../../src/cards/html.ts";
import { toEmbeds } from "../../src/cards/embed.ts";
import type { Format } from "../../src/core/model.ts";
import { db, newGuild, organizer, ready, rows, seeded, type Setup } from "../helpers.ts";
import { openMatches, win } from "../play.ts";

/** Plays everything; the lower seed always wins, by more the better it is. */
async function done(setup: Setup) {
  const x = await ready(setup);
  for (;;) {
    const s = await load(db, x.guild, x.tid), m = openMatches(s)[0];
    if (!m) return { ...x, s };
    await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 40 - Math.min(m.home, m.away!)), x.org, x.rng);
  }
}

describe("the running formula", () => {
  test("latest counts in full, each earlier one 0.9 times the next, over the total weight", () => {
    expect(weighted([80])).toBe(80);
    expect(weighted([50, 100])).toBeCloseTo((50 + 90) / 1.9, 10);
    expect(weighted([10, 20, 30])).toBeCloseTo((10 + 18 + 24.3) / 2.71, 10);
  });
  test("the same rating every time stays the same", () => expect(weighted(Array(10).fill(80))).toBeCloseTo(80, 10));
});

describe("one tournament's rating", () => {
  test("round robin: 60 for place, 30 for wins, 10 for run rate", async () => {
    const { s } = await done({ teams: 3 });
    expect(finalPlaces(s)).toEqual(new Map([[1, 1], [2, 2], [3, 3]]));
    const r = rateTournament(s);
    expect(r.get(1)).toBe(100);
    expect(r.get(2)).toBe(30 + 15 + 5);
    expect(r.get(3)).toBe(0);
  });
  test("knockout: teams out in the same round share their places", async () => {
    const { s } = await done({ teams: 4, structure: "KO" }), p = finalPlaces(s);
    expect([...p.values()].sort()).toEqual([1, 2, 3.5, 3.5]);
  });
  test("a third-place match separates them", async () => {
    const { s } = await done({ teams: 4, structure: "KO", settings: { thirdPlace: true } });
    expect([...finalPlaces(s).values()].sort()).toEqual([1, 2, 3, 4]);
  });
  test("teams that miss the knockouts finish below those that reach them", async () => {
    const { s } = await done({ teams: 6, structure: "GROUPS_KO" }), p = finalPlaces(s);
    const reached = new Set(s.matches.filter(m => m.stage === "knockout").flatMap(m => [m.home, m.away!]));
    expect(p.size).toBe(6);
    for (const [seed, place] of p) expect(place <= 4).toBe(reached.has(seed));
  });
  test("every rating is between 0 and 100 in every structure", async () => {
    for (const setup of [{ teams: 5, structure: "KO" }, { teams: 7, structure: "GROUPS_KO" }, { teams: 5, structure: "RR_PLAYOFFS" }, { teams: 2, structure: "KO" }] as Setup[]) {
      const r = [...rateTournament((await done(setup)).s).values()];
      expect(r).toHaveLength(setup.teams!);
      for (const x of r) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(100); }
    }
  });
  test("a tie counts as half a win and a no result isn't counted", async () => {
    const x = await ready({ teams: 3 });
    for (const m of (await load(db, x.guild, x.tid)).matches) {
      const has1 = m.home === 1 || m.away === 1, score = { battedFirst: "home" as const, home: [{ runs: 100, wickets: 5, balls: 120 }], away: [{ runs: 100, wickets: 5, balls: 120 }] };
      await submit(db, m.id, !has1 ? { kind: "none" } : m.home === 2 || m.away === 2 ? { kind: "played", score } : { kind: "walkover", winner: m.home === 1 ? "home" : "away" }, x.org, x.rng);
    }
    const s = await load(db, x.guild, x.tid), r = rateTournament(s);
    expect(r.get(1)).toBe(60 + 22.5 + 5); // a win and a tie, and nobody has a better run rate
    expect(r.get(2)).toBe(30 + 15 + 5); // a tie and a no result
  });
  test("a team that withdrew finishes last", async () => {
    const x = await ready({ teams: 4 });
    await withdrawTeam(db, x.tid, entryOf(await load(db, x.guild, x.tid), 1)!.team, x.org, x.rng);
    for (const m of openMatches(await load(db, x.guild, x.tid)).filter(m => m.home !== 1 && m.away !== 1)) await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 40 - m.home), x.org, x.rng);
    const s = await load(db, x.guild, x.tid);
    expect(s.status).toBe("finished");
    expect(finalPlaces(s).get(1)).toBe(4);
    expect(rateTournament(s).has(1)).toBe(false); // its results are void, so it counts as sitting out
  });
});

/** A two-team cup in a server; the named winner wins. */
async function cup(guild: string, winner: string, loser: string, format: Format = "T20") {
  const org = organizer(guild), tid = await createTournament(db, { name: `Cup ${crypto.randomUUID().slice(0, 6)}`, format, structure: "KO" }, org);
  await addTeams(db, tid, `${winner},${loser}`, org);
  await generateFixtures(db, tid, org, seeded(1));
  await drawNext(db, tid, org, seeded(1)); await drawNext(db, tid, org, seeded(1));
  const s = await load(db, guild, tid), m = s.matches[0]!, side = entryOf(s, m.home)!.name === winner ? "home" as const : "away" as const;
  const score = JSON.parse(JSON.stringify(win(side)).replaceAll('"balls":120', `"balls":${format === "T10" ? 60 : 120}`));
  await submit(db, m.id, score, org, seeded(1));
  // Finish times decide the order, so keep them apart.
  await db.prepare("UPDATE tournaments SET finished_at = ? WHERE id = ?").bind(tid, tid).run();
  return { org, tid, match: m.id, side };
}
const list = async (guild: string, format?: Format) => (await runningRanking(db, guild, format)).map(r => [r.name, Number(r.rating.toFixed(2)), r.tournaments]);

describe("across tournaments", () => {
  test("missed tournaments are skipped, and servers stay separate", async () => {
    const guild = newGuild();
    await cup(guild, "A", "B"); await cup(guild, "B", "A"); await cup(guild, "C", "B");
    await cup(newGuild(), "Z", "A");
    // A: 0 then 100. B: 0, 100, 0. C: 100 once.
    expect(await list(guild)).toEqual([["C", 100, 1], ["A", 47.37, 2], ["B", 33.21, 3]]);
  });
  test("each format has its own ranking, and the overall one counts them all", async () => {
    const guild = newGuild();
    await cup(guild, "A", "B"); await cup(guild, "B", "A", "T10"); await cup(guild, "A", "C");
    expect(await list(guild, "T20")).toEqual([["A", 100, 2], ["B", 0, 1], ["C", 0, 1]]);
    expect(await list(guild, "T10")).toEqual([["B", 100, 1], ["A", 0, 1]]);
    expect(await list(guild, "TEST")).toEqual([]);
    expect(await list(guild)).toEqual([["A", 66.79, 3], ["B", 52.63, 2], ["C", 0, 1]]);
  });
  test("sitting out never changes a rating, but after three in a row the team is listed apart until it plays", async () => {
    const guild = newGuild(), a = async (format?: Format) => (await runningRanking(db, guild, format)).find(r => r.name === "A")!;
    await cup(guild, "A", "B");
    for (let i = 0; i < 2; i++) await cup(guild, "B", "C");
    expect(await a()).toMatchObject({ rating: 100, tournaments: 1, of: 3, out: false });
    await cup(guild, "B", "C", "T10");
    expect(await a()).toMatchObject({ rating: 100, tournaments: 1, of: 4, out: true });
    expect((await a("T20")).out).toBe(false); // only two T20 tournaments missed
    expect((await runningRanking(db, guild)).map(r => r.name)).toEqual(["B", "C", "A"]);
    await cup(guild, "A", "C");
    expect((await a()).out).toBe(false);
  });
  test("a corrected result changes the ranking, and voiding takes it away", async () => {
    const guild = newGuild(), c = await cup(guild, "A", "B");
    expect(await list(guild)).toEqual([["A", 100, 1], ["B", 0, 1]]);
    await submit(db, c.match, win(c.side === "home" ? "away" : "home"), c.org, seeded(1));
    expect(await list(guild)).toEqual([["B", 100, 1], ["A", 0, 1]]);
    await voidResult(db, c.match, c.org, seeded(1));
    expect(await list(guild)).toEqual([]);
  });
  test("a merged team keeps its ratings", async () => {
    const guild = newGuild(), org = organizer(guild);
    await cup(guild, "A", "B"); await cup(guild, "C", "D");
    const id = async (name: string) => (await rows("SELECT id FROM teams WHERE guild = ? AND name = ?", guild, name))[0].id;
    await mergeTeams(db, await id("A"), await id("D"), org);
    expect(await list(guild)).toContainEqual(["D", 47.37, 2]);
  });
  test("an imported finished tournament counts", async () => {
    const org = organizer(newGuild()), { done: d } = exportsFile;
    await importTournament(db, JSON.stringify(d.data), {}, org, seeded(1));
    const all = await runningRanking(db, org.guild);
    expect(all).toHaveLength(6);
    expect(all.map(r => r.name)).toContain(d.data.players.find(p => p.id === d.champion)!.team);
  });
  test("its card numbers the teams that are playing and explains the rest", async () => {
    const guild = newGuild();
    await cup(guild, "Alpha", "Bravo");
    for (let i = 0; i < 3; i++) await cup(guild, "Bravo", "Coast");
    const v = rankingView(await runningRanking(db, guild), "T20");
    expect(v.head.title).toBe("T20 ranking");
    expect(v.rows.map(r => [r.team.name, r.place, r.played])).toEqual([["Bravo", 1, "4 of 4"], ["Coast", 2, "3 of 3"], ["Alpha", null, "1 of 4"]]);
    for (const text of [toHtml(v, "night").html, JSON.stringify(toEmbeds(v))]) expect(text).toMatch(/sitting out/i);
    expect(rankingView([]).head.title).toBe("Overall ranking");
  });
  test("its card shows every team in order", async () => {
    const guild = newGuild();
    await cup(guild, "Alpha", "Bravo");
    const v = rankingView(await runningRanking(db, guild));
    for (const text of [toHtml(v, "night").html, JSON.stringify(toEmbeds(v))]) { expect(text).toContain("100.0"); expect(text.indexOf("Alpha")).toBeLessThan(text.indexOf("Bravo")); }
  });
});

test.each(["third", "final"])("a third-place match with no result shares the places (%s first)", async first => {
  const x = await ready({ teams: 4, structure: "KO", settings: { thirdPlace: true } }), at = () => load(db, x.guild, x.tid);
  for (const m of openMatches(await at())) await submit(db, m.id, win("home"), x.org, x.rng);
  const third = (await at()).matches.find(m => m.stage === "third")!, final = (await at()).matches.find(m => m.stage === "knockout" && m.round === 2)!;
  const steps = [() => submit(db, third.id, { kind: "none" }, x.org, x.rng), () => submit(db, final.id, win("home"), x.org, x.rng)];
  for (const go of first === "third" ? steps : steps.reverse()) await go();
  const s = await at(), places = finalPlaces(s);
  expect(s.status).toBe("finished");
  expect([places.get(third.home), places.get(third.away!)]).toEqual([3.5, 3.5]);
});
