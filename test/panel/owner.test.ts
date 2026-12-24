import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { db } from "../helpers.ts";
import { server } from "../discord/bot.ts";
import { ask, browser, cookies, discordSite, env, people, signIn, SITE } from "./panel.ts";

const CODE = "a long private passcode";
beforeEach(async () => { discordSite(); Object.assign(env, { OWNER_PASSCODE: CODE, OWNER_USERNAME: "" }); await db.prepare("DELETE FROM meta WHERE key LIKE 'owner%'").run(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); Object.assign(env, { OWNER_PASSCODE: "", OWNER_USERNAME: "" }); });
const enter = (passcode: unknown, origin = SITE) => ask("/owner", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ passcode }) });

test("the passcode opens every server, with no Discord role", async () => {
  const x = await server(); people[x.guild] = {};
  const r = await enter(CODE), web = browser(cookies(r), x.guild);
  expect([r.status, r.headers.getSetCookie()[0]]).toEqual([200, expect.stringMatching(/^__Host-session=.+HttpOnly.*Secure.*SameSite=Lax/)]);
  expect((await web.get()).status).toBe(200);
  expect((await web.act("lock", { tournament: x.tid, on: true })).status).toBe(200);
  expect((await x.state()).settings.conditionsLocked).toBe(true);
});
test("a wrong passcode, another site, or no passcode set gets nothing", async () => {
  for (const r of [await enter("wrong"), await enter(""), await enter(null), await enter(CODE, "https://evil.test")]) { expect(r.status).toBe(403); expect(r.headers.getSetCookie()).toEqual([]); }
  for (const weak of ["", "short"]) { Object.assign(env, { OWNER_PASSCODE: weak }); expect((await enter(weak)).status).toBe(403); }
});
test("guessing is stopped after 10 tries, for 15 minutes", async () => {
  for (let i = 0; i < 10; i++) expect((await enter(`guess ${i}`)).status).toBe(403);
  expect((await enter(CODE)).status).toBe(429);
  vi.useFakeTimers({ now: Date.now() + 16 * 60_000, toFake: ["Date"] });
  expect((await enter(CODE)).status).toBe(200);
});
test("changing the passcode signs out everyone who used the old one", async () => {
  const x = await server(); people[x.guild] = {};
  const web = browser(cookies(await enter(CODE)), x.guild);
  Object.assign(env, { OWNER_PASSCODE: "another private passcode" });
  expect((await web.get()).status).toBe(401);
});
test("the owner's Discord account needs no role, and stays the owner if the username is later used by someone else", async () => {
  const x = await server(); people[x.guild] = { boss: [] };
  expect((await browser(await signIn(), x.guild).get()).status).toBe(403);
  Object.assign(env, { OWNER_USERNAME: "@Boss" });
  expect((await browser(await signIn(), x.guild).get()).status).toBe(200);
  await db.prepare("UPDATE meta SET value = 'first-account' WHERE key = 'owner'").run();
  expect((await browser(await signIn(), x.guild).get()).status).toBe(403);
});
test("only the owner sorts tournaments in Stumps, and sees them on the statistics page", async () => {
  const x = await server(); people[x.guild] = { boss: ["R"] };
  await db.prepare("DELETE FROM stumps_games").run(); await db.prepare("INSERT INTO stumps_games (id, tournament, status) VALUES ('g', 'T20 S11', 'completed')").run();
  Object.assign(env, { STUMPS_GUILD: x.guild });
  const web = browser(await signIn(), x.guild), own = browser(cookies(await enter(CODE)), x.guild), link = { name: "T20 S11", ranked: true, tournament: x.tid };
  expect((await web.act("stumps.link", link)).status).toBe(400);
  expect((await web.get("/stats?games=overall")).body.stumps).toBeUndefined();
  expect((await own.act("stumps.link", link)).status).toBe(200);
  expect((await own.get("/stats")).body.stumps).toEqual([{ name: "T20 S11", games: 1, tournament: x.tid, fixed: false }]);
  expect((await own.act("stumps.link", { ...link, ranked: false, tournament: 0 })).status).toBe(200);
  expect((await own.get("/stats?games=overall")).body).toMatchObject({ head: { title: "Overall statistics" }, stumps: [{ tournament: null }] });
});
