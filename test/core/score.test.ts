import { describe, expect, test } from "vitest";
import { RuleError, oversOf, type Innings, type Score, type Side } from "../../src/core/model.ts";
import { formatInnings, knockoutWinner, limitedResult, margin, parseInnings, shortenedResult, testResult } from "../../src/core/score.ts";

const T = (s: string) => parseInnings(s, "TEST");
const t20 = (first: string, second: string, battedFirst: Side = "home"): Score => {
  const a = [parseInnings(first, "T20")], b = [parseInnings(second, "T20")];
  return battedFirst === "home" ? { home: a, away: b, battedFirst } : { home: b, away: a, battedFirst };
};
const tests = (home: string[], away: string[], more: Partial<Score> = {}): Score =>
  ({ home: home.map(T), away: away.map(T), battedFirst: "home", ...more });

test("overs per format", () => {
  expect([oversOf("T10"), oversOf("T20"), oversOf("FORTY"), oversOf("TEST")]).toEqual([10, 20, 40, null]);
});

describe("reading an innings", () => {
  test.each(["180/5 (20)", "180-5 (20)", "180/5 20", " 180 / 5 (20.0) ", "180/5 (20 overs)"])("reads %s", t =>
    expect(parseInnings(t, "T20")).toEqual({ runs: 180, wickets: 5, balls: 120 }));
  test.each(["150 (18.3)", "150 all out 18.3", "150/10 (18.3)", "150 All Out (18.3)"])("all out: %s", t =>
    expect(parseInnings(t, "T20")).toEqual({ runs: 150, wickets: 10, balls: 111 }));
  test("declared", () =>
    expect(parseInnings("402/6d", "TEST")).toEqual({ runs: 402, wickets: 6, balls: null, declared: true }));
  test("a Test innings may include overs", () =>
    expect(parseInnings("402/6 dec (110.2)", "TEST")).toEqual({ runs: 402, wickets: 6, balls: 662, declared: true }));
  test.each(["180/11 (20)", "180/5 (18.6)", "180/5 (20.1)", "180/5", "-4/2 (3)", "hello", "", "15020", "180/520", "180/5d (20)"])(
    "rejects %s", t => expect(() => parseInnings(t, "T20")).toThrow(RuleError));
  test("an all-out side cannot declare", () => expect(() => T("300/10d")).toThrow(RuleError));
  test("the message shows the expected form", () => expect(() => parseInnings("hello", "T20")).toThrow(/180\/5 \(20\)/));
  test.each([["180/5 (20)", "180/5 (20)"], ["150 (18.3)", "150 all out (18.3)"]])("writes %s as %s", (i, o) =>
    expect(formatInnings(parseInnings(i, "T20"))).toBe(o));
  test("writes a declaration", () => expect(formatInnings(T("402/6d"))).toBe("402/6d"));
});

describe("limited overs", () => {
  test("defending a total", () => {
    const r = limitedResult(t20("180/5 (20)", "150 (18.3)"), "T20", false);
    expect([r.outcome, margin(r)]).toEqual(["home", "by 30 runs"]);
  });
  test("chasing a total", () => {
    const r = limitedResult(t20("150/8 (20)", "151/5 (19.1)"), "T20", false);
    expect([r.outcome, margin(r)]).toEqual(["away", "by 5 wickets"]);
  });
  test("the away side can bat first", () => {
    const r = limitedResult(t20("180/5 (20)", "179/9 (20)", "away"), "T20", false);
    expect([r.outcome, margin(r)]).toEqual(["away", "by 1 run"]);
  });
  test.each([
    ["an unfinished first innings", "95/4 (15)", "96/2 (10)"],
    ["a losing chase that stopped early", "180/5 (20)", "100/3 (15)"],
    ["level scores with the chase unfinished", "180/5 (20)", "180/3 (19)"],
  ])("%s mentions a shortened match", (_, a, b) =>
    expect(() => limitedResult(t20(a, b), "T20", false)).toThrow(/shortened match/));
  test("a side that is all out cannot have chased the total", () =>
    expect(() => limitedResult(t20("150/8 (20)", "151 (19)"), "T20", false)).toThrow(RuleError));
  test("a chase ends within one hit of the target", () => {
    expect(limitedResult(t20("100/9 (20)", "107/3 (15)"), "T20", false).outcome).toBe("away");
    expect(() => limitedResult(t20("100/9 (20)", "250/3 (20)"), "T20", false)).toThrow(/batted first/);
  });
  test("a group tie stands", () => {
    const r = limitedResult(t20("150/8 (20)", "150/9 (20)"), "T20", false);
    expect([r.outcome, margin(r), knockoutWinner(r)]).toEqual(["tie", "tied", null]);
  });
  test("a knockout tie needs a Super Over winner", () => {
    const s = t20("150/8 (20)", "150/9 (20)");
    expect(() => limitedResult(s, "T20", true)).toThrow(/Super Over/);
    const r = limitedResult(s, "T20", true, "away");
    expect([r.outcome, knockoutWinner(r), margin(r)]).toEqual(["tie", "away", "in a Super Over"]);
  });
  test("a shortened match takes the winner given", () => {
    const r = shortenedResult(t20("180/5 (20)", "120/3 (12)"), "away");
    expect(r).toMatchObject({ outcome: "away", shortened: true });
    expect([knockoutWinner(r), margin(r)]).toEqual(["away", "in a shortened match"]);
  });
  test("a walkover has a winner and no score", () =>
    expect([knockoutWinner({ outcome: "home", walkover: true }), margin({ outcome: "home", walkover: true })]).toEqual(["home", "by walkover"]));
  test("no result has no winner until someone is put through", () => {
    expect(knockoutWinner({ outcome: "none" })).toBeNull();
    expect(knockoutWinner({ outcome: "none", through: "away" })).toBe("away");
  });
});

describe("Tests", () => {
  test("win by runs", () => expect(margin(testResult(tests(["300", "200/5d"], ["250", "180"]), "home"))).toBe("by 70 runs"));
  test("win by wickets", () => expect(margin(testResult(tests(["300", "200"], ["250", "251/6"]), "away"))).toBe("by 4 wickets"));
  test("win by an innings", () => expect(margin(testResult(tests(["500/6d"], ["200", "250"]), "home"))).toBe("by an innings and 50 runs"));
  test("following on and still winning", () =>
    expect(margin(testResult(tests(["400", "100"], ["150", "360"], { followOn: true }), "away"))).toBe("by 10 runs"));
  test("a follow-on is worked out from the scores", () => {
    const chased = testResult(tests(["500", "101/3"], ["200", "400"]), "home"), defended = testResult(tests(["500", "90"], ["200", "400"]), "away");
    expect([margin(chased), margin(defended)]).toEqual(["by 7 wickets", "by 10 runs"]);
    expect(testResult(tests(["500", "50/2"], ["200", "400"]), "draw").outcome).toBe("draw");
  });
  test("a wrong result after a follow-on is named as that", () => expect(() => testResult(tests(["500", "101/3"], ["200", "400"]), "away")).toThrow(/different winner/));
  test("a small first-innings lead can't be a follow-on", () => expect(() => testResult(tests(["300", "101/3"], ["280", "120"]), "home")).toThrow(/declaration/));
  test("a chase can't run far past the target", () => expect(() => testResult(tests(["300", "200"], ["250", "300/6"]), "away")).toThrow(/batted first/));
  test("tie", () => expect(testResult(tests(["300", "200"], ["250", "250"]), "tie").outcome).toBe("tie"));
  test("draw", () => expect(testResult(tests(["400/8d", "200/3d"], ["350", "150/6"]), "draw").outcome).toBe("draw"));
  test.each<[string, Score, "home" | "away" | "tie" | "draw"]>([
    ["a win for the side with fewer runs", tests(["300", "200"], ["250", "180"]), "away"],
    ["a win before the last innings is over", tests(["300", "200"], ["250", "100/6"]), "home"],
    ["a tie on unequal totals", tests(["300", "200"], ["250", "240"]), "tie"],
    ["a tie after one innings each", tests(["300"], ["300"]), "tie"],
    ["a draw when a side has won", tests(["300", "200"], ["250", "180"]), "draw"],
    ["an innings left open without a declaration", tests(["400/8", "200/3d"], ["350", "150/6"]), "draw"],
    ["a side batting twice before the other bats", tests(["300", "200"], []), "draw"],
    ["a follow-on with no second innings", tests(["300", "200"], ["250"], { followOn: true }), "draw"],
    ["three innings for one side", tests(["300", "200", "100"], ["250", "180"]), "home"],
    ["no innings at all", tests([], []), "draw"],
  ])("rejects %s", (_, s, c) => expect(() => testResult(s, c)).toThrow(RuleError));
  test("a drawn knockout goes to the first-innings leader", () => {
    expect(knockoutWinner(testResult(tests(["400/8d", "200/3d"], ["350", "150/6"]), "draw"))).toBe("home");
    expect(knockoutWinner(testResult(tests(["350", "200/3d"], ["350", "150/6"]), "draw"))).toBeNull();
  });
  test("an organizer's choice beats the first-innings lead", () =>
    expect(knockoutWinner({ ...testResult(tests(["400/8d"], ["350"]), "draw"), through: "away" })).toBe("away"));
});
