import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { db } from "../helpers.ts";
import { sent, server } from "../discord/bot.ts";
import { ask, browser, closed, cookies, discordSite, env, people, signIn, SITE } from "./panel.ts";

const CODE = "a long private passcode";
beforeEach(async () => { discordSite(); Object.assign(env, { OWNER_PASSCODE: CODE, OWNER_USERNAME: "" }); await db.prepare("DELETE FROM meta WHERE key LIKE 'owner%'").run(); });
afterEach(() => { vi.unstubAllGlobals(); Object.assign(env, { OWNER_PASSCODE: "", OWNER_USERNAME: "" }); });
async function owner() {
  const x = await server(); people[x.guild] = { boss: ["R"] };
  const r = await ask("/owner", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ passcode: CODE }) });
  sent.length = 0;
  return { ...x, web: browser(cookies(r), x.guild) };
}

test("the owner posts an announcement as the bot, and it is kept in the history", async () => {
  const x = await owner();
  expect(await x.web.act("announce", { channel: "news", text: "Season 5 starts **Friday**!\nBe ready @everyone" })).toMatchObject({ status: 200, body: { message: "Posted in #news." } });
  expect(sent).toEqual([expect.objectContaining({ method: "POST", path: "/channels/news/messages", body: expect.objectContaining({ content: "Season 5 starts **Friday**!\nBe ready @everyone", allowed_mentions: { parse: [], users: [] } }) })]);
  expect(await db.prepare("SELECT by_name, label, after FROM history WHERE guild = ? AND what = 'announcement posted'").bind(x.guild).first()).toEqual({ by_name: "Owner", label: "#news", after: "Season 5 starts **Friday**!\nBe ready @everyone" });
});
test("everyone is notified only when asked", async () => {
  const x = await owner();
  await x.web.act("announce", { channel: "cup", text: "Hello", everyone: true });
  expect(sent[0]!.body).toMatchObject({ content: "@everyone\nHello", allowed_mentions: { parse: ["everyone"] } });
});
test("an organizer who isn't the owner can't announce, and isn't offered it", async () => {
  const x = await owner(), web = browser(await signIn(), x.guild);
  sent.length = 0;
  expect((await web.act("announce", { channel: "cup", text: "Hi" })).body.error).toMatch(/owner/);
  expect(sent).toEqual([]);
  expect((await web.get()).body.owner).toBe(false);
  expect((await x.web.get()).body.owner).toBe(true);
});
test("a channel from another server, a voice channel, no text or too much text is refused", async () => {
  const x = await owner();
  for (const [channel, text] of [["elsewhere", "Hi"], ["voice", "Hi"], ["", "Hi"], ["cup", "  "], ["cup", "x".repeat(2001)]]) expect([channel, (await x.web.act("announce", { channel, text })).status]).toEqual([channel, 400]);
  expect((await x.web.act("announce", { channel: "cup", text: "x".repeat(1995), everyone: true })).status).toBe(400);
  expect(sent).toEqual([]);
});
test("if Discord refuses the post, the owner is told why", async () => {
  const x = await owner(); closed.add("news");
  expect((await x.web.act("announce", { channel: "news", text: "Hi" })).body.error).toMatch(/can't post in #news/);
  expect(await db.prepare("SELECT count(*) AS n FROM history WHERE guild = ? AND what = 'announcement posted'").bind(x.guild).first("n")).toBe(0);
});

test("an organizer sees and sets the channels", async () => {
  const x = await owner(), web = browser(await signIn(), x.guild);
  expect((await web.get("/channels")).body).toEqual({ channels: [{ id: "news", name: "news" }, { id: "cup", name: "tournament" }, { id: "scores", name: "scores" }], main: "cup",
    topics: [{ key: "fixtures", name: "Fixtures", about: expect.any(String), channel: "cup" }, { key: "results", name: "Results", about: expect.any(String), channel: "cup" }, { key: "tables", name: "Tables", about: expect.any(String), channel: "cup" }, { key: "hall", name: "Hall of fame", about: expect.any(String), channel: "cup" }, { key: "updates", name: "Bot updates", about: expect.any(String), channel: "cup" }] });
  expect((await web.act("channels", { fixtures: "cup", results: "scores", tables: "scores", hall: "cup" })).status).toBe(200);
  expect((await web.get("/channels")).body.topics.map((t: any) => t.channel)).toEqual(["cup", "scores", "scores", "cup", "cup"]);
  // One hello, though two topics moved there.
  expect(sent.filter(s => s.path === "/channels/scores/messages")).toHaveLength(1);
  expect((await web.act("channels", { results: "elsewhere" })).status).toBe(400);
  closed.add("news");
  expect((await web.act("channels", { hall: "news" })).body.error).toMatch(/can't post in #news/);
  expect((await web.get("/channels")).body.topics[3].channel).toBe("cup");
});
