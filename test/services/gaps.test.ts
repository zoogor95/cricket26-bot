import { describe, expect, test } from "vitest";
import { announcement, bracketView, cabinetView, winnerView } from "../../src/cards/views.ts";
import { describeSettings } from "../../src/discord/settings.ts";
import { cabinet, ranking } from "../../src/services/cabinet.ts";
import { generateFixtures } from "../../src/services/draw.ts";
import { addPast, checkPast } from "../../src/services/past.ts";
import { matchLabel } from "../../src/services/progress.ts";
import { runningRanking } from "../../src/services/ranking.ts";
import { resultText, submit } from "../../src/services/results.ts";
import { copyTournament, updateSettings } from "../../src/services/setup.ts";
import { statistics } from "../../src/services/stats.ts";
import { load, seedName } from "../../src/services/store.ts";
import { db, newGuild, organizer, rows, seeded } from "../helpers.ts";
import { ipl2, season1, season2, season4, season5, test1, test2 } from "../past.ts";

const start = () => { const guild = newGuild(); return { guild, org: organizer(guild), add: (text: string) => addPast(db, text, organizer(guild)) }; };
const teamId = async (guild: string, name: string) => (await rows("SELECT id FROM teams WHERE guild = ? AND name = ?", guild, name))[0].id;
const cabinetOf = async (guild: string, name: string) => cabinet(db, guild, await teamId(guild, name));

describe("only the champion is known", () => {
  test("each adds its title and trophy to the usual team, with the season and no invented date", async () => {
    const x = start();
    for (const t of [season5, test1, season4, season1]) await x.add(t);
    const shown = async (name: string) => cabinetView(await cabinetOf(x.guild, name)).items.map(i => [i.format, i.kind, i.season, i.date, i.month]);
    expect(await shown("Bay Area Battalions")).toEqual([
      ["Test, Season 1", "TEST", 1, "Finished before 31 Dec 2023", "Finished before 31 Dec 2023"], ["T20, Season 1", "T20", 1, "Finished before 11 Sep 2023", "Finished before 11 Sep 2023"]]);
    expect(await shown("Seattle Strikers")).toEqual([
      ["T20, World Cup edition, Season 5", "WORLD", 5, "Finished between 11 Jun 2024 and 28 Jun 2024", "Finished between 11 Jun 2024 and 28 Jun 2024"],
      ["T20, IPLxPSL edition, Season 4", "IPL", 4, "Finished between 17 Mar 2024 and 11 Jun 2024", "Finished between 17 Mar 2024 and 11 Jun 2024"]]);
    expect((await rows("SELECT owner_name FROM teams WHERE guild = ? ORDER BY name", x.guild)).map(r => r.owner_name)).toEqual(["AK", "Provoked AJ"]);
  });
  test("statistics, won and lost counts and ratings stay as they were", async () => {
    const x = start(); await x.add(test2); await x.add(season2);
    const all = async () => { const c = await cabinetOf(x.guild, "Bay Area Battalions"); return JSON.stringify([await statistics(db, x.guild, {}), await runningRanking(db, x.guild), await runningRanking(db, x.guild, "TEST"), c.won, c.lost, c.tied, c.drawn]); }, before = await all();
    await x.add(test1); await x.add(season1);
    expect(await all()).toBe(before);
    expect((await cabinetOf(x.guild, "Bay Area Battalions")).trophies).toHaveLength(2);
  });
  test("it says it has no scores wherever it is shown", async () => {
    const x = start(), c = await checkPast(db, season4, x.org), s = await load(db, x.guild, await x.add(season4));
    expect(c).toMatchObject({ structure: "No scores recorded", dates: "Finished between 17 Mar 2024 and 11 Jun 2024", results: 0, champion: "Seattle Strikers", runnerUp: null, how: "The scores aren't known", trophy: "T20, IPLxPSL edition, Season 4", table: null, bracket: null });
    expect([s.status, winnerView(s)!.champion.name, winnerView(s)!.runnerUp, winnerView(s)!.how, bracketView(s)]).toEqual(["finished", "Seattle Strikers", null, "The scores aren't known", null]);
    expect(announcement(s).facts).toEqual([["When", "Finished between 17 Mar 2024 and 11 Jun 2024"], ["Match format", "T20"], ["Results", "No scores recorded"]]);
    expect(announcement(s).groups.map(g => [g.title, g.teams.map(t => t.name)])).toEqual([["Champions", ["Seattle Strikers"]]]);
  });
  test("a date can be left out, or exact, and a runner-up can be added", async () => {
    const x = start(), none = test1.replace(/^Finished: .*\n/m, "");
    expect((await checkPast(db, none, x.org)).dates).toBe("Date not known");
    expect((await checkPast(db, test1.replace("before ", ""), x.org)).dates).toBe("31 Dec 2023");
    await x.add(none.replace("Champion: BAB", "Champion: BAB\nRunner-up: SS") + "SS | Seattle Strikers | Provoked AJ\n");
    expect(cabinetView(await cabinetOf(x.guild, "Seattle Strikers")).items).toMatchObject([{ place: 2, tournament: "Test 1", date: "Date not known", month: "Date not known" }]);
  });
  test("the full results replace it later, and it stays the same tournament", async () => {
    const x = start(), only = test1.replace("Test 1", "Test 2").replace("BAB", "SS").replace("BAB | Bay Area Battalions | AK", "SS | Seattle Strikers | Provoked AJ"), id = await x.add(only);
    expect((await checkPast(db, test2, x.org)).warnings).toContain("This replaces the Test 2 that is here, which only has its champion, Seattle Strikers.");
    expect(await x.add(test2)).toBe(id);
    const s = await load(db, x.guild, id), c = await cabinetOf(x.guild, "Seattle Strikers");
    expect([s.matches.length, s.entries.length, s.past!.champion, s.finishedAt]).toEqual([13, 8, undefined, Date.parse("2024-01-21T12:00:00Z")]);
    expect([c.trophies.length, c.tournaments, c.won]).toEqual([1, 1, 4]);
    expect(await runningRanking(db, x.guild)).toHaveLength(8);
    expect((await rows("SELECT what FROM history WHERE tournament_id = ? ORDER BY id", id)).map(r => r.what)).toEqual(["past tournament added", "trophy awarded", "past tournament replaced", "trophy awarded"]);
    await expect(x.add(test2)).rejects.toThrow(/already a tournament called Test 2/);
  });
  test("a wrong champion is put right the same way", async () => {
    const x = start(); await x.add(test1);
    await x.add(test1.replaceAll("BAB", "SS").replace("Bay Area Battalions | AK", "Seattle Strikers | Provoked AJ"));
    expect((await ranking(db, x.guild)).map(c => [c.name, c.trophies.length])).toEqual([["Seattle Strikers", 1]]);
  });
  test("its season and trophy can change, and nothing can be made from it", async () => {
    const x = start(), id = await x.add(test1);
    expect(describeSettings(await load(db, x.guild, id)).map(q => q.key)).toEqual(["ranked", "trophy", "season"]);
    await updateSettings(db, id, { season: 7 }, x.org);
    expect((await cabinetOf(x.guild, "Bay Area Battalions")).trophies).toMatchObject([{ season: 7 }]);
    await expect(generateFixtures(db, id, x.org, seeded(1))).rejects.toThrow(/can't be regenerated/);
    await expect(copyTournament(db, id, "Copy", x.org)).rejects.toThrow(/only its champion/);
  });
  test("what doesn't fit is refused", async () => {
    const { org } = start(), check = (t: string) => checkPast(db, t, org);
    await expect(check(test1.replace("Champion: BAB", "Champion: XX"))).rejects.toThrow(/Champion: use a name from the Teams list/);
    await expect(check(test1.replace("Champion: BAB", "Champion: BAB\nRunner-up: BAB"))).rejects.toThrow(/runner-up can't be the champion/i);
    await expect(check(test1.replace("Champion: BAB", "Champion: BAB\nStructure: Knockout"))).rejects.toThrow(/leave out the Champion line/);
    await expect(check(test2.replace("Format: Test", "Format: Test\nChampion: SS"))).rejects.toThrow(/leave out the Champion line/);
    await expect(check(test1.replace("before 2023-12-31", "around 2023"))).rejects.toThrow(/before 2023-10-02/);
    await expect(check(test1.replace("before 2023-12-31", "between 2024-01-02 and 2024-01-01"))).rejects.toThrow(/two dates/);
    await expect(check(season2.replace("Finished: 2023-10-02", "Finished: before 2023-10-02"))).rejects.toThrow(/Started/);
  });
});

describe("some scores are missing", () => {
  test("the second IPLxPSL edition, with its title in Karachi's usual cabinet", async () => {
    const x = start(), s = await load(db, x.guild, await x.add(ipl2));
    expect(s.matches.map(m => `${matchLabel(s, m)}: ${resultText(s, m, m.result)}`).sort()).toEqual([
      "Final: Karachi Karazies won by 75 runs (Karachi Karazies 122 all out (13.4), Punjab Stars 47 all out (8))",
      "Quarter-final 1: Karachi Karazies won by 5 wickets (Coventry Crusaders 82 all out, Karachi Karazies 85/5 (10.2))",
      "Quarter-final 2: Bay Area Battalions won by 29 runs (Bay Area Battalions 99 all out, Houston Hitters 70 all out)",
      "Quarter-final 3: Punjab Stars won by walkover",
      "Quarter-final 4: Rajasthan Raptors won by 1 wicket (Mumbai Mahayoddhas 86/7 (20), Rajasthan Raptors 89/9 (13.2))",
      "Semi-final 1: Karachi Karazies won, score not known",
      "Semi-final 2: Punjab Stars won, score not known"]);
    expect((await cabinetOf(x.guild, "Karachi Karazies"))).toMatchObject({ won: 3, lost: 0, trophies: [{ kind: "IPL", season: null, player: "Zoogoker" }] });
    expect((await cabinetOf(x.guild, "Punjab Stars"))).toMatchObject({ won: 2, lost: 1, runnerUps: [{ kind: "IPL" }] });
    expect(s.past!.notes.slice(-2)).toEqual(["Semi-final 1 and Semi-final 2: only the winner is known.", "Not all the overs are known in Quarter-final 1 and Quarter-final 2."]);
  });
  test("figures nobody knows stay out of the statistics", async () => {
    const x = start(); await x.add(ipl2);
    const all = await statistics(db, x.guild, {}), innings = all.averages.reduce((n, a) => n + a.first.innings + a.second.innings, 0);
    expect(innings).toBe(8);
    expect(all.lowest.map(l => l.score)).toEqual(["47 all out (8)", "70 all out", "82 all out", "86/7 (20)", "99 all out"]);
    expect((await runningRanking(db, x.guild)).every(r => r.rating > 0 && r.rating <= 100)).toBe(true);
  });
  test("the score of a match can be filled in later", async () => {
    const x = start(), id = await x.add(ipl2), s = await load(db, x.guild, id), m = s.matches.find(m => m.result?.unscored)!, side = seedName(s, m.home) === "Karachi Karazies" || seedName(s, m.home) === "Punjab Stars" ? "home" as const : "away" as const;
    const won = [{ runs: 90, wickets: 4, balls: 60 }], lost = [{ runs: 89, wickets: 10, balls: 80 }];
    await submit(db, m.id, { kind: "played", score: { battedFirst: side === "home" ? "away" : "home", home: side === "home" ? won : lost, away: side === "home" ? lost : won } }, x.org, seeded(1));
    const now = await load(db, x.guild, id);
    expect(now.matches.filter(m => m.result?.unscored)).toHaveLength(1);
    expect(now.status).toBe("finished");
  });
  test("what doesn't fit is refused", async () => {
    const { org } = start(), check = (t: string) => checkPast(db, t, org);
    await expect(check(ipl2.replace("| WON KK", "| WON CSK"))).rejects.toThrow(/wasn't in it/);
    await expect(check(ipl2.replace("5 | KK | DC", "5 | KK 100/2 (20) | DC"))).rejects.toThrow(/no scores/);
    await expect(check(ipl2.replace("GT 86/7 (20)", "GT 86/7 (?)"))).rejects.toThrow(/overs are missing/);
  });
});
