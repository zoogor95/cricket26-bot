import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { db, newGuild } from "../helpers.ts";
import { guildOf } from "../../src/discord/announce.ts";
import { RELEASES, postRelease, type Release } from "../../src/discord/releases.ts";
import { boss, discord, sent, server, testEnv } from "./bot.ts";

// Other tests' servers are out of the way, so only this one is due.
beforeEach(async () => { discord(); await db.batch([db.prepare("UPDATE guilds SET channel = NULL"), db.prepare("DELETE FROM meta WHERE key LIKE 'release%'")]); });
afterEach(() => { vi.unstubAllGlobals(); });
const one: Release = { id: "one", title: "First", lines: ["A thing"] }, two: Release = { id: "two", title: "Second", lines: ["B thing", "C thing"] }, three: Release = { id: "three", title: "Third", lines: ["D thing"] };
const posts = () => sent.filter(s => s.path.startsWith("/channels")).map(s => [s.path.split("/")[2], s.body.content]);

test("the newest release is posted once, in the main channel, notifying nobody", async () => {
  await server();
  for (let i = 0; i < 3; i++) await postRelease(testEnv, [two, one]);
  expect(posts()).toEqual([["cup", "**Night Watchman update: Second**\n- B thing\n- C thing"]]);
  expect(sent[0]!.body).toMatchObject({ allowed_mentions: { parse: [], users: [] } });
});
test("releases that went live together are one post, oldest first", async () => {
  await server();
  await postRelease(testEnv, [one]); sent.length = 0;
  await postRelease(testEnv, [three, two, one]); await postRelease(testEnv, [three, two, one]);
  expect(posts()).toEqual([["cup", "**Night Watchman update: Second**\n- B thing\n- C thing\n\n**Night Watchman update: Third**\n- D thing"]]);
});
test("it can have a channel of its own", async () => {
  const x = await server();
  expect((await x.run(boss, "channels", { updates: { channel: "general" } })).text).toMatch(/Bot updates: <#general>/);
  sent.length = 0;
  await postRelease(testEnv, [one]);
  expect(posts().map(p => p[0])).toEqual(["general"]);
});
test("if Discord is down it is tried again, and only once if refused for good", async () => {
  const x = await server();
  discord(() => 500); await postRelease(testEnv, [one]);
  discord(); await postRelease(testEnv, [one]); expect(posts()).toHaveLength(1);
  discord(() => 403); await postRelease(testEnv, [two, one]); await postRelease(testEnv, [two, one]);
  expect(posts()).toHaveLength(1);
  expect((await guildOf(db, x.guild)).post_problem).toBe("cup");
});
test("two runs at once post it once, and a server without /setup is left alone", async () => {
  await server(); await db.prepare("INSERT INTO guilds (id) VALUES (?)").bind(newGuild()).run();
  await Promise.all([postRelease(testEnv, [one]), postRelease(testEnv, [one])]);
  expect(posts()).toHaveLength(1);
  await postRelease(testEnv, []);
});
test("the real notes have their own ids and fit in one message", () => {
  expect(new Set(RELEASES.map(r => r.id)).size).toBe(RELEASES.length);
  for (const r of RELEASES) { expect(r.id).toMatch(/^[a-z0-9-]{1,16}$/); expect(r.lines.join("\n").length).toBeLessThan(900); }
});
