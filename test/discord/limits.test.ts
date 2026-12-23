import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { scheduled } from "../../src/index.ts";
import { updateSettings } from "../../src/services/setup.ts";
import { load } from "../../src/services/store.ts";
import { db, ready } from "../helpers.ts";
import { openMatches } from "../play.ts";
import { boss, buttons, clock, discord, queries, server, testEnv } from "./bot.ts";

// The free plan allows 50 database queries per request.
const LIMIT = 50;
beforeEach(() => discord());
afterEach(() => { vi.unstubAllGlobals(); });

test("entering any score, up to one that finishes a tournament", async () => {
  const first = await server({ teams: 2, structure: "KO", format: "T10" }), fields = (o: number) => ({ first: "home", s1: `120/5 (${o})`, s2: `90/9 (${o})`, super: "" });
  await first.fill(boss, `res:${(await first.state()).matches[0]!.id}:played`, fields(10));
  const y = await ready({ teams: 16, structure: "KO", guild: first.guild, name: "Two", settings: { thirdPlace: true } });
  let most = 0;
  for (let m; (m = openMatches(await load(db, y.guild, y.tid))[0]);) { await first.fill(boss, `res:${m.id}:played`, fields(20)); if (queries.reply > most) { most = queries.reply; } }
  console.log("most queries for one score", most);
  expect(most).toBeLessThanOrEqual(LIMIT);
});
test("the result that opens a second stage", async () => {
  const x = await server({ teams: 16, structure: "TWO_RR", settings: { secondTeams: 8, secondDouble: true } }), last = (await x.state()).matches.at(-1)!;
  // The better seed wins every other match, so nobody is level.
  await db.prepare("UPDATE matches SET result = json_object('outcome', iif(home < away, 'home', 'away'), 'walkover', json('true')) WHERE tournament_id = ? AND id != ?").bind(x.tid, last.id).run();
  await x.fill(boss, `res:${last.id}:played`, { first: "home", s1: "180/5 (20)", s2: "100/9 (20)", super: "" });
  expect((await x.state()).matches.filter(m => m.stage === "second")).toHaveLength(56);
  expect(queries.reply).toBeLessThanOrEqual(LIMIT);
});
test("the biggest organizer actions", async () => {
  const x = await server({ teams: 16, structure: "GROUPS_KO" });
  for (const c of ["fixtures generate", "conditions reroll-all", "draw reset"]) {
    const [go] = buttons((await x.run(boss, c)).edits[0]!.body);
    await x.click(boss, go!);
    expect(queries.reply).toBeLessThanOrEqual(LIMIT);
  }
});
test("the scheduled job, with scores to confirm and cards waiting", async () => {
  for (let i = 0; i < 4; i++) {
    const x = await server({ teams: 4, structure: "KO" });
    await updateSettings(db, x.tid, { autoConfirm: true, unconfirmedHours: 1 }, x.org);
    const s = await x.state();
    for (const m of s.matches) await x.fill(x.holder(s, m.home), `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)", super: "" });
  }
  await db.prepare("UPDATE submissions SET at = 0").run();
  let most = 0;
  for (let i = 0; i < 40; i++) { queries.used = 0; await scheduled(testEnv, clock); most = Math.max(most, queries.used); }
  console.log("most queries for one scheduled run", most);
  expect(most).toBeLessThanOrEqual(LIMIT);
  expect(await db.prepare("SELECT count(*) AS n FROM submissions WHERE status = 'pending'").first("n")).toBe(0);
  expect(await db.prepare("SELECT count(*) AS n FROM card_jobs").first("n")).toBe(0);
});
