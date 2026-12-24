import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { rows } from "../helpers.ts";
import { season3, test1 } from "../past.ts";
import { COMMANDS } from "../../src/discord/commands.ts";
import { boss, discord, queries, server } from "./bot.ts";

const URL = "https://cdn.discordapp.com/season-3.txt", BAD = "https://cdn.discordapp.com/bad.txt", ONLY = "https://cdn.discordapp.com/test-1.txt";
beforeEach(() => discord(undefined, { [URL]: season3, [BAD]: "hello", [ONLY]: test1 }));
afterEach(() => { vi.unstubAllGlobals(); });
const file = (url = URL) => ({ file: { file: { url, size: 3000 } } });

test("a past tournament is checked first and only saved when asked", async () => {
  const x = await server(), names = async () => (await rows("SELECT name FROM tournaments WHERE guild = ?", x.guild)).map(r => r.name);
  const c = await x.run(boss, "tournament past", file());
  expect(c.text).toMatch(/Beast Bashers.*Nothing is saved yet/s);
  expect(JSON.stringify(c.edits[0]!.body.embeds)).toContain("Seattle Strikers");
  expect(await names()).toEqual(["Cup"]);
  const a = await x.run(boss, "tournament past", { ...file(), save: true });
  expect(a.text).toMatch(/Season 3.* is in/s);
  expect([await names(), a.posts, queries.reply <= 50]).toEqual([["Cup", "The League, Season 3"], [], true]);
  expect((await x.run(boss, "tournament past", file(BAD))).text).toMatch(/Line 1/);
  expect((await x.run({ id: "p1" }, "tournament past", file())).text).toMatch(/Only a tournament organizer/);
});
test("a past tournament's card gives its dates", async () => {
  const x = await server();
  await x.run(boss, "tournament past", { ...file(), save: true });
  const [t] = await rows("SELECT id FROM tournaments WHERE guild = ? AND past IS NOT NULL", x.guild), r = await x.run({ id: "fan" }, "tournament show", { tournament: String(t.id) });
  expect(r.cards).toHaveLength(1);
  expect(JSON.stringify(r.cards[0]!.body)).toContain("5 Dec 2023 to 28 Dec 2023");
});
test("one with only its champion says so, before and after it is added", async () => {
  const x = await server();
  expect((await x.run(boss, "tournament past", file(ONLY))).text).toContain("**Test 1**: no scores recorded, Finished before 31 Dec 2023. Trophy: Test, Season 1");
  expect((await x.run(boss, "tournament past", { ...file(ONLY), save: true })).text).toMatch(/is in, with its trophy\.\nChampions: Bay Area Battalions\. The scores aren't known\./);
  const [t] = await rows("SELECT id FROM tournaments WHERE guild = ? AND past IS NOT NULL", x.guild), tournament = String(t.id);
  expect(JSON.stringify((await x.run({ id: "fan" }, "tournament show", { tournament })).cards[0]!.body)).toContain("No scores recorded");
  for (const command of ["fixtures view", "bracket", "table show"]) expect((await x.run({ id: "fan" }, command, { tournament })).text).toContain("only has its champion");
});
test("anyone can see statistics", async () => {
  const x = await server(), fan = { id: "fan" };
  expect((await x.run(fan, "stats", { type: "highest" })).text).toMatch(/no scores/i);
  await x.run(boss, "tournament past", { ...file(), save: true });
  const [t] = await rows("SELECT id FROM tournaments WHERE guild = ? AND past IS NOT NULL", x.guild);
  for (const o of [{}, { format: "T20" }, { tournament: String(t.id) }] as Record<string, string>[]) { const r = await x.run(fan, "stats", { type: "highest", ...o }); expect(r.cards).toHaveLength(1); expect(JSON.stringify(r.cards[0]!.body)).toContain("354/8"); }
  for (const type of ["lowest", "averages", "chasing"]) expect((await x.run(fan, "stats", { type })).cards).toHaveLength(1);
  expect(COMMANDS.find(c => c.name === "stats")!.options![0]).toMatchObject({ name: "type", required: true });
  expect((await x.run(fan, "stats", { type: "highest", format: "T20", tournament: String(t.id) })).text).toMatch(/one or the other/);
  expect((await x.pick(fan, "stats", "tournament")).map(c => c.name)).toContain("The League, Season 3 (finished)");
});
