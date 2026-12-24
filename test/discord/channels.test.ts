import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { db } from "../helpers.ts";
import { HANDLERS } from "../../src/discord/handlers.ts";
import { boss, buttons, discord, sent, server, type Said } from "./bot.ts";

beforeEach(() => discord());
afterEach(() => { vi.unstubAllGlobals(); });
const where = (r: Said) => r.cards.map(c => c.path.split("/")[2]);
const all = { fixtures: { channel: "fix" }, results: { channel: "res" }, tables: { channel: "tab" }, hall_of_fame: { channel: "hall" } };

test("each kind of card goes to its own channel, and the rest stay in the main one", async () => {
  const x = await server({ teams: 2, structure: "KO" }), s = await x.state(), m = s.matches[0]!, score = { first: "home", s1: "180/5 (20)", s2: "150/9 (20)" };
  const set = await x.run(boss, "channels", all);
  expect(set.text).toMatch(/Fixtures: <#fix>[\s\S]*Results: <#res>[\s\S]*Tables: <#tab>[\s\S]*Hall of fame: <#hall>/);
  expect(set.posts.map(p => p.path.split("/")[2])).toEqual(["fix", "res", "tab", "hall"]);
  const asked = await x.fill(x.holder(s, m.home), `res:${m.id}:played`, score);
  expect(where(asked)).toEqual(["res"]);
  const done = await x.click(x.holder(s, m.away!), buttons(asked.cards[0]!.body)[0]!);
  expect(where(done)[0]).toBe("res");
  expect(new Set(where(done).slice(1))).toEqual(new Set(["hall"]));
});
test("tables and new conditions go to theirs, and an unset one uses the main channel", async () => {
  const x = await server({ teams: 4 }), m = (await x.state()).matches[0]!;
  await x.run(boss, "channels", { tables: { channel: "tab" } });
  expect(where(await x.fill(boss, `res:${m.id}:played:o`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)" }))).toEqual(["cup", "tab"]);
  await x.run(boss, "channels", { fixtures: { channel: "fix" } });
  expect(where(await x.run(boss, "conditions reroll", { match: String((await x.state()).matches[1]!.id) }))).toEqual(["fix"]);
});
test("choosing the main channel puts a topic back, and running setup again keeps the others", async () => {
  const x = await server();
  await x.run(boss, "channels", all);
  await x.run(boss, "channels", { results: { channel: "cup" } });
  await x.run({ id: "m", permissions: "32" }, "setup", { channel: "new", organizer_role: "R" });
  const said = (await x.run(boss, "channels")).text;
  expect(said).toMatch(/Results: <#new>/);
  expect(said).toMatch(/Fixtures: <#fix>/);
});
test("a channel the bot can't post in isn't saved, and the others are", async () => {
  const x = await server();
  discord(s => (s.path.startsWith("/channels/res/") ? 403 : null));
  const said = (await x.run(boss, "channels", { fixtures: { channel: "fix" }, results: { channel: "res" } })).text;
  expect(said).toMatch(/can't post in <#res>/);
  expect(JSON.parse((await db.prepare("SELECT channels FROM guilds WHERE id = ?").bind(x.guild).first<string>("channels"))!)).toEqual({ fixtures: "fix" });
});
test("only organizers can change the channels", async () => {
  const x = await server();
  expect((await x.run({ id: "fan" }, "channels", all)).text).toMatch(/organizer/);
  expect(sent.filter(s => s.path.startsWith("/channels"))).toEqual([]);
});

test("/team list shows every team, its player and whether their Discord is linked", async () => {
  const x = await server({ teams: 3 }), s = await x.state(), [a, b, c] = s.entries;
  await db.prepare("UPDATE teams SET owner_id = 'u1', owner_name = 'Ann' WHERE id = ?").bind(a!.team).run();
  await db.prepare("UPDATE teams SET owner_id = NULL, owner_name = 'Ben_x' WHERE id = ?").bind(b!.team).run();
  await db.prepare("UPDATE teams SET owner_id = NULL, owner_name = NULL WHERE id = ?").bind(c!.team).run();
  expect(HANDLERS["team list"]!.who).toBe("all");
  const said = await x.run({ id: "fan" }, "team list");
  expect(said.text).toContain(`${a!.name}: <@u1>`);
  expect(said.text).toMatch(new RegExp(`${b!.name}: Ben.*not linked`));
  expect(said.text).toMatch(new RegExp(`${c!.name}: no player`));
  expect(said.edits[0]!.body.allowed_mentions).toEqual({ parse: [], users: [] });
});
