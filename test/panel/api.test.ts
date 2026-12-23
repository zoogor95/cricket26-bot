import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import exportsFile from "../fixtures/page-exports.json";
import { ACTIONS } from "../../src/panel/routes.ts";
import { load } from "../../src/services/store.ts";
import { addStarterTeams } from "../../src/starter/teams.ts";
import { db, rows, type Setup } from "../helpers.ts";
import { openMatches } from "../play.ts";
import { queries, sent, server } from "../discord/bot.ts";
import { browser, discordSite, people, signIn } from "./panel.ts";

beforeEach(() => discordSite());
afterEach(() => { vi.unstubAllGlobals(); });
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
async function open(setup: Setup = {}) { const x = await server(setup); people[x.guild] = { boss: ["R"], ali: [], alan: [] }; return { ...x, web: browser(await signIn(), x.guild) }; }
const cards = () => sent.filter(s => s.file);

test("a change appears in the history under your name, and is posted to Discord", async () => {
  const x = await open(), m = (await x.state()).matches[0]!;
  const r = await x.web.act("result", { match: m.id, kind: "played", first: "home", s1: "180/5 (20)", s2: "150/9 (20)" });
  expect(r).toMatchObject({ status: 200, body: { message: "Saved." } });
  expect(cards().map(c => c.path)).toEqual(["/channels/cup/messages", "/channels/cup/messages"]);
  const h = await x.web.get(`/history?tournament=${x.tid}`);
  expect(h.body.rows[0]).toMatchObject({ by: "Name boss", what: "score recorded" });
});

test("a tournament from nothing to its trophy", async () => {
  const x = await open(), made = await x.web.act("tournament.create", { name: "Panel Cup", format: "T20", structure: "KO" }), t = made.body.id as number, on = { tournament: t };
  expect(made.status).toBe(200);
  await x.web.act("team.add", { ...on, names: "One, Two" });
  let v = (await x.web.get(`/t/${t}`)).body;
  expect(v.entries.map((e: any) => e.name)).toEqual(["One", "Two"]);
  expect((await x.web.get("/members?q=al")).body.members).toEqual([{ id: "ali", name: "Name ali" }, { id: "alan", name: "Name alan" }]);
  await x.web.act("team.owner", { team: v.entries[0].team, player: "ali" });
  expect((await x.web.act("team.owner", { team: v.entries[1].team, player: "nobody" })).body.error).toMatch(/member/);
  await x.web.act("fixtures.generate", on);
  await x.web.act("draw.next", on); await x.web.act("draw.next", on);
  v = (await x.web.get(`/t/${t}`)).body;
  expect(v.matches).toHaveLength(1);
  expect(v.entries[0].player).toBe("Name ali");
  await x.web.act("result", { match: v.matches[0].id, kind: "walkover", winner: "home" });
  v = (await x.web.get(`/t/${t}`)).body;
  expect(v).toMatchObject({ status: "finished", winner: { champion: { name: v.matches[0].home.name } } });
  const c = (await x.web.get("/cabinets")).body;
  expect(c.cabinets[0].trophies).toHaveLength(1);
  expect(c.rankings.map((r: any) => r.title)).toEqual(["Overall ranking"]);
});

test("the trophy and season are chosen when creating, and changed later", async () => {
  const x = await open(), made = await x.web.act("tournament.create", { name: "Cup", format: "T10", structure: "RR", trophy: "WORLD", season: "5" }), on = { tournament: made.body.id };
  const now = async () => { const v = (await x.web.get(`/t/${made.body.id}`)).body; return [v.edition, ...["trophy", "season"].map(k => v.settings.find((s: any) => s.key === k).current)]; };
  expect((await x.web.get("")).body.trophies).toEqual({ format: "The format's own", IPL: "IPLxPSL edition", WORLD: "World Cup edition" });
  expect(await now()).toEqual(["World Cup edition, Season 5", "World Cup edition", "5"]);
  expect((await x.web.act("settings", { ...on, key: "trophy", values: ["format"] })).status).toBe(200);
  expect((await x.web.act("settings", { ...on, key: "season", season: "" })).status).toBe(200);
  expect(await now()).toEqual([null, "T10", "Not set"]);
  expect((await x.web.act("settings", { ...on, key: "season", season: "0" })).body.error).toMatch(/1 to 99/);
  expect((await x.web.act("tournament.create", { name: "Plain", format: "T10", structure: "RR", trophy: "", season: "" })).status).toBe(200);
  expect((await x.web.act("tournament.create", { name: "Odd", format: "T10", structure: "RR", trophy: "GOLD" })).status).toBe(400);
});

describe("one tournament's page", () => {
  test("holds what every screen needs", async () => {
    const x = await open({ teams: 6, structure: "GROUPS_KO" }), v = (await x.web.get(`/t/${x.tid}`)).body;
    expect(v.table.groups).toHaveLength(2);
    expect(v.settings.map((s: any) => s.key)).toEqual(expect.arrayContaining(["double", "qualifiers", "regions", "points"]));
    expect(v.matches[0]).toMatchObject({ label: "Group A, round 1", home: { name: expect.any(String) }, conditions: { venue: expect.any(String) }, result: null, pending: null });
  });
  test("a waiting score can be accepted or thrown out", async () => {
    const x = await open(), s = await x.state(), m = s.matches[0]!;
    await x.fill(x.holder(s, m.home), `res:${m.id}:played`, { first: "home", s1: "180/5 (20)", s2: "150/9 (20)" });
    let p = (await x.web.get(`/t/${x.tid}`)).body.matches.find((q: any) => q.id === m.id).pending;
    expect(p).toMatchObject({ by: "Player " + x.holder(s, m.home).id.slice(1), status: "pending", text: expect.stringContaining("180/5") });
    expect((await x.web.act("result.reject", { submission: p.id })).status).toBe(200);
    await x.fill(x.holder(s, m.home), `res:${m.id}:played`, { first: "home", s1: "181/5 (20)", s2: "150/9 (20)" });
    p = (await x.web.get(`/t/${x.tid}`)).body.matches.find((q: any) => q.id === m.id).pending;
    await x.web.act("result.accept", { submission: p.id });
    expect((await x.state()).matches[0]!.result!.outcome).toBe("home");
  });
  test("a setting that shapes the fixtures remakes them once confirmed", async () => {
    const x = await open(), before = (await x.state()).matches.length, on = { tournament: x.tid, key: "double", values: ["true"] };
    expect((await x.web.get(`/t/${x.tid}`)).body.settings.find((s: any) => s.key === "double").shapes).toBe(true);
    expect((await x.web.act("settings", on)).status).toBe(400);
    expect((await x.web.act("settings", { ...on, remake: true })).status).toBe(200);
    expect((await x.state()).matches).toHaveLength(before * 2);
  });
  test("matches per team can be chosen, and an impossible number says why", async () => {
    const x = await open({ teams: 5, draw: false }), on = { tournament: x.tid, key: "leagueGames", remake: true };
    expect((await x.web.get(`/t/${x.tid}`)).body.settings.find((s: any) => s.key === "leagueGames")).toMatchObject({ current: "Everyone plays everyone", shapes: true });
    const no = await x.web.act("settings", { ...on, values: ["3"] });
    expect([no.status, JSON.stringify(no.body)]).toEqual([400, expect.stringContaining("5 teams can't play 3 matches each")]);
    expect((await x.web.act("settings", { ...on, values: ["2"] })).status).toBe(200);
    expect((await x.state()).matches).toHaveLength(5);
    expect(JSON.stringify((await x.web.act("fixtures.preview", { tournament: x.tid })).body)).toContain("5 seeds, 5 matches over 3 rounds, drawn at random with 2 for each team.");
  });
  test("a league match can be marked as never played, which gives nobody points", async () => {
    const x = await open({ teams: 4, structure: "RR_PLAYOFFS" }), m = (await x.state()).matches[0]!;
    expect((await x.web.act("result", { match: m.id, kind: "unplayed" })).status).toBe(200);
    const v = (await x.web.get(`/t/${x.tid}`)).body;
    expect(v.matches.find((q: any) => q.id === m.id).result).toMatchObject({ kind: "unplayed", text: "Never played" });
    expect(v.table.groups[0].rows.map((r: any) => [r.played, r.noResult, r.points])).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    await x.web.act("result", { match: m.id, kind: "unfinished" });
    expect((await x.web.get(`/t/${x.tid}`)).body.matches.find((q: any) => q.id === m.id).result).toMatchObject({ kind: "unfinished", text: "Never finished, not counted" });
  });
  test("level teams are offered for ordering", async () => {
    const x = await open({ teams: 3 });
    for (const m of openMatches(await x.state())) await x.web.act("result", { match: m.id, kind: "none" });
    const v = (await x.web.get(`/t/${x.tid}`)).body;
    expect(v.level).toHaveLength(3);
    await x.web.act("table.settle", { tournament: x.tid, teams: v.level.map((t: any) => t.id).reverse() });
    expect((await x.state()).status).toBe("finished");
  });
});

test("a team's owner is set once and shown everywhere", async () => {
  const x = await open(), made = await x.web.act("tournament.create", { name: "Next", format: "T20", structure: "RR" });
  await x.web.act("team.owner", { team: x.teams[0]!.id, player: "alan" });
  await x.web.act("team.add", { tournament: made.body.id, names: "Team 1" });
  expect((await x.web.get()).body.teams.find((t: any) => t.id === x.teams[0]!.id).owner).toBe("Name alan");
  for (const t of [x.tid, made.body.id]) expect((await x.web.get(`/t/${t}`)).body.entries[0]).toMatchObject({ playerId: "alan", player: "Name alan" });
});
test("mistakes are explained and nothing is saved", async () => {
  const x = await open(), m = (await x.state()).matches[0]!;
  const r = await x.web.act("result", { match: m.id, kind: "played", first: "home", s1: "180/5 (20.7)", s2: "150/9 (20)" });
  expect([r.status, r.body.error]).toEqual([400, expect.stringMatching(/6 balls/)]);
  expect((await x.state()).matches[0]!.result).toBeNull();
});
test("made-up requests are refused, never crash", async () => {
  const x = await open(), before = await x.state();
  for (const name of Object.keys(ACTIONS)) for (const data of [{}, { tournament: "x", match: {}, team: [], submission: null, names: 7, name: {}, kind: "x", value: [], key: "status", values: "true", teams: "1", text: 4 }]) {
    const r = await x.web.act(name, data);
    if (name !== "problem.dismiss" && name !== "conditions.oneOff") expect([name, r.status]).toEqual([name, 400]);
  }
  for (const a of ["nothing", "constructor", "__proto__"]) expect((await x.web.act(a)).status).toBe(400);
  expect((await x.web.act("tournament.create", { name: "A", format: "T5", structure: "RR" })).status).toBe(400);
  expect((await x.web.act("settings", { tournament: x.tid, key: "status", values: ["true"] })).status).toBe(400);
  expect((await x.web.get("/t/abc")).status).toBe(404);
  expect(await x.state()).toEqual(before);
});

describe("images", () => {
  test("are checked by content, not by name", async () => {
    const x = await open(), team = `team=${x.teams[0]!.id}`;
    expect((await x.web.upload(team, new TextEncoder().encode("<svg onload=alert(1)>"))).body.error).toMatch(/PNG/);
    expect((await x.web.upload(team, PNG)).status).toBe(200);
    expect((await x.state()).entries[0]!.image).toBeGreaterThan(0);
    await x.web.act("image.remove", { team: x.teams[0]!.id });
    expect((await x.state()).entries[0]!.image).toBeNull();
    expect((await x.web.upload(`tournament=${x.tid}`, PNG)).status).toBe(200);
    expect((await x.web.upload("", PNG)).status).toBe(400);
  });
  test("over 1 MB are refused", async () => { const x = await open(); expect((await x.web.upload(`team=${x.teams[0]!.id}`, new Uint8Array(1_100_000))).body.error).toMatch(/1 MB/); });
});

test("the page's tournament comes in with its players linked", async () => {
  const x = await open(), data = exportsFile.five.data as any, first = data.players[0];
  const r = await x.web.act("tournament.import", { text: JSON.stringify(data), members: { [first.id]: "ali" } });
  expect(r.status).toBe(200);
  expect((await load(db, x.guild, r.body.id)).entries.find(e => e.playerId)).toMatchObject({ playerId: "ali", playerName: "Name ali" });
});

test("grounds and pitch lists, and a one-off game", async () => {
  const x = await open();
  await x.web.act("option.add", { kind: "venue", value: "Backyard", region: "Home" });
  expect((await x.web.get()).body.options.venues.at(-1)).toEqual({ n: "Backyard", c: "Home" });
  const one = await x.web.act("conditions.oneOff", { region: "Home" });
  expect(one.body.conditions.venue).toBe("Backyard");
  expect(sent).toHaveLength(0);
  await x.web.act("conditions.oneOff", { region: "Home", post: true });
  expect(cards()).toHaveLength(1);
});
test("the overview lists teams with logos and tells you if posting failed", async () => {
  const x = await open();
  await addStarterTeams(db, x.org);
  await db.prepare("UPDATE guilds SET post_problem = 'cup' WHERE id = ?").bind(x.guild).run();
  const v = (await x.web.get()).body;
  expect(v.teams.find((t: any) => t.name === "Punjab Stars").image).toBe(6);
  expect(v.problem).toBe(true);
  await x.web.act("problem.dismiss");
  expect((await x.web.get()).body.problem).toBe(false);
});
test("every action stays under 50 database queries", async () => {
  const x = await open({ teams: 16, structure: "GROUPS_KO" }), t = { tournament: x.tid };
  for (const [a, d] of [["draw.reset", t], ["draw.next", t], ["conditions.redrawAll", t], ["fixtures.generate", t]] as const) { queries.used = 0; expect((await x.web.act(a, d)).status).toBe(200); expect(queries.used).toBeLessThanOrEqual(50); }
  queries.used = 0; await x.web.get(`/t/${x.tid}`); expect(queries.used).toBeLessThanOrEqual(12);
  expect(await rows("SELECT 1 FROM history WHERE tournament_id = ? AND by_name = 'Name boss'", x.tid)).not.toHaveLength(0);
});
