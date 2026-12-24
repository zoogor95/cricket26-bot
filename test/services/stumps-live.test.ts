import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { followGames, saveScorecards } from "../../src/services/stumps-live.ts";
import { queueCard, runCardJobs } from "../../src/cards/jobs.ts";
import { fixturesView } from "../../src/cards/views.ts";
import { db, rows } from "../helpers.ts";
import { clock, queries, server, testEnv } from "../discord/bot.ts";

const NOW = Date.UTC(2026, 11, 24, 12), HOUR = 3_600_000;
type Ball = [runs: number, type?: string | null, out?: string];
type Live = { status?: string; result?: string | null; innings: [string, number, number, string][]; no: number; over: number; bowler?: string; balls: Ball[]; target?: number | null };
let lives: Record<string, (Live | string | number)[]> = {}, cards: Record<string, unknown> = {}, asked: string[] = [], edits: any[] = [], refuse = 0;
const wire = (l: Live) => ({ matchStatus: l.status ?? "in_progress", matchResult: l.result ?? null, matchFormat: "t20", totalOvers: 40,
  innings: l.innings.map(([battingTeamName, runs, wickets, overs], i) => ({ inningsNo: i + 1, battingTeamName, runs, wickets, overs })),
  current: { inningsNo: l.no, superOver: null, target: l.target ?? null, batters: [{ playerName: "Head", isOnStrike: true, runs: 12, balls: 9 }, { playerName: "Klaasen", isOnStrike: false, runs: 3, balls: 4 }],
    bowler: { profileId: "b1", playerName: l.bowler ?? "Yadav", overs: "2.3", runsConceded: 14, wickets: 1 }, currentOver: { overNo: l.over, balls: l.balls.map(([runs, ballType = null, out], i) => ({ ballNo: i + 1, runs, ballType, wicket: out ? { playerName: out, dismissal: "bowled" } : null })) } } });
beforeEach(async () => {
  lives = {}; cards = {}; asked = []; edits = []; refuse = 0;
  await db.batch(["stumps_games", "stumps_overs", "card_jobs"].map(t => db.prepare(`DELETE FROM ${t}`)));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const live = /matches\/(\w+)\/live/.exec(url)?.[1], card = /matches\/(\w+)\/scorecard/.exec(url)?.[1];
    if (live || card) asked.push(`${live ? "live" : "card"} ${live ?? card}`);
    if (live) { const all = lives[live] ?? [404], l = all.length > 1 ? all.shift()! : all[0]!; return typeof l === "number" ? Response.json({}, { status: l }) : new Response(typeof l === "string" ? l : JSON.stringify({ success: true, data: wire(l) })); }
    if (card) { const c = cards[card]; return typeof c === "number" ? Response.json({}, { status: c }) : new Response(typeof c === "string" ? c : JSON.stringify({ success: true, data: c })); }
    if (init.method === "PATCH") { edits.push({ path: url.replace("https://discord.com/api/v10", ""), ...JSON.parse(init.body as string) }); return refuse ? Response.json({}, { status: refuse }) : Response.json({ id: "1" }); }
    return Response.json({ id: "posted" });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });
const E = { ...testEnv, DB: testEnv.DB, STUMPS_KEY: "k" } as unknown as Env;
const add = (id: string, more: Record<string, unknown> = {}) => { const g = { id, summary: "s1", status: "in_progress", played_at: NOW - HOUR, ...more }, k = Object.keys(g); return db.prepare(`INSERT INTO stumps_games (${k}) VALUES (${k.map(() => "?")})`).bind(...Object.values(g)).run(); };
const follow = () => followGames(E, clock, NOW);
const overs = () => rows("SELECT innings, over, bowler, balls FROM stumps_overs ORDER BY innings, over").then(r => r.map(o => [o.innings, o.over, JSON.parse(o.balls).map((b: any) => b.runs)]));
const game = (id: string) => rows("SELECT * FROM stumps_games WHERE id = ?", id).then(r => r[0]);
const at = (over: number, balls: Ball[], runs: number, more: Partial<Live> = {}): Live => ({ innings: [["Bay_Area", runs, 1, `${over}.0`]], no: 1, over, balls, ...more });

test("balls are kept over by over, looking every few seconds", async () => {
  await add("g"); lives.g = [at(1, [[1], [4]], 5), at(1, [[1], [4], [0], [0], [0], [6]], 11), at(2, [[2]], 13)];
  await follow();
  expect(await overs()).toEqual([[1, 1, [1, 4, 0, 0, 0, 6]], [1, 2, [2]]]);
  expect(asked).toHaveLength(12);
  await add("g2"); await add("g3"); lives.g2 = lives.g3 = lives.g!; asked = []; await follow();
  expect(asked).toHaveLength(12);
});
test("an over isn't put down to the next bowler, whom Stumps names as soon as it ends", async () => {
  await add("g"); const six: Ball[] = [[1], [1], [1], [1], [1], [1]], who = () => rows("SELECT over, bowler FROM stumps_overs ORDER BY over");
  lives.g = [at(1, six.slice(0, 4), 4, { bowler: "Shaheen" }), at(1, six, 6, { bowler: "Archer" }), at(2, [[1]], 7, { bowler: "Archer" }), at(3, six, 13, { bowler: "Archer" })];
  await follow();
  expect(await who()).toEqual([{ over: 1, bowler: "Shaheen" }, { over: 2, bowler: "Archer" }, { over: 3, bowler: null }]);
});
test("a scorer going back and fixing things replaces what was kept, even back into the last innings", async () => {
  await add("g"); lives.g = [at(1, [[1]], 1), at(2, [[2]], 3), at(3, [[6]], 9), at(2, [[4]], 5)];
  await follow();
  expect(await overs()).toEqual([[1, 1, [1]], [1, 2, [4]]]);
  lives.g = [at(1, [[1]], 1, { no: 2 }), at(1, [[1]], 1, { no: 2 }), at(1, [[1]], 1, { no: 2 }), at(2, [[0]], 1)];
  await follow();
  expect(await overs()).toEqual([[1, 1, [1]], [1, 2, [0]]]);
});
test("the post is edited with the score, only when something changed, and is finished with the result", async () => {
  await add("g", { channel: "fix", message: "m1" });
  const two = { no: 2, innings: [["Bay_Area", 51, 10, "13.1"], ["Houston", 32, 2, "5.3"]] as Live["innings"], target: 52 };
  lives.g = [at(6, [[1], [4, "wide"], [0, null, "Hales"]], 0, two)];
  await follow();
  expect(edits).toHaveLength(1);
  expect(edits[0].path).toBe("/channels/fix/messages/m1");
  expect(edits[0].content).toBeUndefined();
  const { title, description } = edits[0].embeds[0];
  expect(title).toMatch(/Live/);
  for (const t of ["Bay\\_Area", "51/10 (13.1)", "32/2 (5.3)", "20 more to win", "Head 12\\* (9)", "Klaasen 3 (4)", "Yadav 1/14 (2.3)", "1 4wd W"]) expect(description).toContain(t);
  await follow(); expect(edits).toHaveLength(1);
  lives.g = [at(9, [[4]], 0, { ...two, status: "completed", result: "HOUSTON won by 5 wickets", target: null })]; asked = [];
  await follow();
  expect([edits.length, asked.length]).toEqual([2, 1]);
  expect(edits[1].embeds[0].title).not.toMatch(/Live/); expect(edits[1].embeds[0].description).toContain("HOUSTON won by 5 wickets");
  await db.prepare("UPDATE stumps_games SET status = 'completed', summary = 's2'").run(); await follow(); asked = []; await follow();
  expect(asked).toEqual([]);
  // The scorer fixes the score after the end.
  lives.g = [at(9, [[6]], 0, { ...two, status: "completed", result: "HOUSTON won by 6 wickets" })]; await db.prepare("UPDATE stumps_games SET summary = 's3'").run(); await follow();
  expect(edits.at(-1).embeds[0].description).toContain("6 wickets");
});
test("a deleted post is given up on, and one Discord couldn't change is tried again", async () => {
  await add("g", { channel: "fix", message: "m1" }); lives.g = [at(1, [[1]], 1)];
  refuse = 503; await follow(); const n = edits.length; refuse = 0; await follow(); expect(edits.length).toBe(n + 1);
  lives.g = [at(1, [[2]], 2)]; refuse = 404; await follow();
  expect((await game("g")).message).toBeNull();
});
test("each innings is marked as having every ball only if they add up", async () => {
  await add("g"); const six: Ball[] = [[1], [1], [1], [1], [1], [1]], end = { status: "completed", result: "x", innings: [["A", 6, 1, "1.0"], ["B", 9, 1, "1.0"]] as Live["innings"], no: 2 };
  lives.g = [at(1, six, 6), at(1, [[1], [1]], 6, { no: 2, innings: end.innings }), at(1, [[1], [1], [1, "wide"]], 0, end)];
  await follow();
  expect(JSON.parse((await game("g")).balls)).toEqual([true, false]);
});
test("trouble with one game changes nothing kept and doesn't stop another", async () => {
  await add("bad"); await add("g"); await db.prepare("INSERT INTO stumps_overs VALUES ('bad', 1, 1, 'Y', '[]')").run();
  for (const l of [500, "<html>", "{}", '{"data":{"innings":null}}', '{"data":{"matchStatus":"in_progress","innings":[],"current":{"inningsNo":"x"}}}']) {
    lives.bad = [l]; lives.g = [at(1, [[1]], 1)]; await db.prepare("DELETE FROM stumps_overs WHERE game = 'g'").run(); await follow();
    expect(await rows("SELECT game FROM stumps_overs ORDER BY game")).toEqual([{ game: "bad" }, { game: "g" }]);
  }
  lives.bad = [429]; asked = []; await follow(); expect(asked.length).toBeLessThanOrEqual(2);
});
test("a game left unfinished for a day stops being followed, and its post says so", async () => {
  await add("old", { played_at: NOW - 25 * HOUR }); await add("g", { played_at: NOW - 25 * HOUR, channel: "fix", message: "m" }); lives.g = [at(1, [[1]], 1)];
  await follow(); await follow();
  expect(asked).toEqual(["live g"]); expect(edits).toHaveLength(1); expect(edits[0].embeds[0].title).not.toMatch(/Live/);
});
test("many live games stay within the free plan", async () => {
  for (let n = 1; n <= 10; n++) { await add(`g${n}`, { channel: "fix", message: `m${n}` }); lives[`g${n}`] = Array.from({ length: 9 }, (_, i) => at(i + 1, [[1]], i)).concat(at(9, [[1]], 1, { status: "completed", result: "x" })); asked = []; edits = []; queries.used = 0; await follow();
    expect(queries.used).toBeLessThanOrEqual(50); expect(asked.length + edits.length).toBeLessThanOrEqual(50); }
});
test("a posted fixture card remembers which game to keep up to date", async () => {
  const x = await server({ teams: 2 }), s = await x.state(); await add("g");
  await queueCard(db, { guild: x.guild, channel: "fix", view: fixturesView(s), style: "night", message: { content: "Game on!" }, live: "g" });
  await runCardJobs(testEnv, clock);
  expect(await game("g")).toMatchObject({ channel: "fix", message: "posted" });
});

test("scorecards are fetched 50 a minute until none are left, then again only when something changes", async () => {
  for (let i = 0; i < 60; i++) { await add(`c${i}`, { status: "completed", played_at: NOW - 48 * HOUR - i }); cards[`c${i}`] = { innings: [{ teamScore: i }] }; }
  queries.used = 0; await saveScorecards(E, NOW); expect([asked.length, queries.used <= 50]).toEqual([50, true]);
  await saveScorecards(E, NOW); expect(asked).toHaveLength(60); await saveScorecards(E, NOW); expect(asked).toHaveLength(60);
  expect(JSON.parse((await game("c7")).card)).toEqual({ innings: [{ teamScore: 7 }] });
  cards.c7 = { innings: [{ teamScore: 99 }] }; await db.prepare("UPDATE stumps_games SET due = 1 WHERE id = 'c7'").run(); await saveScorecards(E, NOW);
  expect(JSON.parse((await game("c7")).card).innings[0].teamScore).toBe(99);
});
test("a finished game's scorecard is fetched once more a day later, for quiet corrections", async () => {
  await add("c", { status: "completed" }); cards.c = { innings: [] };
  for (const h of [0, 1, 23, 24, 25, 60]) await saveScorecards(E, NOW + h * HOUR);
  expect(asked).toHaveLength(2);
});
test("scorecard trouble never replaces a good one, and is tried again", async () => {
  await add("c", { card: '{"innings":[1]}' }); await add("d", { status: "scheduled" }); await add("e"); cards.e = { innings: [] };
  for (const bad of ["<html>", "{}", '{"data":{"innings":5}}', 500, 429]) { cards.c = bad; asked = []; await saveScorecards(E, NOW); expect([(await game("c")).card, asked.includes("card c"), asked.includes("card d")]).toEqual(['{"innings":[1]}', true, false]); }
  expect((await game("e")).card).toBe('{"innings":[]}');
  cards.c = { innings: [2] }; await saveScorecards(E, NOW); expect((await game("c")).card).toBe('{"innings":[2]}');
  await db.prepare("UPDATE stumps_games SET due = 1").run(); cards.c = 404; await saveScorecards(E, NOW); asked = []; await saveScorecards(E, NOW);
  expect([(await game("c")).card, asked]).toEqual(['{"innings":[2]}', []]);
});
