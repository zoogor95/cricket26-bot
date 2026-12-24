import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import worker from "../../src/index.ts";
import wrangler from "../../wrangler.jsonc?raw";
import type { State } from "../../src/services/store.ts";
import { entryOf } from "../../src/services/store.ts";
import { collectScores } from "../../src/services/stumps.ts";
import { db, rows } from "../helpers.ts";
import { boss, clock, queries, sent, server, testEnv } from "../discord/bot.ts";
import { runCardJobs } from "../../src/cards/jobs.ts";

const config = JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, "")) as { triggers: { crons: string[] } };
const NOW = Date.UTC(2026, 11, 24, 12);
type Game = { id: string; a: string; b: string; one: [number, number, number]; two: [number, number, number]; result?: string | null; status?: string; tournament?: string; at?: string; innings?: object[]; lost?: boolean };
let games: Game[] = [], asked: string[] = [], broken = 0, garbled: unknown, discordDown = 0, signals: unknown[] = [];
const inn = (name: string, [teamScore, wickets, totalBalls]: number[]) => ({ battingTeamName: name, teamScore, wickets, totalBalls });
beforeEach(async () => {
  games = []; asked = []; broken = 0; garbled = undefined; discordDown = 0; signals = []; sent.length = 0;
  await db.prepare("DELETE FROM meta WHERE key LIKE 'stumps%' OR key LIKE 'started%'").run(); await db.prepare("DELETE FROM stumps_games").run();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    if (!url.startsWith("https://api.stumpsapp.com/") && discordDown) return Response.json({}, { status: discordDown });
    if (!url.startsWith("https://api.stumpsapp.com/")) { const f = init.body instanceof FormData ? init.body : null; sent.push({ method: init.method ?? "GET", path: url.replace("https://discord.com/api/v10", ""), body: JSON.parse((f ? f.get("payload_json") : init.body) as string), file: null }); return Response.json({ id: "1" }); }
    asked.push(url.replace("https://api.stumpsapp.com/v2", ""));
    signals.push(init.signal);
    if (broken < 0) throw new TypeError("network");
    if (garbled !== undefined) return new Response(garbled as string);
    if (broken) return Response.json({ success: false }, { status: broken });
    expect(new Headers(init.headers).get("apiKey")).toBe("stumps-key");
    const id = /matches\/(\w+)\/scorecard/.exec(url)?.[1], g = games.find(x => x.id === id);
    if (g?.lost) return Response.json({ success: false }, { status: 404 });
    if (g) return Response.json({ success: true, data: { innings: g.innings ?? [inn(g.a, g.one), inn(g.b, g.two)] } });
    return Response.json({ success: true, data: games.map(x => ({ matchId: x.id, tournamentName: x.tournament ?? "CUP", matchStatus: x.status ?? "completed", matchDateTime: x.at ?? new Date(NOW - 60 * 60_000).toISOString(), matchResult: x.result === undefined ? `${(x.one[0] > x.two[0] ? x.a : x.b).toUpperCase()} won by some runs` : x.result, teams: [x.a, x.b].map(teamName => ({ teamName, teamScore: `${(teamName === x.a ? x.one : x.two).join("-")}` })) })) });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });
const run = async (guild: string, at = NOW) => { const n = await collectScores({ ...testEnv, DB: testEnv.DB, STUMPS_KEY: "stumps-key", STUMPS_CLUB: "club1", STUMPS_GUILD: guild } as unknown as Env, () => 0.5, at); while (await db.prepare("SELECT 1 FROM card_jobs").first()) await runCardJobs(testEnv, clock); return n; };
const names = (s: State, i: number): [string, string] => [entryOf(s, s.matches[i]!.home)!.name, entryOf(s, s.matches[i]!.away!)!.name];
const calls = () => sent.filter(s => s.path === "/channels/cup/messages" && /Stumps/.test(s.body.content ?? "")).map(s => s.body.content as string);
const results = async (x: { state: () => Promise<State> }) => (await x.state()).matches.flatMap((m, i) => (m.result ? [[i, m.result.outcome]] : []));

test("a finished game's score is recorded once, whichever side is named first, and announced", async () => {
  const x = await server({ teams: 4 }), [h, a] = names(await x.state(), 0);
  games = [{ id: "g1", a: a.toUpperCase(), b: h, one: [51, 10, 79], two: [55, 5, 54] }];
  await run(x.guild); await run(x.guild);
  const m = (await x.state()).matches[0]!;
  expect(m.result).toEqual({ outcome: "home", score: { battedFirst: "away", home: [{ runs: 55, wickets: 5, balls: 54 }], away: [{ runs: 51, wickets: 10, balls: 79 }] } });
  expect(sent.filter(s => s.path === "/channels/cup/messages")).toHaveLength(2);
  expect(await rows("SELECT by_name, what FROM history WHERE match_id = ? AND what = 'score recorded'", m.id)).toEqual([{ by_name: "Stumps", what: "score recorded" }]);
  // The second look needs only the list.
  expect(asked).toEqual(["/clubs/club1/matches", "/matches/g1/scorecard", "/clubs/club1/matches"]);
  expect(calls()).toEqual([]);
});
test("scheduled games, long-abandoned ones and other tournaments are ignored", async () => {
  const x = await server({ teams: 4 }), [h, a] = names(await x.state(), 0), g = { a: h, b: a, one: [100, 10, 100] as [number, number, number], two: [90, 10, 100] as [number, number, number] };
  games = [{ ...g, id: "stale", status: "in_progress", at: new Date(NOW - 25 * 3_600_000).toISOString() }, { ...g, id: "soon", status: "scheduled" }, { ...g, id: "other", tournament: "Friendlies" }];
  await run(x.guild);
  expect([await results(x), asked, sent]).toEqual([[], ["/clubs/club1/matches"], []]);
});
test("Stumps isn't asked without a key; with nothing left to play its games are only listed", async () => {
  const x = await server({ teams: 2 });
  await collectScores({ ...testEnv, DB: testEnv.DB, STUMPS_CLUB: "club1", STUMPS_GUILD: x.guild } as unknown as Env, () => 0.5, NOW);
  await x.run(boss, "tournament cancel"); await db.prepare("UPDATE tournaments SET status = 'cancelled' WHERE id = ?").bind(x.tid).run();
  expect(asked).toEqual([]);
  await run(x.guild);
  expect(asked).toEqual(["/clubs/club1/matches"]);
});
test("a score someone already entered is left alone: quietly if it's the same, asking if it isn't", async () => {
  const x = await server({ teams: 4 }), s = await x.state(), [h, a] = names(s, 0), [h2, a2] = names(s, 1);
  await x.fill(boss, `res:${s.matches[0]!.id}:played:o`, { first: "home", s1: "120/10 (18)", s2: "100/10 (17)" });
  await x.fill(boss, `res:${s.matches[1]!.id}:played:o`, { first: "home", s1: "120/10 (18)", s2: "100/10 (17)" });
  sent.length = 0;
  games = [{ id: "same", a: h, b: a, one: [120, 10, 108], two: [100, 10, 102] }, { id: "diff", a: h2, b: a2, one: [121, 10, 108], two: [100, 10, 102] }];
  await run(x.guild); await run(x.guild); await run(x.guild);
  expect(calls()).toHaveLength(1);
  expect(calls()[0]).toMatch(/<@&R>.*already.*score/s);
  expect((await x.state()).matches[1]!.result!.score!.home[0]!.runs).toBe(120);
});
test("in a double round robin each game fills the next open fixture, but never beside a score typed by hand", async () => {
  const x = await server({ teams: 2, settings: { double: true } }), s = await x.state(), [h, a] = names(s, 0);
  expect(s.matches).toHaveLength(2);
  games = [{ id: "second", a: h, b: a, one: [90, 10, 100], two: [91, 2, 80], at: new Date(NOW).toISOString() }, { id: "first", a: h, b: a, one: [120, 10, 108], two: [100, 10, 102] }];
  await run(x.guild); await run(x.guild);
  const side = (n: string, m: State["matches"][number], t: State) => (entryOf(t, m.home)!.name === n ? m.result!.score!.home : m.result!.score!.away)[0]!.runs, t = await x.state();
  expect(t.matches.map(m => side(h, m, t))).toEqual([120, 90]);
  const y = await server({ teams: 2, settings: { double: true } }), u = await y.state(), [p, q] = names(u, 0);
  await y.fill(boss, `res:${u.matches[0]!.id}:played:o`, { first: "home", s1: "121/10 (18)", s2: "100/10 (17)" });
  games = [{ id: "typo", a: p, b: q, one: [120, 10, 108], two: [100, 10, 102] }]; sent.length = 0;
  await run(y.guild);
  expect([await results(y).then(r => r.length), calls().length]).toEqual([1, 1]);
});
test("a score waiting for the opponent is confirmed if Stumps agrees, and left if not", async () => {
  const x = await server({ teams: 4 }), s = await x.state(), m = s.matches[0]!, [h, a] = names(s, 0), n = s.matches[1]!, [h2, a2] = names(s, 1);
  await x.fill(x.holder(s, m.home), `res:${m.id}:played`, { first: "home", s1: "120/10 (18)", s2: "100/10 (17)" });
  await x.fill(x.holder(s, n.home), `res:${n.id}:played`, { first: "home", s1: "120/10 (18)", s2: "100/10 (17)" });
  games = [{ id: "ok", a: h, b: a, one: [120, 10, 108], two: [100, 10, 102] }, { id: "no", a: h2, b: a2, one: [130, 10, 108], two: [100, 10, 102] }]; sent.length = 0;
  await run(x.guild); await run(x.guild);
  expect(await results(x)).toEqual([[0, "home"]]);
  expect((await x.state()).submissions).toHaveLength(1);
  expect(calls()).toHaveLength(1);
});
test("a team Stumps spells differently is found by its first word, if only one team has it", async () => {
  const x = await server({ teams: 4 }), s = await x.state(), id = (i: number) => entryOf(s, i)!.team, m = s.matches[0]!;
  await db.batch([db.prepare("UPDATE teams SET name = 'Karachi Karazies', key = 'karachi karazies' WHERE id = ?").bind(id(m.home)), db.prepare("UPDATE teams SET name = 'Punjab Stars', key = 'punjab stars' WHERE id = ?").bind(id(m.away!))]);
  games = [{ id: "k", a: "Karachi Krazy Kualas", b: "PUNJAB STARS", one: [120, 10, 108], two: [100, 10, 102] }];
  await run(x.guild);
  expect(await results(x)).toEqual([[0, "home"]]);
  games = [{ id: "z", a: "Team Nobody", b: "Punjab Stars", one: [120, 10, 108], two: [100, 10, 102] }];
  await run(x.guild);
  expect(calls()).toHaveLength(1);
});
test("anything unclear goes to the organizers once, and changes nothing", async () => {
  const x = await server({ teams: 4 }), [h, a] = names(await x.state(), 0), g = { a: h, b: a };
  const odd: Game[] = [
    { ...g, id: "cut", one: [89, 9, 66], two: [93, 5, 67] }, { ...g, id: "gone", one: [89, 10, 66], two: [3, 0, 7], result: "Match Abandoned" },
    { ...g, id: "liar", one: [120, 10, 108], two: [100, 10, 102], result: `${a} won by DLS` }, { ...g, id: "none", one: [0, 0, 0], two: [0, 0, 0], innings: [], result: null },
    { ...g, id: "super", one: [100, 10, 108], two: [100, 10, 102], result: `${a} won the Super Over`, innings: [inn(h, [100, 10, 108]), inn(a, [100, 10, 102]), inn(a, [9, 0, 6]), inn(h, [5, 1, 6])] }];
  for (const o of odd) { games = [o]; sent.length = 0; await run(x.guild); await run(x.guild); expect([o.id, calls().length, await results(x)]).toEqual([o.id, 1, []]); }
});
test("a game without a scorecard doesn't hold up the others", async () => {
  const x = await server({ teams: 4 }), s = await x.state(), [h, a] = names(s, 0), [h2, a2] = names(s, 1), n = { one: [120, 10, 108] as [number, number, number], two: [100, 10, 102] as [number, number, number] };
  games = [{ id: "lost", a: h, b: a, ...n, lost: true, at: new Date(NOW - 7_200_000).toISOString() }, { id: "fine", a: h2, b: a2, ...n }];
  await run(x.guild); await run(x.guild);
  expect([await results(x), calls().length]).toEqual([[[1, "home"]], 1]);
});
test("a Test is left to the organizers", async () => {
  const x = await server({ teams: 2, format: "TEST" }), [h, a] = names(await x.state(), 0);
  games = [{ id: "t", a: h, b: a, one: [120, 10, 108], two: [100, 10, 102] }];
  await run(x.guild);
  expect([await results(x), calls().length]).toEqual([[], 1]);
});
test("if Stumps is down nothing is lost", async () => {
  const x = await server({ teams: 4 }), [h, a] = names(await x.state(), 0);
  games = [{ id: "g", a: h, b: a, one: [120, 10, 108], two: [100, 10, 102] }];
  for (const status of [500, 429, 401]) { broken = status; await expect(run(x.guild)).rejects.toThrow(/Stumps/); }
  broken = 0; await run(x.guild);
  expect(await results(x)).toEqual([[0, "home"]]);
});
test("a run with many finished games stays under the free plan's 50 queries, and the rest follow", async () => {
  const x = await server({ teams: 8 }), s = await x.state();
  games = s.matches.slice(0, 6).map((_, i) => { const [a, b] = names(s, i); return { id: `m${i}`, a, b, one: [120, 10, 108], two: [100, 10, 102] }; });
  let most = 0;
  const [a, b] = names(s, 6); games.push({ id: "live", a, b, one: [1, 0, 1], two: [0, 0, 0], status: "in_progress" });
  for (let i = 0; i < 6; i++) { await db.prepare("DELETE FROM meta WHERE key LIKE 'started%'").run(); queries.used = 0; await collectScores({ ...testEnv, DB: testEnv.DB, STUMPS_KEY: "stumps-key", STUMPS_CLUB: "club1", STUMPS_GUILD: x.guild } as unknown as Env, () => 0.5, NOW); most = Math.max(most, queries.used); }
  console.log("most queries", most);
  expect(most).toBeLessThanOrEqual(50);
  expect((await results(x)).length).toBe(6);
});

test("a game that has just started posts its fixture once, naming both players, then its result", async () => {
  const x = await server({ teams: 4 }), s = await x.state(), m = s.matches[1]!, [h, a] = names(s, 1), g: Game = { id: "now", a, b: h, one: [120, 10, 108], two: [100, 10, 102], result: null, status: "in_progress" };
  await x.run(boss, "channels", { fixtures: { channel: "fix" } }); sent.length = 0;
  games = [g, { ...g, id: "restarted" }];
  await run(x.guild); await run(x.guild);
  expect(sent.map(c => c.path)).toEqual(["/channels/fix/messages"]);
  const ids = [m.home, m.away!].map(n => entryOf(s, n)!.playerId!);
  expect(sent[0]!.body.content).toBe(`Game on! <@${ids[0]}> v <@${ids[1]}>`);
  expect(sent[0]!.body.allowed_mentions.users).toEqual(ids);
  expect(sent[0]!.body.attachments[0].description).toMatch(new RegExp(`${h}.*${a}`, "s"));
  expect(asked.filter(p => p.includes("scorecard"))).toEqual([]);
  games = [{ ...g, status: "completed", result: `${a.toUpperCase()} won by 20 runs` }];
  await run(x.guild);
  expect(await results(x)).toEqual([[1, "away"]]);
});
test("a started game that fits no open fixture is passed over quietly", async () => {
  const x = await server({ teams: 4 }), [h] = names(await x.state(), 0);
  games = [{ id: "odd", a: h, b: "Nobody", one: [1, 0, 1], two: [0, 0, 0], result: null, status: "in_progress" }];
  await run(x.guild);
  expect(sent).toEqual([]);
});
test("Stumps is checked every minute, in a run of its own", async () => {
  const x = await server({ teams: 4 }), settings = { ...testEnv, DB: testEnv.DB, STUMPS_KEY: "stumps-key", STUMPS_CLUB: "club1", STUMPS_GUILD: x.guild } as unknown as Env;
  const { crons } = config.triggers, own = crons.filter(c => c !== "* * * * *");
  expect(own).toEqual(["0-59 * * * *", "0-58,59 * * * *", "0-57,58,59 * * * *"]);
  await worker.scheduled({ cron: own[0]!, scheduledTime: NOW, noRetry() {} } as ScheduledController, settings);
  expect(asked).toEqual(["/clubs/club1/matches"]);
});

describe("when Stumps or Discord has trouble", () => {
  const game = (s: State, i = 0): Game => { const [a, b] = names(s, i); return { id: `g${i}`, a, b, one: [120, 10, 108], two: [100, 10, 102] }; };
  test("rate limits, outages and garbled answers change nothing, and the score arrives once it's back", async () => {
    const x = await server({ teams: 4 });
    games = [game(await x.state())];
    const before = await rows("SELECT * FROM matches WHERE tournament_id = ?", x.tid);
    for (const status of [429, 500, 503, 401, -1]) { broken = status; await run(x.guild).catch(() => {}); }
    broken = 0;
    for (const text of ["<html>", "", "null", "{}", '{"data":null}', '{"data":{}}', '{"data":[null,5,{},{"matchId":"g0","matchStatus":"completed"},{"matchId":"g0","matchStatus":"completed","tournamentName":"Cup","teams":[null,null]}]}']) { garbled = text; await run(x.guild).catch(() => {}); }
    expect([await rows("SELECT * FROM matches WHERE tournament_id = ?", x.tid), sent]).toEqual([before, []]);
    garbled = undefined; await run(x.guild);
    expect(await results(x)).toEqual([[0, "home"]]);
  });
  test("every request to Stumps gives up by itself", async () => {
    const x = await server({ teams: 4 }); games = [game(await x.state())]; await run(x.guild);
    expect(signals).toHaveLength(2);
    expect(signals.every(s => s instanceof AbortSignal)).toBe(true);
  });
  test("the check never fails its run, and the bot and panel carry on", async () => {
    const x = await server({ teams: 4 }), settings = { ...testEnv, DB: testEnv.DB, STUMPS_KEY: "stumps-key", STUMPS_CLUB: "club1", STUMPS_GUILD: x.guild } as unknown as Env, s = await x.state();
    broken = 429;
    await worker.scheduled({ cron: "0-59 * * * *", scheduledTime: NOW, noRetry() {} } as ScheduledController, settings);
    asked = [];
    await x.fill(boss, `res:${s.matches[0]!.id}:played:o`, { first: "home", s1: "120/10 (18)", s2: "100/10 (17)" });
    expect(await results(x)).toEqual([[0, "home"]]);
    expect((await worker.fetch(new Request("https://bot.test/api/me") as any, settings, {} as any)).status).toBeLessThan(500);
    expect(asked).toEqual([]);
  });
  test("a scorecard that can't be read waits without holding up others, and after a day goes to the organizers", async () => {
    const x = await server({ teams: 4 }), s = await x.state();
    games = [{ ...game(s), at: new Date(NOW - 7_200_000).toISOString(), innings: [{ battingTeamName: "x", teamScore: "lots" }, {}] }, game(s, 1)];
    await run(x.guild);
    expect([await results(x), calls()]).toEqual([[[1, "home"]], []]);
    await run(x.guild, NOW + 86_400_000); await run(x.guild, NOW + 86_400_000);
    expect(calls()).toHaveLength(1);
  });
  test("a message for the organizers is sent again if Discord was down, but not if the channel refuses it", async () => {
    const x = await server({ teams: 4 }), s = await x.state();
    games = [{ ...game(s), one: [89, 9, 66], two: [93, 5, 67] }];
    discordDown = 503; await run(x.guild); await run(x.guild);
    discordDown = 0; await run(x.guild); await run(x.guild);
    expect(calls()).toHaveLength(1);
    games = [{ ...game(s, 1), one: [89, 9, 66], two: [93, 5, 67] }];
    discordDown = 403; await run(x.guild); asked = []; await run(x.guild);
    expect(asked).toEqual(["/clubs/club1/matches"]);
  });
  test("the organizers hear once about an hour without Stumps, and about the next one", async () => {
    const x = await server({ teams: 4 }), at = (minutes: number) => run(x.guild, NOW + minutes * 60_000).catch(() => {});
    broken = 401;
    await at(0); await at(30); expect(calls()).toEqual([]);
    await at(61); await at(62); await at(600); expect(calls()).toHaveLength(1);
    expect(calls()[0]).toMatch(/result submit/);
    broken = 0; await at(601); broken = 500; await at(602); await at(610); expect(calls()).toHaveLength(1);
    await at(663); expect(calls()).toHaveLength(2);
  });
});

describe("a score the scorer fixes after the end", () => {
  const setup = async () => { const x = await server({ teams: 4 }), [a, b] = names(await x.state(), 0), g: Game = { id: "g", a, b, one: [120, 10, 108], two: [100, 10, 102] }; games = [g]; await run(x.guild); sent.length = 0; return { x, g, a, b, runs: async () => (await x.state()).matches[0]!.result!.score!.home[0]!.runs }; };
  test("is corrected here too, once", async () => {
    const { x, g, runs } = await setup();
    games = [{ ...g, one: [125, 10, 108] }]; await run(x.guild); asked = []; await run(x.guild);
    expect([await runs(), asked, calls()]).toEqual([125, ["/clubs/club1/matches"], []]);
    expect(await rows("SELECT by_name FROM history WHERE what = 'score corrected' AND tournament_id = ?", x.tid)).toEqual([{ by_name: "Stumps" }]);
    // Even if the other side turns out to have won.
    games = [{ ...g, two: [121, 4, 90] }]; await run(x.guild);
    expect((await x.state()).matches[0]!.result!.outcome).toBe("away");
  });
  test("isn't changed over an organizer's own correction, who is told", async () => {
    const { x, g, runs } = await setup(), m = (await x.state()).matches[0]!;
    await x.fill(boss, `res:${m.id}:played:o`, { first: "home", s1: "130/10 (18)", s2: "100/10 (17)" }); sent.length = 0;
    games = [{ ...g, one: [125, 10, 108] }]; await run(x.guild); await run(x.guild);
    expect([await runs(), calls().length]).toEqual([130, 1]);
  });
  test("one that wasn't clear is recorded once it's fixed", async () => {
    const x = await server({ teams: 4 }), [a, b] = names(await x.state(), 0), g: Game = { id: "g", a, b, one: [89, 9, 66], two: [80, 10, 67] };
    games = [g]; await run(x.guild); expect(await results(x)).toEqual([]);
    games = [{ ...g, one: [89, 10, 66] }]; await run(x.guild); expect(await results(x)).toEqual([[0, "home"]]);
  });
});
test("a game started again takes over the live post", async () => {
  const x = await server({ teams: 4 }), [a, b] = names(await x.state(), 0), g: Game = { id: "one", a, b, one: [1, 0, 1], two: [0, 0, 0], result: null, status: "in_progress" };
  games = [g]; await run(x.guild); games = [{ ...g, id: "two" }, g]; await run(x.guild);
  expect(await rows("SELECT id, message IS NULL AS none FROM stumps_games ORDER BY id")).toEqual([{ id: "one", none: 1 }, { id: "two", none: 0 }]);
});
test("a tournament with another name in Stumps is followed once it's linked", async () => {
  const x = await server({ teams: 4 }), [a, b] = names(await x.state(), 0);
  games = [{ id: "g", a, b, one: [120, 10, 108], two: [100, 10, 102], tournament: "T20 S11" }];
  await run(x.guild); expect(await results(x)).toEqual([]);
  await db.prepare("INSERT INTO stumps_links VALUES ('T20 S11', ?)").bind(x.tid).run();
  await run(x.guild); expect(await results(x)).toEqual([[0, "home"]]);
});
