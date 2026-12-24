import { describe, expect, test } from "vitest";
import { statsView } from "../../src/cards/views.ts";
import { ranking } from "../../src/services/cabinet.ts";
import { addPast } from "../../src/services/past.ts";
import { runningRanking } from "../../src/services/ranking.ts";
import { updateSettings } from "../../src/services/setup.ts";
import { statistics } from "../../src/services/stats.ts";
import { linkStumps, stumpsTournaments } from "../../src/services/stumps-links.ts";
import { db, newGuild, organizer } from "../helpers.ts";
import { season2, season3 } from "../past.ts";

async function setup() {
  await db.batch(["stumps_games", "stumps_links"].map(t => db.prepare(`DELETE FROM ${t}`)));
  const guild = newGuild(), org = organizer(guild), two = await addPast(db, season2, org), three = await addPast(db, season3, org);
  await db.prepare("INSERT INTO team_aliases (guild, key, team_id) SELECT guild, 'karachi krazy kualas', id FROM teams WHERE guild = ? AND name = 'Karachi Karazies'").bind(guild).run();
  return { guild, org, two, three, ranked: () => statistics(db, guild, {}), overall: (more = {}) => statistics(db, guild, { overall: true, stumps: true, ...more }) };
}
type Inn = [team: string, against: string, runs: number, wickets: number, balls: number];
const game = (id: string, tournament: string | null, matchFormat: string, matchResult: string | null, innings: Inn[], status = "completed") => db.prepare("INSERT INTO stumps_games (id, summary, tournament, status, played_at, card) VALUES (?, 's', ?, ?, 1, ?)")
  .bind(id, tournament, status, JSON.stringify({ matchFormat, matchResult, innings: innings.map(([battingTeamName, bowlingTeamName, teamScore, wickets, totalBalls], i) => ({ inningsNo: i + 1, battingTeamName, bowlingTeamName, teamScore, wickets, totalBalls })) })).run();
const total = (s: Awaited<ReturnType<typeof statistics>>, team: string) => { const a = s.averages.find(x => x.team.name === team); return a ? a.first.innings + a.second.innings : 0; };
const KK = "KARACHI KRAZY KUALAS", PS = "Punjab Stars";

describe("games only in Stumps", () => {
  test("count in overall stats, and never in ranked ones", async () => {
    const x = await setup(), before = await x.ranked(), same = await x.overall();
    expect({ ...same, scope: {} }).toEqual({ ...before, scope: {} });
    await game("a", "Kiran Series", "t20", `${KK} won by 2 wickets`, [[PS, KK, 999, 10, 57], [KK, PS, 1000, 8, 45]]);
    await game("b", null, "t20", "PUNJAB STARS won by 8 wickets", [[KK, PS, 1, 10, 50], [PS, KK, 2, 2, 19]]);
    const after = await x.overall();
    expect(await x.ranked()).toEqual(before);
    expect(after.highest.slice(0, 2)).toMatchObject([{ runs: 1000, team: { name: "Karachi Karazies" }, against: PS, tournament: "Kiran Series", format: "T20" }, { runs: 999 }]);
    expect(after.lowest[0]).toMatchObject({ runs: 1, score: "1 all out (8.2)", tournament: "Friendly" });
    expect(total(after, "Karachi Karazies")).toBe(total(before, "Karachi Karazies") + 2);
    const chase = (s: typeof after) => s.chases.find(c => c.team.name === "Karachi Karazies")!;
    expect([chase(after).chasing.won - chase(before).chasing.won, chase(after).defending.of - chase(before).defending.of, chase(after).defending.won - chase(before).defending.won]).toEqual([1, 1, 0]);
  });
  test("unfinished ones, abandoned ones and Super Overs don't distort it", async () => {
    const x = await setup(), before = await x.overall();
    await game("live", "S", "t20", null, [[PS, KK, 999, 1, 9]], "in_progress");
    await game("odd", "S", "hundred_ball", "PUNJAB STARS won by 1 run", [[PS, KK, 999, 1, 9], [KK, PS, 998, 1, 9]]);
    expect(await x.overall()).toEqual(before);
    await game("super", "S", "t20", "PUNJAB STARS won the Super Over", [[PS, KK, 100, 10, 90], [KK, PS, 100, 10, 90], [KK, PS, 1, 2, 6], [PS, KK, 2, 0, 1]]);
    await game("rain", "S", "t20", "Match Abandoned", [[PS, KK, 3, 10, 9]]);
    const s = await x.overall();
    expect(s.lowest).toEqual(before.lowest);
    expect(total(s, PS)).toBe(total(before, PS) + 1);
  });
  test("a Test counts as one, and a long game as 40 overs", async () => {
    const x = await setup();
    await game("t", "Tests", "test", "PUNJAB STARS won by 17 runs", [[KK, PS, 46, 10, 90], [PS, KK, 84, 10, 100], [KK, PS, 41, 10, 80], [PS, KK, 20, 10, 60]]);
    await game("f", "Long", "t20", "PUNJAB STARS won by 7 wickets", [[KK, PS, 200, 9, 240], [PS, KK, 201, 3, 200]]);
    await game("g", "Super 40 Season 9", "t20", "PUNJAB STARS won by 7 wickets", [[KK, PS, 60, 10, 80], [PS, KK, 61, 3, 50]]);
    expect((await x.overall({ format: "TEST" })).highest).toHaveLength(4);
    expect((await x.overall({ format: "TEST" })).averages.map(a => [a.team.name, a.first.average, a.second.average])).toEqual([["Karachi Karazies", 46, null], [PS, null, 84]]);
    expect((await x.overall({ format: "FORTY" })).highest.map(h => h.runs)).toEqual([201, 200, 61, 60]);
  });
  test("a team that isn't in the bot keeps its own name", async () => {
    const x = await setup();
    await game("a", "S", "t20", "GUESTS won by 1 run", [["Guests", "Visitors", 900, 10, 100], ["Visitors", "Guests", 899, 10, 100]]);
    const s = await x.overall();
    expect(s.highest.slice(0, 2).map(h => [h.team.name, h.against])).toEqual([["Guests", "Visitors"], ["Visitors", "Guests"]]);
    expect([total(s, "Guests"), total(s, "Visitors")]).toEqual([1, 1]);
  });
  test("a tournament the bot has is never counted twice: by its name, or once it's linked", async () => {
    const x = await setup(), before = await x.overall(), name = (await db.prepare("SELECT name FROM tournaments WHERE id = ?").bind(x.two).first<string>("name"))!;
    await game("a", name.toUpperCase(), "t20", null, [[PS, KK, 999, 10, 57]]);
    expect(await x.overall()).toEqual(before);
    await game("b", "T20 S3", "t20", null, [[PS, KK, 999, 10, 57]]);
    expect((await x.overall()).highest[0]!.runs).toBe(999);
    await linkStumps(db, "T20 S3", x.three, x.org);
    expect(await x.overall()).toEqual(before);
    expect(await stumpsTournaments(db, x.guild)).toEqual([{ name: name.toUpperCase(), games: 1, tournament: x.two, fixed: true }, { name: "T20 S3", games: 1, tournament: x.three, fixed: false }]);
    await linkStumps(db, "T20 S3", null, x.org);
    expect((await x.overall()).highest[0]!.runs).toBe(999);
    await expect(linkStumps(db, "Nope", x.three, x.org)).rejects.toThrow(/couldn't find/);
    await expect(linkStumps(db, "T20 S3", 999999, x.org)).rejects.toThrow(/couldn't find/);
    await expect(linkStumps(db, "T20 S3", x.three, { ...x.org, organizer: false })).rejects.toThrow(/organizer/);
  });
});
test("a non-ranked tournament keeps its own stats, and counts for no trophy, ranking or ranked stats until it's ranked again", async () => {
  const x = await setup(), stats = await x.ranked(), rank = await runningRanking(db, x.guild), cups = await ranking(db, x.guild), own = await statistics(db, x.guild, { tournament: x.three });
  await updateSettings(db, x.three, { ranked: false }, x.org);
  expect(await statistics(db, x.guild, { tournament: x.three })).toEqual(own);
  expect((await x.ranked()).highest).toEqual((await statistics(db, x.guild, { tournament: x.two })).highest);
  expect({ ...(await x.overall()), scope: {} }).toEqual({ ...stats, scope: {} });
  expect((await ranking(db, x.guild)).reduce((n, c) => n + c.trophies.length, 0)).toBe(1);
  expect((await runningRanking(db, x.guild)).every(r => r.of === 1)).toBe(true);
  const won = (all: typeof cups) => all.reduce((n, c) => n + c.won, 0);
  expect(won(await ranking(db, x.guild))).toBeLessThan(won(cups));
  await updateSettings(db, x.three, { ranked: true }, x.org);
  expect([await x.ranked(), await runningRanking(db, x.guild), await ranking(db, x.guild)]).toEqual([stats, rank, cups]);
});
test("the card says which it is", async () => {
  const x = await setup();
  expect([statsView(await x.ranked(), null), statsView(await x.overall(), null), statsView(await x.overall({ format: "T20" }), null), statsView(await statistics(db, x.guild, { tournament: x.two }), "Two")].map(v => v.head.title)).toEqual(["Ranked statistics", "Overall statistics", "Overall T20 statistics", "Statistics"]);
});
