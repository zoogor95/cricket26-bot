import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { dueResults } from "../../src/discord/due.ts";
import type { State } from "../../src/services/store.ts";
import { load, seedName } from "../../src/services/store.ts";
import { updateSettings } from "../../src/services/setup.ts";
import { db, ready, rows } from "../helpers.ts";
import { openMatches } from "../play.ts";
import { boss, buttons, discord, sent, server, testEnv } from "./bot.ts";

beforeEach(() => discord());
afterEach(() => { vi.unstubAllGlobals(); });
const HOUR = 3_600_000;
type Server = Awaited<ReturnType<typeof server>>;
/** The home side's participant enters a win by 30 runs. */
async function entered(x: Server, s: State, n = 0) {
  const m = s.matches[n]!, r = await x.fill(x.holder(s, m.home), `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150 all out 18.3", super: "" });
  return { m, r, ids: buttons(r.cards[0]!.body), home: x.holder(s, m.home), away: x.holder(s, m.away!) };
}

describe("entering a score", () => {
  test("opens one form that knows the match", async () => {
    const x = await server(), s = await x.state(), m = s.matches[0]!, r = await x.run(x.holder(s, m.home), "result submit", { match: String(m.id) });
    expect(r.response.type).toBe(9);
    const { title, components, custom_id } = r.response.data;
    expect(custom_id).toBe(`res:${m.id}:played`);
    expect(title.length).toBeLessThanOrEqual(45);
    expect(components.length).toBeLessThanOrEqual(5);
    expect(components.every((c: any) => c.type === 18 && c.label.length <= 45)).toBe(true);
    expect(components[0].component.options.map((o: any) => o.label)).toEqual([seedName(s, m.home), seedName(s, m.away!)]);
    expect(components.map((c: any) => c.component.custom_id)).toEqual(["first", "s1", "s2", "file"]);
  });
  test("a knockout asks for a Super Over winner, a Test for its result", async () => {
    const ko = await server({ teams: 2, structure: "KO" }), t = await server({ teams: 2, format: "TEST" });
    const fields = async (x: Server) => (await x.run(boss, "result submit", { match: String((await x.state()).matches[0]!.id) })).response.data.components.map((c: any) => c.component.custom_id);
    expect(await fields(ko)).toEqual(["first", "s1", "s2", "super", "file"]);
    expect(await fields(t)).toEqual(["first", "s1", "s2", "outcome", "file"]);
  });
  test("strangers don't get the form", async () => {
    const x = await server(), m = (await x.state()).matches[0]!;
    expect((await x.run({ id: "fan" }, "result submit", { match: String(m.id) })).text).toMatch(/organizer or the two/);
  });
  test("the opponent is asked, confirms, and the table follows", async () => {
    const x = await server(), s = await x.state(), { r, ids, away, m } = await entered(x, s);
    expect(r.cards).toHaveLength(1);
    expect(r.cards[0]!.body.content).toContain(`<@${away.id}>`);
    expect(r.cards[0]!.body.allowed_mentions.users).toEqual([away.id]);
    expect((await x.state()).matches[0]!.result).toBeNull();
    const ok = await x.click(away, ids[0]!);
    expect(ok.response.type).toBe(6);
    expect(ok.edits[0]!.body.components).toEqual([]);
    expect(ok.cards).toHaveLength(2);
    expect((await x.state()).matches.find(q => q.id === m.id)!.result!.outcome).toBe("home");
  });
  test("the person who entered it can't confirm it, and the buttons stay", async () => {
    const x = await server(), { ids, home } = await entered(x, await x.state()), r = await x.click(home, ids[0]!);
    expect(r.followups[0]!.body).toMatchObject({ flags: 64, content: expect.stringMatching(/opponent/) });
    expect(r.edits).toEqual([]);
  });
  test("a second press says it's done and clears the buttons", async () => {
    const x = await server(), { ids, away } = await entered(x, await x.state());
    await x.click(away, ids[0]!);
    const again = await x.click(away, ids[0]!);
    expect(again.followups[0]!.body.content).toMatch(/already/);
    expect(again.edits[0]!.body.components).toEqual([]);
  });
  test("a dispute calls the organizers, who can accept or throw it out", async () => {
    const x = await server(), { ids, away } = await entered(x, await x.state()), r = await x.click(away, ids[1]!);
    expect(r.posts[0]!.body).toMatchObject({ content: expect.stringContaining("<@&R>"), allowed_mentions: { parse: [], roles: ["R"] } });
    const [accept, reject] = buttons(r.posts[0]!.body);
    expect((await x.click(away, reject!)).text).toMatch(/organizer/);
    await x.click(boss, reject!);
    expect((await x.state()).submissions).toEqual([]);
    expect((await x.click(boss, accept!)).text).toMatch(/already/);
  });
  test("an organizer's score counts at once", async () => {
    const x = await server(), m = (await x.state()).matches[0]!, r = await x.fill(boss, `res:${m.id}:played`, { first: "away", s1: "180-5 20", s2: "181/2 (19.1)" });
    expect(r.cards).toHaveLength(2);
    expect((await x.state()).matches[0]!.result!.outcome).toBe("home");
  });
  test("a mistake is explained, with what was typed", async () => {
    const x = await server(), m = (await x.state()).matches[0]!, r = await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: "180/5 (20.7)", s2: "150/9 (20)" });
    expect(r.text).toContain("180/5 (20.7)");
    expect(r.text).toContain("150/9 (20)");
    expect((await x.state()).matches[0]!.result).toBeNull();
  });
  test("a Test takes both innings in one box", async () => {
    const x = await server({ teams: 2, format: "TEST" }), m = (await x.state()).matches[0]!;
    await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: "412, 240/6d", s2: "301, 288", outcome: "home" });
    expect((await x.state()).matches[0]!.result).toMatchObject({ outcome: "home", score: { home: [{ runs: 412, wickets: 10 }, { runs: 240, declared: true }] } });
  });
  test("a screenshot is posted with it", async () => {
    const url = "https://cdn.discordapp.com/ephemeral-attachments/1/s.png", x = await server(), m = (await x.state()).matches[0]!;
    discord(() => null, { [url]: new Uint8Array([137, 80, 78, 71]) });
    const r = await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)" }, { url, size: 4 });
    expect(r.posts.filter(p => p.body.content?.includes("Screenshot"))).toHaveLength(1);
  });
  test("walkover, no result, shortened, void and history", async () => {
    const x = await server(), [a, b, c] = (await x.state()).matches.map(m => String(m.id));
    await x.run(boss, "result walkover", { match: a!, winner: "away" });
    await x.run(boss, "result noresult", { match: b! });
    expect((await x.run(boss, "result shortened", { match: c! })).response.type).toBe(9);
    await x.fill(boss, `res:${c}:shortened`, { first: "home", s1: "80/2 (9)", s2: "40/1 (5)", winner: "home" });
    expect((await x.state()).matches.slice(0, 3).map(m => m.result!.outcome)).toEqual(["away", "none", "home"]);
    await x.run(boss, "result void", { match: a! });
    expect((await x.state()).matches[0]!.result).toBeNull();
    expect((await x.run({ id: "fan" }, "result history", { match: a! })).text).toMatch(/result voided[\s\S]*score recorded/);
  });
});

test("a finished tournament posts the final in Broadcast, the winner and the ranking", async () => {
  const x = await server({ teams: 2, structure: "KO" }), m = (await x.state()).matches[0]!;
  const r = await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)", super: "" });
  expect(r.cards.map(c => c.body.attachments[0].description.split("\n")[0])).toEqual(["Final", "Champions", "Overall ranking"]);
});
test("once two formats have been played, both rankings are posted", async () => {
  const x = await server({ teams: 2, structure: "KO" }), y = await ready({ teams: 2, structure: "KO", format: "T10", guild: x.guild, name: "Ten" });
  for (const [tid, overs] of [[x.tid, 20], [y.tid, 10]] as const) {
    const m = (await load(db, x.guild, tid)).matches[0]!;
    const r = await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: `120/5 (${overs})`, s2: `90/9 (${overs})`, super: "" });
    if (overs === 10) expect(r.cards.slice(-2).map(c => c.body.attachments[0].description.split("\n")[0])).toEqual(["T10 ranking", "Overall ranking"]);
  }
  expect((await x.run({ id: "fan" }, "ranking", { format: "T20" })).cards).toHaveLength(1);
  expect((await x.run({ id: "fan" }, "ranking", { format: "TEST" })).text).toMatch(/first Test/);
});
test("a new round is posted with everyone in it called", async () => {
  const x = await server({ teams: 4, structure: "KO" });
  let last;
  for (const m of openMatches(await x.state())) last = await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)", super: "" });
  const round = last!.cards.find(c => c.body.content)!;
  expect(round.body.allowed_mentions.users).toHaveLength(2);
});

describe("when the bot can't post", () => {
  test.each([403, 404])("a %i leaves the result saved and is explained", async status => {
    const x = await server(), m = (await x.state()).matches[0]!;
    discord(s => (s.path.startsWith("/channels/cup") ? status : null));
    const r = await x.fill(boss, `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)" });
    expect((await x.state()).matches[0]!.result).not.toBeNull();
    expect(r.text).toMatch(/can't post in <#cup>/);
  });
  test("an organizer hears about it even if someone else set it off", async () => {
    const x = await server(), s = await x.state(), m = s.matches[0]!;
    discord(q => (q.path.startsWith("/channels/cup") ? 403 : null));
    await x.fill(x.holder(s, m.home), `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)" });
    expect((await x.run(boss, "matches mine")).text).toMatch(/can't post in <#cup>/);
    expect((await x.run(boss, "matches mine")).text).not.toMatch(/can't post/);
  });
});

describe("scores nobody confirms", () => {
  beforeEach(async () => { await db.prepare("UPDATE submissions SET status = 'rejected'").run(); });
  const at = async (match: number) => (await rows("SELECT at FROM submissions WHERE match_id = ?", match))[0].at as number;
  test("the organizers are told once, after 24 hours", async () => {
    const x = await server(), { m } = await entered(x, await x.state()), t = await at(m.id);
    sent.length = 0;
    await dueResults(testEnv, t + 23 * HOUR);
    expect(sent).toEqual([]);
    await dueResults(testEnv, t + 24 * HOUR); await dueResults(testEnv, t + 25 * HOUR);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.content).toContain("<@&R>");
    expect((await x.state()).matches[0]!.result).toBeNull();
  });
  test("or it is confirmed automatically, if that is on", async () => {
    const x = await server();
    await updateSettings(db, x.tid, { autoConfirm: true, unconfirmedHours: 2 }, x.org);
    const { m } = await entered(x, await x.state()), t = await at(m.id);
    await dueResults(testEnv, t + 2 * HOUR); await dueResults(testEnv, t + 3 * HOUR);
    expect((await x.state()).matches[0]!.result!.outcome).toBe("home");
    expect(await rows("SELECT 1 FROM history WHERE match_id = ? AND what = 'score confirmed'", m.id)).toHaveLength(1);
  });
  test("a disputed score is never confirmed automatically", async () => {
    const x = await server();
    await updateSettings(db, x.tid, { autoConfirm: true, unconfirmedHours: 1 }, x.org);
    const { m, ids, away } = await entered(x, await x.state());
    await x.click(away, ids[1]!);
    await dueResults(testEnv, (await at(m.id)) + 99 * HOUR);
    expect((await x.state()).matches[0]!.result).toBeNull();
  });
});
