import { describe, expect, test } from "vitest";
import { RuleError, type Structure } from "../../src/core/model.ts";
import { changedLocks, defaultSettings, validate, type Settings } from "../../src/core/settings.ts";

const base = defaultSettings("T20");
const check = (change: Partial<Settings>, structure: Structure = "RR", teams = 8) => () => validate({ ...base, ...change }, structure, "T20", teams);

test("defaults", () => {
  expect(base).toEqual({ double: false, playoffTeams: 4, groupCount: null, qualifiers: 2, randomDraw: true, thirdPlace: false,
    points: { win: 2, tie: 1, draw: 0, noResult: 1, loss: 0 }, opponentConfirms: true, unconfirmedHours: 24, autoConfirm: false,
    broadcastResults: false, conditions: true, regions: [], noSmall: false, conditionsLocked: false,
    playoffs: "semis", finalGames: 1, secondTeams: 6, secondDouble: false, secondQualifier: false, carry: "none", leagueSuperOver: false });
  expect(defaultSettings("TEST").points.win).toBe(12);
});

describe("team counts", () => {
  test.each<[Structure, number]>([["RR", 2], ["KO", 2], ["RR_PLAYOFFS", 4], ["GROUPS_KO", 6], ["TWO_RR", 7]])("%s needs at least %i and at most 16", (s, min) => {
    for (let n = min; n <= 16; n++) expect(check({}, s, n)).not.toThrow();
    expect(check({}, s, min - 1)).toThrow(RuleError);
    expect(check({}, s, 17)).toThrow(RuleError);
  });
});

describe("limits", () => {
  const p = base.points;
  test.each<[string, Partial<Settings>, Structure, number]>([
    ["2 playoff teams", { playoffTeams: 2 }, "RR_PLAYOFFS", 8], ["8 playoff teams of 8", { playoffTeams: 8 }, "RR_PLAYOFFS", 8],
    ["2 groups", { groupCount: 2 }, "GROUPS_KO", 6], ["5 groups of 3", { groupCount: 5 }, "GROUPS_KO", 15],
    ["1 qualifier", { qualifiers: 1 }, "GROUPS_KO", 8], ["4 qualifiers from 5", { qualifiers: 4, groupCount: 2 }, "GROUPS_KO", 10],
    ["1 hour", { unconfirmedHours: 1 }, "RR", 8], ["72 hours", { unconfirmedHours: 72 }, "RR", 8],
    ["points of 0 and 100", { points: { win: 100, tie: 99, draw: 0, noResult: 0, loss: 0 } }, "RR", 8],
    ["IPL playoffs", { playoffs: "ipl" }, "RR_PLAYOFFS", 4], ["step-by-step playoffs", { playoffs: "steps" }, "TWO_RR", 8], ["five-team playoffs", { playoffs: "five", playoffTeams: 5 }, "RR_PLAYOFFS", 5],
    ["a best-of-three final", { finalGames: 3 }, "KO", 2], ["a second stage of 4", { secondTeams: 4 }, "TWO_RR", 5],
    ["third place after semi-finals", { thirdPlace: true }, "KO", 4],
  ])("accepts %s", (_, s, structure, n) => expect(check(s, structure, n)).not.toThrow());
  test.each<[string, Partial<Settings>, Structure, number]>([
    ["1 playoff team", { playoffTeams: 1 }, "RR_PLAYOFFS", 8], ["3 playoff teams", { playoffTeams: 3 }, "RR_PLAYOFFS", 8],
    ["16 playoff teams", { playoffTeams: 16 }, "RR_PLAYOFFS", 16], ["8 playoff teams of 6", { playoffTeams: 8 }, "RR_PLAYOFFS", 6],
    ["1 group", { groupCount: 1 }, "GROUPS_KO", 8], ["6 groups", { groupCount: 6 }, "GROUPS_KO", 16],
    ["3 groups of 8 teams", { groupCount: 3 }, "GROUPS_KO", 8],
    ["0 qualifiers", { qualifiers: 0 }, "GROUPS_KO", 8], ["5 qualifiers", { qualifiers: 5, groupCount: 2 }, "GROUPS_KO", 16],
    ["everyone qualifying", { qualifiers: 3, groupCount: 2 }, "GROUPS_KO", 6],
    ["0 hours", { unconfirmedHours: 0 }, "RR", 8], ["73 hours", { unconfirmedHours: 73 }, "RR", 8],
    ["points over 100", { points: { ...p, win: 101 } }, "RR", 8], ["negative points", { points: { ...p, loss: -1 } }, "RR", 8],
    ["half points", { points: { ...p, tie: 0.5 } }, "RR", 8], ["a tie worth as much as a win", { points: { ...p, tie: 2 } }, "RR", 8],
    ["IPL playoffs for 2", { playoffs: "ipl", playoffTeams: 2 }, "RR_PLAYOFFS", 8], ["IPL playoffs with a third-place match", { playoffs: "ipl", thirdPlace: true }, "RR_PLAYOFFS", 8],
    ["five-team playoffs for 4", { playoffs: "five" }, "RR_PLAYOFFS", 8], ["semi-finals for 5", { playoffTeams: 5 }, "RR_PLAYOFFS", 8], ["five-team playoffs of 4", { playoffs: "five", playoffTeams: 5 }, "RR_PLAYOFFS", 4],
    ["unknown playoffs", { playoffs: "x" as "ipl" }, "RR_PLAYOFFS", 8], ["a best-of-two final", { finalGames: 2 }, "KO", 8],
    ["everyone in the second stage", { secondTeams: 8 }, "TWO_RR", 8], ["more playoff teams than the second stage has", { secondTeams: 6, playoffTeams: 8 }, "TWO_RR", 9],
    ["third place with only a final", { thirdPlace: true, playoffTeams: 2 }, "RR_PLAYOFFS", 8],
    ["third place with three teams", { thirdPlace: true }, "KO", 3],
  ])("rejects %s", (_, s, structure, n) => expect(check(s, structure, n)).toThrow(RuleError));
  test("settings for another structure don't matter", () => expect(check({ playoffTeams: 8 }, "RR", 6)).not.toThrow());
});

test("which changes are locked by fixtures and by results", () => {
  expect(changedLocks(base, { ...base })).toEqual(new Set());
  for (const c of [{ double: true }, { playoffTeams: 2 }, { groupCount: 2 }, { qualifiers: 1 }, { randomDraw: false }, { thirdPlace: true },
    { playoffs: "ipl" as const }, { finalGames: 3 }, { secondTeams: 5 }, { secondDouble: true }, { secondQualifier: true }, { carry: "all" as const }])
    expect(changedLocks(base, { ...base, ...c })).toEqual(new Set(["fixtures"]));
  expect(changedLocks(base, { ...base, points: { ...base.points, win: 3 } })).toEqual(new Set(["points"]));
  expect(changedLocks(base, { ...base, leagueSuperOver: true })).toEqual(new Set(["points"]));
  expect(changedLocks(base, { ...base, points: { ...base.points } })).toEqual(new Set());
  for (const c of [{ opponentConfirms: false }, { unconfirmedHours: 5 }, { autoConfirm: true }, { broadcastResults: true }, { regions: ["England"] }, { noSmall: true }, { conditions: false }])
    expect(changedLocks(base, { ...base, ...c })).toEqual(new Set());
});
