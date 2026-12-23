import { expect, test } from "vitest";
import exportsFile from "../fixtures/page-exports.json";
import { cabinet, ranking } from "../../src/services/cabinet.ts";
import { drawNext, generateFixtures } from "../../src/services/draw.ts";
import { settleOrder, standing, submit, voidResult } from "../../src/services/results.ts";
import { addTeams, archiveTournament, assign, cancelTournament, createTournament, mergeTeams, renameTeam, updateSettings } from "../../src/services/setup.ts";
import { entryOf, load } from "../../src/services/store.ts";
import { importTournament } from "../../src/services/transfer.ts";
import { db, newGuild, organizer, ready, rows, seeded } from "../helpers.ts";
import { win } from "../play.ts";

type Ready = Awaited<ReturnType<typeof ready>>;
const final = async (options: Parameters<typeof ready>[0] = {}) => {
  const x = await ready({ teams: 2, structure: "KO", ...options }), s = await load(db, x.guild, x.tid), m = s.matches[0]!;
  return { ...x, match: m.id, home: entryOf(s, m.home)!, away: entryOf(s, m.away!)! };
};
const what = async (x: Ready) => (await rows("SELECT what FROM history WHERE tournament_id = ? ORDER BY id", x.tid)).map(r => r.what);

test("a team has a cabinet from its first drawn seed, even an empty one", async () => {
  const x = await ready({ teams: 2, draw: false });
  await expect(cabinet(db, x.guild, x.teams[0]!.id)).rejects.toThrow(/hasn't played/);
  expect(await ranking(db, x.guild)).toEqual([]);
  await drawNext(db, x.tid, x.org, x.rng); await drawNext(db, x.tid, x.org, x.rng);
  expect(await cabinet(db, x.guild, x.teams[0]!.id)).toMatchObject({ name: "Team 1", trophies: [], runnerUps: [], tournaments: 1, won: 0 });
});

test("the champion gets a trophy naming whoever held the team at the time", async () => {
  const x = await final({ name: "Winter Cup" });
  await submit(db, x.match, win("home"), x.org, x.rng);
  await assign(db, x.tid, x.home.team, { id: "p99", name: "Newcomer" }, x.org);
  const c = await cabinet(db, x.guild, x.home.team);
  expect(c.trophies).toEqual([{ tournament: "Winter Cup", image: null, format: "T20", kind: "T20", season: null, player: x.home.playerName, at: expect.any(Number), when: null }]);
  expect(c).toMatchObject({ tournaments: 1, won: 1, lost: 0, tied: 0, drawn: 0 });
  expect((await cabinet(db, x.guild, x.away.team)).runnerUps).toMatchObject([{ tournament: "Winter Cup", player: x.away.playerName }]);
  expect(await what(x)).toContain("trophy awarded");
});

test("the trophy follows the edition and season, even when they are changed after the end", async () => {
  const x = await final({ settings: { season: 6 } }), won = async () => { const [t] = (await cabinet(db, x.guild, x.home.team)).trophies; return [t!.format, t!.kind, t!.season]; };
  await submit(db, x.match, win("home"), x.org, x.rng);
  expect(await won()).toEqual(["T20", "T20", 6]);
  await updateSettings(db, x.tid, { trophy: "IPL", season: null }, x.org);
  expect(await won()).toEqual(["T20", "IPL", null]);
  expect((await rows("SELECT before, after FROM history WHERE tournament_id = ? AND what = 'settings changed'", x.tid)).map(r => [JSON.parse(r.before), JSON.parse(r.after)])).toEqual([[{ trophy: "format", season: 6 }, { trophy: "IPL", season: null }]]);
  expect(await ranking(db, x.guild)).toMatchObject([{ trophies: [{ kind: "IPL" }] }, { runnerUps: [{ kind: "IPL" }] }]);
});
test("a tournament from before trophies had editions shows its format's", async () => {
  const x = await final();
  await submit(db, x.match, win("home"), x.org, x.rng);
  await db.prepare("UPDATE tournaments SET settings = json_remove(settings, '$.trophy', '$.season') WHERE id = ?").bind(x.tid).run();
  expect((await cabinet(db, x.guild, x.home.team)).trophies).toMatchObject([{ kind: "T20", season: null }]);
});

test("correcting the final moves the trophy, and voiding it takes the trophy back", async () => {
  const x = await final();
  await submit(db, x.match, win("home"), x.org, x.rng);
  const at = (await cabinet(db, x.guild, x.home.team)).trophies[0]!.at;
  await submit(db, x.match, win("away"), x.org, x.rng);
  expect((await cabinet(db, x.guild, x.home.team)).trophies).toEqual([]);
  expect((await cabinet(db, x.guild, x.away.team)).trophies[0]!.at).toBe(at);
  await voidResult(db, x.match, x.org, x.rng);
  expect((await cabinet(db, x.guild, x.away.team)).trophies).toEqual([]);
  expect((await what(x)).filter(w => w.startsWith("trophy"))).toEqual(["trophy awarded", "trophy moved", "trophy taken back"]);
});

test("a corrected margin leaves the trophy alone", async () => {
  const x = await final();
  await submit(db, x.match, win("home", 10), x.org, x.rng); await submit(db, x.match, win("home", 30), x.org, x.rng);
  expect((await what(x)).filter(w => w.startsWith("trophy"))).toEqual(["trophy awarded"]);
});

test("a round robin title goes to the top of the table", async () => {
  const x = await ready({ teams: 3 });
  for (const m of (await load(db, x.guild, x.tid)).matches) await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 40 - m.home), x.org, x.rng);
  const s = await load(db, x.guild, x.tid);
  expect(standing(s)).toEqual({ champion: 1, runnerUp: 2 });
  expect((await cabinet(db, x.guild, entryOf(s, 1)!.team)).trophies).toHaveLength(1);
});

test("a runner-up settled later is added to the trophy", async () => {
  const x = await ready({ teams: 4 }), s = await load(db, x.guild, x.tid), id = (n: number) => entryOf(s, n)!.team;
  for (const m of s.matches) {
    const top = [m.home, m.away!].includes(1);
    await submit(db, m.id, top ? { kind: "walkover", winner: m.home === 1 ? "home" : "away" } : { kind: "none" }, x.org, x.rng);
  }
  expect((await cabinet(db, x.guild, id(1))).trophies).toHaveLength(1);
  expect((await cabinet(db, x.guild, id(3))).runnerUps).toEqual([]);
  await settleOrder(db, x.tid, [id(3), id(2), id(4)], x.org, x.rng);
  expect((await cabinet(db, x.guild, id(3))).runnerUps).toHaveLength(1);
  expect((await cabinet(db, x.guild, id(1))).trophies).toHaveLength(1);
});

test("a cancelled tournament awards nothing; a finished one can be archived but never deleted", async () => {
  const a = await final({ guild: newGuild() });
  await cancelTournament(db, a.tid, a.org);
  await expect(submit(db, a.match, win("home"), a.org, a.rng)).rejects.toThrow(/cancelled/);
  expect(await cabinet(db, a.guild, a.home.team)).toMatchObject({ trophies: [], tournaments: 0 });
  const b = await final();
  await submit(db, b.match, win("home"), b.org, b.rng);
  await archiveTournament(db, b.tid, b.org);
  await expect(db.prepare("DELETE FROM tournaments WHERE id = ?").bind(b.tid).run()).rejects.toThrow(/finished/);
  expect((await cabinet(db, b.guild, b.home.team)).trophies).toHaveLength(1);
});

test("trophies survive renames and merges", async () => {
  const x = await final(), other = await createTournament(db, { name: "Other", format: "T20", structure: "RR" }, x.org);
  await submit(db, x.match, win("home"), x.org, x.rng);
  await renameTeam(db, x.home.team, "Champs", x.org);
  expect(await cabinet(db, x.guild, x.home.team)).toMatchObject({ name: "Champs", trophies: [{ tournament: "Cup" }] });
  const [kept] = await addTeams(db, other, "Kept, Spare", x.org);
  await mergeTeams(db, x.home.team, kept!.id, x.org); await mergeTeams(db, x.away.team, (await addTeams(db, other, "Third", x.org))[0]!.id, x.org);
  expect(await cabinet(db, x.guild, kept!.id)).toMatchObject({ name: "Kept", tournaments: 1, won: 1, trophies: [{ tournament: "Cup" }] });
  expect((await ranking(db, x.guild)).map(c => [c.name, c.trophies.length, c.runnerUps.length])).toEqual([["Kept", 1, 0], ["Third", 0, 1]]);
});

test("ranking goes by titles, then runner-up finishes, and stays within the server", async () => {
  const guild = newGuild(), org = organizer(guild);
  const cup = async (winner: string, loser: string) => {
    const tid = await createTournament(db, { name: "C", format: "T20", structure: "KO" }, org);
    await addTeams(db, tid, `${winner},${loser}`, org);
    await generateFixtures(db, tid, org, seeded(1));
    await drawNext(db, tid, org, seeded(1)); await drawNext(db, tid, org, seeded(1));
    const s = await load(db, guild, tid), m = s.matches[0]!;
    await submit(db, m.id, win(entryOf(s, m.home)!.name === winner ? "home" : "away"), org, seeded(1));
  };
  await cup("A", "B"); await cup("B", "C"); await cup("B", "A"); await cup("D", "C");
  expect((await ranking(db, guild)).map(c => [c.name, c.trophies.length, c.runnerUps.length])).toEqual([["B", 2, 1], ["A", 1, 1], ["D", 1, 0], ["C", 0, 2]]);
  await expect(cabinet(db, newGuild(), (await ranking(db, guild))[0]!.id)).rejects.toThrow(/find/);
});

test("an imported finished tournament brings its trophy", async () => {
  const org = organizer(newGuild()), { done } = exportsFile;
  await importTournament(db, JSON.stringify(done.data), {}, org, seeded(1));
  const champion = done.data.players.find(p => p.id === done.champion)!;
  expect((await ranking(db, org.guild))[0]).toMatchObject({ name: champion.team, trophies: [{ player: champion.name }] });
});
