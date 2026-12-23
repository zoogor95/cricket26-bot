import { describe, expect, test } from "vitest";
import type { Format, Result } from "../../src/core/model.ts";
import { roundRobin } from "../../src/core/schedule.ts";
import { limitedResult, parseInnings, testResult } from "../../src/core/score.ts";
import { defaultPoints, rankAcrossGroups, table, type Played } from "../../src/core/standings.ts";

const T20 = defaultPoints("T20"), TEST = defaultPoints("TEST");
/** The home side bats first. */
const game = (home: number, away: number, h: string, a: string): Played => ({ home, away,
  result: limitedResult({ home: [parseInnings(h, "T20")], away: [parseInnings(a, "T20")], battedFirst: "home" }, "T20", false) });
const plain = (home: number, away: number, result: Result): Played => ({ home, away, result });
const rank = (teams: number[], played: Played[], f: Format = "T20", manual?: number[]) =>
  table(teams, played, f, f === "TEST" ? TEST : T20, manual);
const row = (teams: number[], played: Played[], id: number) => rank(teams, played).find(r => r.team === id)!;

test("points by format", () => {
  expect(T20).toEqual({ win: 2, tie: 1, draw: 0, noResult: 1, loss: 0 });
  expect(TEST).toEqual({ win: 12, tie: 6, draw: 4, noResult: 4, loss: 0 });
});

describe("net run rate", () => {
  test("an all-out side counts its full overs", () => {
    const g = [game(1, 2, "180/5 (20)", "150 all out (18.3)")];
    expect(row([1, 2], g, 1).nrr).toBeCloseTo(1.5, 10);
    expect(row([1, 2], g, 2).nrr).toBeCloseTo(-1.5, 10);
  });
  test("a successful chase counts the overs it used", () =>
    expect(row([1, 2], [game(1, 2, "150/8 (20)", "151/3 (15)")], 2).nrr).toBeCloseTo(151 / 15 - 150 / 20, 10));
  test("it adds up runs and overs, not match rates", () =>
    expect(row([1, 2, 3], [game(1, 2, "200/5 (20)", "100/9 (20)"), game(3, 1, "100/9 (20)", "101/0 (10)")], 1).nrr)
      .toBeCloseTo(301 / 30 - 200 / 40, 10));
  test.each<[string, Result]>([
    ["a walkover", { outcome: "home", walkover: true }],
    ["a shortened match", { outcome: "home", shortened: true, score: game(1, 2, "180/5 (20)", "100/9 (20)").result.score! }],
  ])("%s gives points and leaves it alone", (_, r) =>
    expect(row([1, 2], [plain(1, 2, r)], 1)).toMatchObject({ played: 1, won: 1, points: 2, nrr: 0 }));
  test("a no result gives a point each and leaves it alone", () =>
    expect(row([1, 2], [plain(1, 2, { outcome: "none" })], 2)).toMatchObject({ played: 1, noResult: 1, points: 1, nrr: 0 }));
});

describe("limited-overs order", () => {
  const w = (home: number, away: number): Played => plain(home, away, { outcome: "home", walkover: true });
  const none = (home: number, away: number): Played => plain(home, away, { outcome: "none" });
  test("points, then net run rate", () =>
    expect(rank([1, 2, 3, 4], [game(1, 2, "160/5 (20)", "150/9 (20)"), game(3, 4, "200/5 (20)", "100/9 (20)")]).map(r => r.team))
      .toEqual([3, 1, 2, 4]));
  test("then wins", () => {
    const rows = rank([1, 2, 3, 4], [none(1, 3), none(1, 4), w(2, 3), w(4, 2)]);
    expect(rows.filter(r => r.points === 2).map(r => r.team).slice(0, 1)).toEqual([2]);
  });
  test("then head-to-head between exactly two", () => {
    // 1 and 2 each win once with no run rate; 2 beat 1
    const rows = rank([1, 2, 3, 4], [w(2, 1), w(1, 3), w(4, 2), w(4, 3)]);
    expect(rows.map(r => [r.team, r.level])).toEqual([[4, false], [2, false], [1, false], [3, false]]);
  });
  test("three level teams stay level until the organizer orders them", () => {
    const cycle = [w(1, 2), w(2, 3), w(3, 1)];
    expect(rank([1, 2, 3], cycle).map(r => r.level)).toEqual([true, true, true]);
    expect(rank([1, 2, 3], cycle, "T20", [3, 1, 2]).map(r => [r.team, r.level])).toEqual([[3, false], [1, false], [2, false]]);
  });
  test("two that split their games stay level", () =>
    expect(rank([1, 2], [w(1, 2), w(2, 1)]).map(r => r.level)).toEqual([true, true]));
});

describe("Test order", () => {
  const T = (s: string) => parseInnings(s, "TEST");
  const match = (home: number, away: number, h: string[], a: string[], o: "home" | "away" | "draw") =>
    plain(home, away, testResult({ home: h.map(T), away: a.map(T), battedFirst: "home" }, o));
  test("wins come before the runs ratio", () => {
    const pts = { win: 8, tie: 4, draw: 4, noResult: 4, loss: 0 };
    const rows = table([1, 2, 3], [
      match(1, 2, ["600/2d"], ["100", "100"], "home"), match(3, 1, ["200", "200"], ["150", "150"], "home"),
      match(2, 3, ["300/2d"], ["100/1"], "draw"), match(3, 2, ["100/9d"], ["90/9"], "draw")], "TEST", pts);
    expect(rows.map(r => [r.team, r.points, r.won])).toEqual([[3, 16, 1], [1, 8, 1], [2, 8, 0]]);
  });
  test("then the runs ratio", () => {
    const rows = rank([1, 2, 3, 4], [match(1, 2, ["300", "200"], ["250", "240"], "home"), match(3, 4, ["300", "200"], ["100", "100"], "home")], "TEST");
    expect(rows.map(r => r.team)).toEqual([3, 1, 2, 4]);
    expect(rows[0]!.ratio).toBeCloseTo(500 / 20 / (200 / 20), 10);
  });
  test("no wickets counts as one", () =>
    expect(rank([1, 2], [match(1, 2, ["300/0d"], ["100/5"], "draw")], "TEST")[0]).toMatchObject({ team: 1, ratio: 300 / (100 / 5) }));
  test("level Tests need the organizer when they drew", () => {
    const g = [match(1, 2, ["300/5d"], ["300/5"], "draw")];
    expect(rank([1, 2], g, "TEST").every(r => r.level)).toBe(true);
    expect(rank([1, 2], g, "TEST", [2, 1]).map(r => r.team)).toEqual([2, 1]);
  });
});

test("teams from different-sized groups are ranked by points per match", () => {
  const small = rank([1, 2, 3], [game(1, 2, "160/5 (20)", "150/9 (20)"), game(1, 3, "160/5 (20)", "150/9 (20)")])[0]!; // 4 from 2
  const big = rank([4, 5, 6, 7], [game(4, 5, "200/5 (20)", "100/9 (20)"), game(4, 6, "200/5 (20)", "100/9 (20)"), game(7, 4, "160/5 (20)", "150/9 (20)")])[0]!; // 4 from 3
  expect(rankAcrossGroups([big, small], "T20").map(r => r.team)).toEqual([1, 4]);
});

test("a full 16-team double round robin adds up", () => {
  const teams = Array.from({ length: 16 }, (_, i) => i + 1);
  const played = roundRobin(teams, true).flat().map(([h, a], i) => game(h, a, `${150 + ((h * 7 + i) % 40)}/5 (20)`, `${100 + ((a * 5 + i) % 45)}/9 (20)`));
  const rows = rank(teams, played);
  expect(rows).toHaveLength(16);
  expect(rows.every(r => r.played === 30 && r.won + r.lost + r.tied === 30)).toBe(true);
  expect(rows.reduce((n, r) => n + r.points, 0)).toBe(480);
});
