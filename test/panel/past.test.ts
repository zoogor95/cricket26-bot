import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { db, rows, type Setup } from "../helpers.ts";
import { openMatches } from "../play.ts";
import { queries, sent, server } from "../discord/bot.ts";
import { ipl2, season2, season3, season4, test1, test2 } from "../past.ts";
import { browser, discordSite, people, signIn } from "./panel.ts";

beforeEach(() => discordSite());
afterEach(() => { vi.unstubAllGlobals(); });
async function open(setup: Setup = {}) { const x = await server(setup); people[x.guild] = { boss: ["R"] }; return { ...x, web: browser(await signIn(), x.guild) }; }

describe("past tournaments", () => {
  test("are checked, then added, without a word in Discord", async () => {
    const x = await open(), c = await x.web.act("past.check", { text: season3 });
    expect(c.body.check).toMatchObject({ champion: "Beast Bashers", runnerUp: "Seattle Strikers", results: 39 });
    expect((await x.web.get()).body.tournaments).toHaveLength(1);
    const added = await x.web.act("past.add", { text: season3 }), v = (await x.web.get(`/t/${added.body.id}`)).body;
    expect(v).toMatchObject({ status: "finished", winner: { champion: { name: "Beast Bashers" } }, past: { dates: "5 Dec 2023 to 28 Dec 2023", notes: [expect.any(String), expect.any(String)] } });
    expect(sent).toHaveLength(0);
  });
  test("are listed by when they finished, after what is running", async () => {
    const x = await open();
    for (const text of [test2, season2, season3]) expect((await x.web.act("past.add", { text })).status).toBe(200);
    const list = (await x.web.get()).body.tournaments;
    expect(list.map((t: any) => [t.name, t.finished])).toEqual([["Cup", null], ["Test 2", "Finished 21 Jan 2024"], ["The League, Season 3", "Finished 28 Dec 2023"], ["The League, Season 2", "Finished 2 Oct 2023"]]);
  });
  test("one with only its champion is listed without scores or an invented date", async () => {
    const x = await open(), { body } = await x.web.act("past.add", { text: season4 }); await x.web.act("past.add", { text: test1.replace(/^Finished.*\n/m, "") });
    expect((await x.web.get()).body.tournaments.slice(1).map((t: any) => [t.name, t.scoreless, t.structureName, t.finished, t.champion, "past" in t])).toEqual([
      ["The League, Season 4 (IPLxPSL edition)", true, "No scores recorded", "Finished between 17 Mar 2024 and 11 Jun 2024", "Seattle Strikers", false], ["Test 1", true, "No scores recorded", "Date not known", "Bay Area Battalions", false]]);
    expect((await x.web.get(`/t/${body.id}`)).body).toMatchObject({ structureName: "No scores recorded", past: { scoreless: true, dates: "Finished between 17 Mar 2024 and 11 Jun 2024" }, matches: [], bracket: null, table: null, winner: { how: "The scores aren't known" } });
    expect((await x.web.get("/cabinets")).body.cabinets.find((c: any) => c.name === "Seattle Strikers").trophies[0].when).toBe("Finished between 17 Mar 2024 and 11 Jun 2024");
  });
  test("a score without its overs can be corrected in a past tournament, but not entered in a new one", async () => {
    const x = await open(), { body } = await x.web.act("past.add", { text: ipl2 }), v = (await x.web.get(`/t/${body.id}`)).body, m = v.matches.find((q: any) => q.result.home === "99 all out" || q.result.away === "99 all out"), scores = { kind: "played", first: m.result.first, s1: "98 all out", s2: "70 all out" };
    expect((await x.web.act("result", { match: m.id, ...scores })).status).toBe(200);
    const live = (await x.web.get(`/t/${x.tid}`)).body.matches.find((q: any) => q.away && !q.result);
    expect((await x.web.act("result", { match: live.id, ...scores, first: "home" })).body.error).toMatch(/overs are missing/);
  });
  test("a mistake is explained with its line, and stays under the free limits", async () => {
    const x = await open();
    expect((await x.web.act("past.check", { text: season2.replace("KK 80/10 (10.2)", "KK 80/9 (10.2)") })).body.error).toMatch(/^Match 1: /);
    queries.used = 0; expect((await x.web.act("past.add", { text: season2 })).status).toBe(200);
    expect(queries.used).toBeLessThanOrEqual(30);
  });
  test("every match says what it is, and keeps being told or shortened when edited", async () => {
    const x = await open(), { body } = await x.web.act("past.add", { text: season3 }), two = await x.web.act("past.add", { text: season2 });
    const v = (await x.web.get(`/t/${body.id}`)).body, m = v.matches.find((q: any) => q.label === "Match 16"), d = (await x.web.get(`/t/${two.body.id}`)).body.matches.find((q: any) => q.label === "Match 29");
    expect([m.section, m.result.kind, d.result.kind, d.result.by]).toEqual(["League matches", "told", "shortened", "23 runs"]);
    expect(v.matches.at(-1)).toMatchObject({ section: "Final", superOver: true });
    expect((await x.web.act("result", { match: m.id, kind: "told", first: "home", s1: "122/9 (14.3)", s2: "101 all out (14.4)" })).status).toBe(200);
    expect((await x.web.act("result", { match: d.id, kind: "shortened", first: "home", s1: "109 all out (16.1)", s2: "76/9 (8.3)", winner: "home", by: "24 runs" })).status).toBe(200);
    expect((await rows("SELECT result->>'by' AS n FROM matches WHERE id = ?", d.id))[0].n).toBe("24 runs");
    expect((await x.web.act("result", { match: d.id, kind: "shortened", first: "home", s1: "109 all out (16.1)", s2: "76/9 (8.3)", winner: "home", by: "lots" })).body.error).toMatch(/23 runs/);
  });
});

test("the new formats show their own names, and who won a Super Over", async () => {
  const x = await open({ teams: 4, structure: "RR_PLAYOFFS", settings: { playoffs: "ipl", leagueSuperOver: true } }), m = openMatches(await x.state())[0]!;
  await x.web.act("result", { match: m.id, kind: "played", first: "home", s1: "150/5 (20)", s2: "150/9 (20)", super: "away" });
  for (let q; (q = openMatches(await x.state())[0]) && q.stage === "league";) await x.web.act("result", { match: q.id, kind: "played", first: "home", s1: `${150 + q.id % 40}/5 (20)`, s2: "100/9 (20)" });
  const v = (await x.web.get(`/t/${x.tid}`)).body;
  expect(v.matches[0]).toMatchObject({ winner: "away", superOver: true, section: "Round 1" });
  expect(v.matches.slice(-2).map((q: any) => q.section)).toEqual(["Qualifier 1", "Eliminator"]);
});

test("statistics for a tournament, a format or everything", async () => {
  const x = await open(), a = await x.web.act("past.add", { text: season3 });
  await x.web.act("past.add", { text: test2 });
  const get = async (q: string) => (await x.web.get(`/stats${q}`)).body;
  expect((await get(`?tournament=${a.body.id}`))).toMatchObject({ head: { tournament: "The League, Season 3" }, records: [{ title: "Highest scores", rows: [{ score: "354/8 (20)" }, {}, {}, {}, {}] }, {}] });
  expect((await get("?format=TEST")).records[0].rows[0].score).toBe("353 all out");
  expect((await get("")).recordNotes[0]).toMatch(/mixes/);
  expect((await get("?format=T20")).chases[0]).toMatchObject({ team: { name: expect.any(String) }, first: expect.stringMatching(/^\d+% \(/) });
  expect((await x.web.get("/stats?format=nope")).status).toBe(400);
  expect((await x.web.get("/stats?tournament=999999")).status).toBe(400);
  await db.prepare("SELECT 1").first();
});
