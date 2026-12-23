import { expect, test } from "vitest";
import exportsFile from "../fixtures/page-exports.json";
import { standing, submit, tables } from "../../src/services/results.ts";
import { addTeams, createTournament, setOwner } from "../../src/services/setup.ts";
import { load, type State } from "../../src/services/store.ts";
import { importTournament } from "../../src/services/transfer.ts";
import { db, newGuild, organizer, rows, seeded } from "../helpers.ts";
import { openMatches, win } from "../play.ts";

const { five, done } = exportsFile;
const members = Object.fromEntries(five.data.players.map((p, i) => [p.id, { id: `m${i}`, name: p.name }]));
const seedOf = (id: string) => five.data.players.findIndex(p => p.id === id) + 1;
const rowsOf = (s: State) => tables(s).map(t => t.rows.map(r => ({ seed: r.team, played: r.played, won: r.won, points: r.points, nrr: r.nrr.toFixed(6) })));
const pageRows = (t: typeof five.tables) => t.map(g => g.map(r => ({ seed: seedOf(r.player), played: r.played, won: r.won, points: r.points, nrr: r.nrr.toFixed(6) })));
const count = async (guild: string) => (await rows("SELECT (SELECT count(*) FROM tournaments WHERE guild = ?1) + (SELECT count(*) FROM teams WHERE guild = ?1) + (SELECT count(*) FROM history WHERE guild = ?1) AS n", guild))[0].n;

test("an export's trophy and season come along, and odd ones are refused", async () => {
  const bring = async (more: object) => { const org = organizer(newGuild()); return (await load(db, org.guild, await importTournament(db, JSON.stringify({ ...five.data, ...more }), members, org, seeded(1)))).settings; };
  expect(await bring({ trophy: "IPL", season: 4 })).toMatchObject({ trophy: "IPL", season: 4 });
  expect(await bring({})).toMatchObject({ trophy: "format", season: null });
  await expect(bring({ season: 400 })).rejects.toThrow(/1 to 99/);
});
test("a tournament under way keeps its fixtures, conditions, scores, tables and history", async () => {
  const org = organizer(newGuild()), tid = await importTournament(db, JSON.stringify(five.data), members, org, seeded(1)), s = await load(db, org.guild, tid);
  expect([s.name, s.format, s.structure, s.status]).toEqual([five.data.name, "T20", "GROUPS_KO", "active"]);
  expect(s.settings).toMatchObject({ regions: ["England"], noSmall: true, conditionsLocked: true, double: false });
  expect(s.entries.map(e => [e.name, e.playerName]).sort()).toEqual(five.data.players.map(p => [p.team, p.name]).sort());
  expect(s.seeds.map(x => x.group)).toEqual([0, 1, 1, 0, 0, 1]);
  const page = five.data.matches.slice(0, 6);
  expect(s.matches.map(m => [m.home, m.away, m.conditions!.venue, m.conditions!.hardness]).sort()).toEqual(page.map(m => [seedOf(m.home!), seedOf(m.away!), m.conditions.venue, m.conditions.hard]).sort());
  expect(s.matches.filter(m => m.result)).toHaveLength(5);
  expect(rowsOf(s)).toEqual(pageRows(five.tables));
  const h = await rows("SELECT at, by_name, what FROM history WHERE tournament_id = ? ORDER BY id", tid);
  expect(h).toContainEqual({ at: Date.parse("2026-12-20T10:00:00.000Z"), by_name: "Organizer", what: "seed 1 drawn" });
  expect(h.filter(x => x.what === "score entered" && x.by_name === "AK")).toHaveLength(5);
});

test("it can be finished in the bot, using the knockout conditions the page had drawn", async () => {
  const org = organizer(newGuild()), tid = await importTournament(db, JSON.stringify(five.data), members, org, seeded(1));
  const venue = (id: string) => five.data.matches.find(m => m.id === id)!.conditions.venue;
  await submit(db, openMatches(await load(db, org.guild, tid))[0]!.id, win("home"), org, seeded(2));
  let s = await load(db, org.guild, tid);
  const semis = s.matches.filter(m => m.stage === "knockout");
  expect(Object.fromEntries(semis.map(m => [s.seeds[m.home - 1]!.group, m.conditions!.venue]))).toEqual({ 0: venue("s1"), 1: venue("s2") });
  for (const m of semis) await submit(db, m.id, win("home"), org, seeded(3));
  s = await load(db, org.guild, tid);
  expect(s.matches.at(-1)!.conditions!.venue).toBe(venue("f"));
  await submit(db, s.matches.at(-1)!.id, win("away"), org, seeded(4));
  expect((await load(db, org.guild, tid)).status).toBe("finished");
});

test("a finished tournament comes across with its champion", async () => {
  const org = organizer(newGuild()), s = await load(db, org.guild, await importTournament(db, JSON.stringify(done.data), members, org, seeded(1)));
  expect([s.status, standing(s).champion]).toEqual(["finished", seedOf(done.champion)]);
  expect(rowsOf(s)).toEqual(pageRows(done.tables));
});

test("existing teams are reused", async () => {
  const org = organizer(newGuild()), old = await createTournament(db, { name: "Old", format: "T20", structure: "RR" }, org), [kk] = await addTeams(db, old, "kk", org);
  const s = await load(db, org.guild, await importTournament(db, JSON.stringify(five.data), members, org, seeded(1)));
  expect(s.entries.map(e => e.team)).toContain(kk!.id);
});

test("a repeated import is refused and saves nothing", async () => {
  const org = organizer(newGuild());
  await importTournament(db, JSON.stringify(five.data), members, org, seeded(1));
  const before = await count(org.guild);
  await expect(importTournament(db, JSON.stringify(five.data), members, org, seeded(1))).rejects.toThrow(/already/);
  expect(await count(org.guild)).toBe(before);
});

const broken = (edit: (d: any) => void) => { const d = structuredClone(five.data); edit(d); return JSON.stringify(d); };
test.each<[string, string]>([
  ["text that isn't an export", "hello"], ["an empty object", "{}"],
  ["a missing match", broken(d => d.matches.splice(1, 1))],
  ["a match between the wrong teams", broken(d => { d.matches[0].home = d.matches[0].away; })],
  ["an impossible score", broken(d => { d.matches[0].result.h.w = 12; })],
  ["a semi-final result before the groups are done", broken(d => { d.matches[6].result = { k: "walk", win: "h" }; })],
  ["two teams with one name", broken(d => { d.players[1].team = "ps"; })],
])("%s is refused and saves nothing", async (_, text) => {
  const org = organizer(newGuild());
  await expect(importTournament(db, text, members, org, seeded(1))).rejects.toMatchObject({ name: "RuleError" });
  expect(await count(org.guild)).toBe(0);
});

test("linked players become their teams' owners, and known owners are filled in", async () => {
  const org = organizer(newGuild()), data = five.data as any, tid = await importTournament(db, JSON.stringify(data), members, org, seeded(1)), linked = (await load(db, org.guild, tid)).entries.filter(e => e.playerId);
  expect(linked.length).toBeGreaterThan(0);
  const again = await importTournament(db, JSON.stringify({ ...data, name: "Another" }), {}, org, seeded(2)), entries = (await load(db, org.guild, again)).entries;
  for (const e of linked) expect(entries.find(x => x.team === e.team)).toMatchObject({ playerId: e.playerId, playerName: e.playerName });
});

test("a team that already has an owner here keeps them, whoever the export names", async () => {
  const org = organizer(newGuild()), data = five.data as any, first = await importTournament(db, JSON.stringify(data), members, org, seeded(1));
  const e = (await load(db, org.guild, first)).entries.find(x => x.playerId)!;
  await db.prepare("UPDATE tournaments SET status = 'cancelled' WHERE id = ?").bind(first).run();
  await setOwner(db, e.team, { id: "new", name: "New" }, org);
  const again = await importTournament(db, JSON.stringify({ ...data, name: "Another" }), members, org, seeded(2));
  expect((await load(db, org.guild, again)).entries.find(x => x.team === e.team)).toMatchObject({ playerId: "new", playerName: "New" });
});
