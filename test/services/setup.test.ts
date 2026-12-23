import { describe, expect, test } from "vitest";
import { RuleError } from "../../src/core/model.ts";
import { archiveTournament, addTeams, assign, cancelTournament, copyTournament, createTournament, mergeTeams, removeTeam, renameTeam, setImage, setOwner, updateSettings } from "../../src/services/setup.ts";
import { load, starterOptions } from "../../src/services/store.ts";
import { db, newGuild, organizer, player, ready, rows } from "../helpers.ts";

const create = (org: ReturnType<typeof organizer>, name = "Cup") => createTournament(db, { name, format: "T20", structure: "RR" }, org);
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]);

test("names are split on commas, tidied and matched without case", async () => {
  const org = organizer(newGuild()), tid = await create(org);
  const added = await addTeams(db, tid, "India, australia ,  India", org);
  expect(added.map(t => t.name)).toEqual(["India", "australia"]);
  await expect(addTeams(db, tid, " INDIA ", org)).rejects.toThrow(/already/);
});

test("a later tournament reuses the team and its image, and its owner", async () => {
  const org = organizer(newGuild()), a = await create(org), [india] = await addTeams(db, a, "India", org);
  await assign(db, a, india!.id, { id: "p1", name: "Ali" }, org);
  await setImage(db, { team: india!.id }, { type: "image/png", bytes: PNG }, org);
  const b = await create(org, "Second"), [again] = await addTeams(db, b, "  india", org);
  expect(again).toMatchObject({ id: india!.id, name: "India" });
  const entry = (await load(db, org.guild, b)).entries[0]!;
  expect(entry.image).not.toBeNull();
  expect(entry).toMatchObject({ playerId: "p1", playerName: "Ali" });
});

describe("a team's owner", () => {
  const ali = { id: "p1", name: "Ali" }, zed = { id: "p2", name: "Zed" };
  const at = async (org: ReturnType<typeof organizer>, tid: number) => (await load(db, org.guild, tid)).entries.map(e => e.playerId);
  test("set once, it applies to every tournament still going, and finished ones keep who played", async () => {
    const org = organizer(newGuild()), [done, now] = [await create(org, "Old"), await create(org, "Now")], [t] = await addTeams(db, done, "India", org);
    await setOwner(db, t!.id, ali, org);
    await db.prepare("UPDATE tournaments SET status = 'finished' WHERE id = ?").bind(done).run();
    await addTeams(db, now, "India", org);
    await setOwner(db, t!.id, zed, org);
    expect([await at(org, done), await at(org, now)]).toEqual([["p1"], ["p2"]]);
    expect(await rows("SELECT before, after FROM history WHERE guild = ? AND what = 'owner changed' ORDER BY id", org.guild)).toEqual([{ before: null, after: "Ali" }, { before: "Ali", after: "Zed" }]);
  });
  test("taking a team back clears its owner", async () => {
    const org = organizer(newGuild()), a = await create(org), [t] = await addTeams(db, a, "India", org);
    await assign(db, a, t!.id, ali, org); await assign(db, a, t!.id, null, org);
    const b = await create(org, "Second"); await addTeams(db, b, "India", org);
    expect(await at(org, b)).toEqual([null]);
  });
  test("someone who owns two teams gets one of them in a tournament with both", async () => {
    const org = organizer(newGuild()), a = await create(org), [x, y] = await addTeams(db, a, "India, Kenya", org);
    await setOwner(db, x!.id, ali, org);
    await expect(setOwner(db, y!.id, ali, org)).rejects.toThrow(/already has India/);
    await cancelTournament(db, a, org); await setOwner(db, y!.id, ali, org);
    const b = await create(org, "Second"); await addTeams(db, b, "India, Kenya", org);
    expect((await at(org, b)).filter(Boolean)).toEqual(["p1"]);
  });
  test("only organizers set it, and only in their own server", async () => {
    const org = organizer(newGuild()), a = await create(org), [t] = await addTeams(db, a, "India", org);
    await expect(setOwner(db, t!.id, ali, player(org.guild, 1))).rejects.toThrow(RuleError);
    await expect(setOwner(db, t!.id, ali, organizer(newGuild()))).rejects.toThrow(/find/);
  });
  test("setting it through one tournament checks the others still going", async () => {
    const org = organizer(newGuild()), a = await create(org), b = await create(org, "Second");
    const [one] = await addTeams(db, a, "One, Three", org), [, two] = await addTeams(db, b, "One, Two", org);
    await assign(db, b, one!.id, ali, org); await assign(db, b, two!.id, zed, org);
    await expect(assign(db, a, one!.id, zed, org)).rejects.toThrow(/Zed already has Two in Second/);
    expect(await at(org, b)).toEqual(["p1", "p2"]);
  });
  test("after a merge, every tournament still going has the same owner", async () => {
    const org = organizer(newGuild()), a = await create(org), b = await create(org, "Second"), [x] = await addTeams(db, a, "India", org), [y] = await addTeams(db, b, "Bharat", org);
    await setOwner(db, x!.id, ali, org); await setOwner(db, y!.id, zed, org); await mergeTeams(db, x!.id, y!.id, org);
    expect([await at(org, a), await at(org, b)]).toEqual([["p2"], ["p2"]]);
  });
  test("a merge that would give someone two teams in a tournament is refused", async () => {
    const org = organizer(newGuild()), a = await create(org), b = await create(org, "Second"), [x, k] = await addTeams(db, a, "India, Kenya", org), [y] = await addTeams(db, b, "Bharat", org);
    await setOwner(db, x!.id, ali, org); await setOwner(db, k!.id, zed, org); await setOwner(db, y!.id, zed, org);
    await expect(mergeTeams(db, x!.id, y!.id, org)).rejects.toThrow(/Zed already has Kenya/);
    expect(await at(org, a)).toEqual(["p1", "p2"]);
  });
  test("a merge keeps it", async () => {
    const org = organizer(newGuild()), a = await create(org), b = await create(org, "Second"), [x] = await addTeams(db, a, "India", org), [y] = await addTeams(db, b, "Bharat", org);
    await setOwner(db, x!.id, ali, org); await mergeTeams(db, x!.id, y!.id, org);
    const c = await create(org, "Third"); await addTeams(db, c, "Bharat", org);
    expect(await at(org, c)).toEqual(["p1"]);
  });
});

test("limits: 16 teams, one team per participant", async () => {
  const org = organizer(newGuild()), tid = await create(org);
  const t = await addTeams(db, tid, Array.from({ length: 16 }, (_, i) => `T${i}`).join(","), org);
  await expect(addTeams(db, tid, "One more", org)).rejects.toThrow(/16/);
  await assign(db, tid, t[0]!.id, { id: "p1", name: "Ali" }, org);
  await expect(assign(db, tid, t[1]!.id, { id: "p1", name: "Ali" }, org)).rejects.toThrow(RuleError);
  await assign(db, tid, t[0]!.id, { id: "p2", name: "Zed" }, org);
  await assign(db, tid, t[1]!.id, { id: "p1", name: "Ali" }, org);
});

test("only organizers can set things up", async () => {
  const guild = newGuild(), tid = await create(organizer(guild)), p = player(guild, 1);
  await expect(addTeams(db, tid, "India", p)).rejects.toThrow(/organizer/);
  await expect(createTournament(db, { name: "X", format: "T20", structure: "RR" }, p)).rejects.toThrow(/organizer/);
  await expect(updateSettings(db, tid, { double: true }, p)).rejects.toThrow(/organizer/);
});

test("one server cannot see or change another's tournament or teams", async () => {
  const a = organizer(newGuild()), b = organizer(newGuild()), tid = await create(a), [india] = await addTeams(db, tid, "India", a);
  await expect(load(db, b.guild, tid)).rejects.toThrow(/find/);
  await expect(addTeams(db, tid, "X", b)).rejects.toThrow(/find/);
  await expect(renameTeam(db, india!.id, "Hacked", b)).rejects.toThrow(/find/);
  await expect(setImage(db, { team: india!.id }, null, b)).rejects.toThrow(/find/);
  await expect(setImage(db, { tournament: tid }, null, b)).rejects.toThrow(/find/);
  const other = await create(b), [own] = await addTeams(db, other, "India", b);
  expect(own!.id).not.toBe(india!.id);
  await expect(mergeTeams(db, india!.id, own!.id, b)).rejects.toThrow(/find/);
});

test("renaming keeps the team, and its old name still finds it", async () => {
  const org = organizer(newGuild()), a = await create(org), [t, u] = await addTeams(db, a, "Indai, Pakistan", org);
  await expect(renameTeam(db, t!.id, "pakistan", org)).rejects.toThrow(/already/);
  await renameTeam(db, t!.id, "India", org);
  const b = await create(org, "B");
  expect((await addTeams(db, b, "indai", org))[0]).toMatchObject({ id: t!.id, name: "India" });
  expect(u!.name).toBe("Pakistan");
});

test("merging moves a team's tournaments to the one kept", async () => {
  const org = organizer(newGuild()), a = await create(org, "A"), b = await create(org, "B");
  const [x] = await addTeams(db, a, "Windies", org), [y] = await addTeams(db, b, "West Indies", org);
  await mergeTeams(db, x!.id, y!.id, org);
  expect((await load(db, org.guild, a)).entries.map(e => [e.team, e.name])).toEqual([[y!.id, "West Indies"]]);
  const c = await create(org, "C");
  expect((await addTeams(db, c, "windies", org))[0]!.id).toBe(y!.id);
});

test("a merge is refused when both played the same tournament", async () => {
  const org = organizer(newGuild()), a = await create(org), [x, y] = await addTeams(db, a, "X, Y", org);
  await expect(mergeTeams(db, x!.id, y!.id, org)).rejects.toThrow(/same tournament/);
  expect((await load(db, org.guild, a)).entries).toHaveLength(2);
});

test("settings are checked, locked and recorded", async () => {
  const { org, tid } = await ready({ teams: 6, structure: "RR_PLAYOFFS", draw: false });
  await expect(updateSettings(db, tid, { double: true }, org)).rejects.toThrow(/locked/);
  await expect(updateSettings(db, tid, { unconfirmedHours: 99 }, org)).rejects.toThrow(/72/);
  await updateSettings(db, tid, { opponentConfirms: false, regions: ["England"] }, org);
  expect((await load(db, org.guild, tid)).settings).toMatchObject({ opponentConfirms: false, regions: ["England"], double: false });
  await expect(updateSettings(db, tid, { regions: ["Atlantis"] }, org)).rejects.toThrow(/grounds/);
  expect((await rows("SELECT what FROM history WHERE tournament_id = ?", tid)).map(r => r.what)).toContain("settings changed");
});

test("settings can change before the teams are in", async () => {
  const org = organizer(newGuild()), id = await createTournament(db, { name: "Early", format: "T20", structure: "GROUPS_KO" }, org);
  await addTeams(db, id, "a, b, c", org);
  expect(await updateSettings(db, id, { opponentConfirms: false, groupCount: 4 }, org)).toMatchObject({ opponentConfirms: false, groupCount: 4 });
  await expect(updateSettings(db, id, { groupCount: 9 }, org)).rejects.toThrow(/groups/);
  await expect(updateSettings(db, id, { unconfirmedHours: 99 }, org)).rejects.toThrow(/72/);
});

test("a season is 1 to 99, and an edition is one there is", async () => {
  const org = organizer(newGuild()), make = (settings: object) => createTournament(db, { name: "Cup", format: "T20", structure: "RR", settings }, org);
  for (const season of [0, 100, 1.5, "6"]) await expect(make({ season })).rejects.toThrow("The season is a whole number from 1 to 99.");
  await expect(make({ trophy: "GOLD" })).rejects.toThrow(/trophy/i);
  const id = await make({ trophy: "WORLD", season: 5 });
  expect((await load(db, org.guild, id)).settings).toMatchObject({ trophy: "WORLD", season: 5 });
  // The next one is a different season, and which one isn't guessed.
  expect((await load(db, org.guild, await copyTournament(db, id, "Next", org))).settings).toMatchObject({ trophy: "WORLD", season: null });
});
test("the trophy can change even if the server's grounds no longer fit", async () => {
  const { org, tid } = await ready({ settings: { regions: ["England"] } });
  await db.prepare("INSERT INTO guilds (id, options) VALUES (?, ?)").bind(org.guild, JSON.stringify({ ...starterOptions, venues: starterOptions.venues.filter(v => v.c !== "England") })).run();
  await updateSettings(db, tid, { season: 2 }, org);
  await expect(updateSettings(db, tid, { noSmall: true }, org)).rejects.toThrow(/No grounds/);
});

test("copying brings the settings, not the teams or fixtures", async () => {
  const { org, tid } = await ready({ teams: 6, settings: { double: true } });
  const copy = await load(db, org.guild, await copyTournament(db, tid, "Next Cup", org));
  expect([copy.name, copy.status, copy.settings.double, copy.entries.length, copy.matches.length]).toEqual(["Next Cup", "setup", true, 0, 0]);
});

test("cancelling stops changes; only finished or cancelled tournaments can be archived", async () => {
  const org = organizer(newGuild()), tid = await create(org);
  await expect(archiveTournament(db, tid, org)).rejects.toThrow(RuleError);
  await cancelTournament(db, tid, org);
  await expect(addTeams(db, tid, "India", org)).rejects.toThrow(/cancelled/);
  await archiveTournament(db, tid, org);
  expect((await load(db, org.guild, tid)).archived).toBe(true);
});

test("a team can be removed until it is drawn", async () => {
  const org = organizer(newGuild()), tid = await create(org), [x] = await addTeams(db, tid, "X, Y", org);
  await removeTeam(db, tid, x!.id, org);
  expect((await load(db, org.guild, tid)).entries.map(e => e.name)).toEqual(["Y"]);
  const done = await ready({ teams: 4 });
  await expect(removeTeam(db, done.tid, done.teams[0]!.id, done.org)).rejects.toThrow(/withdraw/);
});

test("images are checked by content and size", async () => {
  const org = organizer(newGuild()), tid = await create(org);
  await expect(setImage(db, { tournament: tid }, { type: "image/png", bytes: new TextEncoder().encode("<svg onload=x>") }, org)).rejects.toThrow(/PNG/);
  await expect(setImage(db, { tournament: tid }, { type: "image/png", bytes: new Uint8Array(1024 * 1024 + 1).fill(1) }, org)).rejects.toThrow(/1 MB/);
  await setImage(db, { tournament: tid }, { type: "text/html", bytes: PNG }, org);
  const { image } = await load(db, org.guild, tid);
  expect((await rows("SELECT type FROM images WHERE id = ?", image))[0].type).toBe("image/png");
  await setImage(db, { tournament: tid }, null, org);
  expect((await load(db, org.guild, tid)).image).toBeNull();
});

test("history can only be added to", async () => {
  const org = organizer(newGuild()), tid = await create(org);
  expect((await rows("SELECT * FROM history WHERE tournament_id = ?", tid)).length).toBeGreaterThan(0);
  await expect(db.prepare("UPDATE history SET what = 'x' WHERE tournament_id = ?").bind(tid).run()).rejects.toThrow(/permanent/);
  await expect(db.prepare("DELETE FROM history WHERE tournament_id = ?").bind(tid).run()).rejects.toThrow(/permanent/);
});
