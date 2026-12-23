import { describe, expect, test } from "vitest";
import type { Format, Structure } from "../../src/core/model.ts";
import { confirm, decide, dispute, rejectSubmission, reroll, rerollAll, setConditions, settleOrder, standing, submit, tables, voidResult, withdrawTeam } from "../../src/services/results.ts";
import { levelNow } from "../../src/services/progress.ts";
import { assign, updateSettings } from "../../src/services/setup.ts";
import { entryOf, load, type Actor, type State } from "../../src/services/store.ts";
import { db, newGuild, player, ready, rows, seeded, type Setup } from "../helpers.ts";
import { isKnockout, openMatches, randomInput, win } from "../play.ts";

type Ready = Awaited<ReturnType<typeof ready>>;
const at = (x: Ready) => load(db, x.guild, x.tid);
/** The participant holding a seed. */
const holder = (s: State, seed: number): Actor => ({ id: entryOf(s, seed)!.playerId!, name: entryOf(s, seed)!.playerName!, organizer: false, guild: s.guild });
const find = (s: State, a: number, b: number) => s.matches.find(m => (m.home === a && m.away === b) || (m.home === b && m.away === a))!;
/** Seed a beats seed b, entered by the organizer. */
async function beat(x: Ready, a: number, b: number, by = 20) {
  const m = find(await at(x), a, b);
  return submit(db, m.id, win(m.home === a ? "home" : "away", by), x.org, x.rng);
}

async function playOut(x: Ready, format: Format, seed: number) {
  const rng = seeded(seed);
  for (let guard = 0; guard < 300; guard++) {
    const s = await at(x), open = openMatches(s);
    if (s.status === "finished") return s;
    if (!open.length) {
      const level = s.structure === "TWO_RR" ? (levelNow(s) ?? []).map(x => entryOf(s, x)!.team) : tables(s).flatMap(t => t.rows.filter(r => r.level).map(r => entryOf(s, r.team)!.team));
      const stuck = s.matches.find(m => (isKnockout(m) || m.stage === "playin") && m.result);
      if (level.length) { await settleOrder(db, x.tid, level, x.org, rng); continue; }
      if (stuck) for (const m of s.matches.filter(m => (isKnockout(m) || m.stage === "playin") && m.result)) await decide(db, m.id, "home", x.org, rng).catch(() => {});
      continue;
    }
    const m = open[Math.floor(rng() * open.length)]!;
    await submit(db, m.id, randomInput(rng, format, isKnockout(m)), x.org, rng);
  }
  throw new Error("never finished");
}

const cases: [Structure, Format, number, Setup["settings"]?][] = [
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n): [Structure, Format, number, Setup["settings"]?] => ["KO", n % 2 ? "T20" : "TEST", n, n >= 4 ? { thirdPlace: true } : {}]),
  ...[2, 3, 5, 8].map((n): [Structure, Format, number] => ["RR", n % 2 ? "TEST" : "T10", n]),
  ...[4, 6, 9].map((n): [Structure, Format, number, Setup["settings"]?] => ["RR_PLAYOFFS", "FORTY", n, { thirdPlace: n === 6, playoffTeams: n === 9 ? 8 : 4 }]),
  ...[4, 5, 7].flatMap((n): [Structure, Format, number, Setup["settings"]?][] => [["RR_PLAYOFFS", "T20", n, { playoffs: "ipl" }], ["RR_PLAYOFFS", "TEST", n, { playoffs: "steps", finalGames: 3 }]]),
  ...(["semis", "ipl", "steps"] as const).map((playoffs, i): [Structure, Format, number, Setup["settings"]?] => ["TWO_RR", "T10", 7 + i, { playoffs, secondTeams: 5, secondDouble: i === 1, secondQualifier: i === 2, carry: (["none", "all", "between"] as const)[i], finalGames: 3, leagueSuperOver: i !== 1 }]),
  ...[5, 8].map((n): [Structure, Format, number, Setup["settings"]?] => ["RR_PLAYOFFS", "T20", n, { playoffs: "five", playoffTeams: 5, finalGames: n === 5 ? 1 : 3 }]), ["TWO_RR", "T10", 8, { playoffs: "five", playoffTeams: 5 }],
  ["KO", "T20", 5, { finalGames: 3 }], ["KO", "TEST", 2, { finalGames: 3 }],
  ...[6, 7, 9, 11, 13, 16].map((n): [Structure, Format, number] => ["GROUPS_KO", "T20", n]),
];
test.concurrent.each(cases)("%s in %s with %i teams reaches a champion", async (structure, format, teams, settings) => {
  const x = await ready({ structure, format, teams, settings });
  const s = await playOut(x, format, teams * 7 + structure.length), { champion, runnerUp } = standing(s);
  expect(champion).not.toBeNull();
  expect(champion).not.toBe(runnerUp);
  expect(openMatches(s)).toEqual([]);
  if (structure !== "RR") {
    const final = s.matches.filter(m => m.stage === "knockout").at(-1)!;
    expect([final.home, final.away]).toContain(champion);
    expect(s.matches.filter(m => m.stage === "third")).toHaveLength(settings?.thirdPlace ? 1 : 0);
  }
});

describe("who can enter and confirm", () => {
  test("a match with an undrawn seed can't be scored", async () => {
    const x = await ready({ draw: false }), m = (await at(x)).matches[0]!;
    await expect(submit(db, m.id, win("home"), x.org, x.rng)).rejects.toThrow(/drawn/);
  });
  test("a participant's score waits for the opponent", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!, h = holder(s, m.home), a = holder(s, m.away!);
    const r = await submit(db, m.id, win("home"), h, x.rng);
    expect(r.status).toBe("pending");
    expect((await at(x)).matches[0]!.result).toBeNull();
    await expect(confirm(db, r.submission!, h, x.rng)).rejects.toThrow(/opponent/);
    const stranger = s.seeds.map(q => holder(s, q.seed)).find(p => p.id !== h.id && p.id !== a.id)!;
    await expect(confirm(db, r.submission!, stranger, x.rng)).rejects.toThrow(/opponent/);
    await expect(submit(db, m.id, win("home"), stranger, x.rng)).rejects.toThrow(/organizer or the two/);
    await confirm(db, r.submission!, a, x.rng);
    expect((await at(x)).matches[0]!.result!.outcome).toBe("home");
  });
  test("two confirmations at once count once", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!, a = holder(s, m.away!);
    const r = await submit(db, m.id, win("home"), holder(s, m.home), x.rng);
    const both = await Promise.allSettled([confirm(db, r.submission!, a, x.rng), confirm(db, r.submission!, x.org, x.rng)]);
    expect(both.map(p => p.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((both.find(p => p.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/already/);
    expect((await rows("SELECT 1 FROM history WHERE match_id = ? AND what = 'score confirmed'", m.id))).toHaveLength(1);
  });
  test("with confirmation off, a participant's score counts at once", async () => {
    const x = await ready({ settings: { opponentConfirms: false } }), s = await at(x), m = s.matches[0]!;
    expect((await submit(db, m.id, win("home"), holder(s, m.home), x.rng)).status).toBe("recorded");
  });
  test("a participant can only enter a played match", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!;
    await expect(submit(db, m.id, { kind: "walkover", winner: "home" }, holder(s, m.home), x.rng)).rejects.toThrow(/organizer/);
  });
  test("an organizer who is playing waits like anyone else, then can override", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!, me = { ...holder(s, m.home), organizer: true };
    const r = await submit(db, m.id, win("home"), me, x.rng);
    expect(r.status).toBe("pending");
    await expect(confirm(db, r.submission!, me, x.rng)).rejects.toThrow(/opponent/);
    expect((await submit(db, m.id, win("home", 5), me, x.rng, { override: true })).status).toBe("recorded");
    expect((await rows("SELECT what FROM history WHERE match_id = ?", m.id)).map(h => h.what)).toContain("organizer override");
    expect((await at(x)).submissions).toEqual([]);
  });
  test("an override flag from a participant means nothing", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!;
    expect((await submit(db, m.id, win("home"), holder(s, m.home), x.rng, { override: true })).status).toBe("pending");
  });
  test("after a swap, only the new participant can act", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!, old = holder(s, m.away!), next = player(x.guild, 99);
    const r = await submit(db, m.id, win("home"), holder(s, m.home), x.rng);
    await assign(db, x.tid, entryOf(s, m.away!)!.team, next, x.org);
    await expect(confirm(db, r.submission!, old, x.rng)).rejects.toThrow(/opponent/);
    await confirm(db, r.submission!, next, x.rng);
  });
  test("a disputed score waits for the organizer", async () => {
    const x = await ready(), s = await at(x), m = s.matches[0]!, r = await submit(db, m.id, win("home"), holder(s, m.home), x.rng);
    expect((await dispute(db, r.submission!, holder(s, m.away!))).events).toContainEqual({ type: "needsOrganizer", reason: "dispute", matchId: m.id });
    await rejectSubmission(db, r.submission!, x.org);
    expect((await at(x)).submissions).toEqual([]);
    await expect(confirm(db, r.submission!, x.org, x.rng)).rejects.toThrow(/already/);
  });
  test("another server's organizer can't touch a match", async () => {
    const x = await ready(), m = (await at(x)).matches[0]!, outsider = { ...x.org, guild: newGuild() };
    await expect(submit(db, m.id, win("home"), outsider, x.rng)).rejects.toThrow(/find/);
    await expect(voidResult(db, m.id, outsider, x.rng)).rejects.toThrow(/find/);
  });
});

test("an edit keeps the old result until confirmed, and history holds both", async () => {
  const x = await ready(), s = await at(x), m = s.matches[0]!;
  await submit(db, m.id, win("home", 20), x.org, x.rng);
  const r = await submit(db, m.id, win("home", 33), holder(s, m.home), x.rng);
  expect((await at(x)).matches[0]!.result!.score!.home[0]!.runs).toBe(120);
  await confirm(db, r.submission!, holder(s, m.away!), x.rng);
  expect((await at(x)).matches[0]!.result!.score!.home[0]!.runs).toBe(133);
  const text = (await rows("SELECT before, after FROM history WHERE match_id = ?", m.id)).map(h => `${h.before} ${h.after}`).join("\n");
  expect(text).toMatch(/120\/5/);
  expect(text).toMatch(/133\/5/);
  await voidResult(db, m.id, x.org, x.rng);
  expect((await at(x)).matches[0]!.result).toBeNull();
});

describe("corrections and later rounds", () => {
  /** Four teams, all league games won by the better seed, so the semi-finals are 1 v 4 and 2 v 3. */
  async function playoffs() {
    const x = await ready({ teams: 4, structure: "RR_PLAYOFFS" });
    for (const [a, b] of [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]] as const) await beat(x, a, b, 20 - a);
    return x;
  }
  const knockouts = async (x: Ready) => (await at(x)).matches.filter(m => m.stage === "knockout").map(m => [m.round, m.home, m.away]);
  test("the bracket appears when the league is done", async () => expect(await knockouts(await playoffs())).toEqual([[1, 1, 4], [1, 2, 3]]));
  test("a correction redraws an unplayed bracket", async () => {
    const x = await playoffs();
    await beat(x, 4, 3, 90);
    const k = await knockouts(x);
    expect(k).toHaveLength(2);
    expect(k).toContainEqual([1, 1, expect.any(Number)]);
    expect(k).not.toEqual([[1, 1, 4], [1, 2, 3]]);
  });
  test("a correction that changes a played bracket is refused and changes nothing", async () => {
    const x = await playoffs(), semi = (await at(x)).matches.find(m => m.stage === "knockout")!;
    await submit(db, semi.id, win("home"), x.org, x.rng);
    await expect(beat(x, 4, 3, 90)).rejects.toThrow(/Void/);
    expect(await knockouts(x)).toEqual([[1, 1, 4], [1, 2, 3]]);
    await beat(x, 1, 2, 25); // changes the margin, not the order
    await expect(voidResult(db, find(await at(x), 1, 2).id, x.org, x.rng)).rejects.toThrow(/Void/);
  });
  test("a knockout correction moves the other team on, unless the final has a result", async () => {
    const x = await playoffs(), [s1, s2] = (await at(x)).matches.filter(m => m.stage === "knockout");
    await submit(db, s1!.id, win("home"), x.org, x.rng); await submit(db, s2!.id, win("home"), x.org, x.rng);
    expect((await knockouts(x))[2]).toEqual([2, 1, 2]);
    await submit(db, s1!.id, win("away"), x.org, x.rng);
    expect((await knockouts(x))[2]).toEqual([2, 4, 2]);
    const final = (await at(x)).matches.at(-1)!;
    const r = await submit(db, final.id, win("home"), x.org, x.rng);
    expect(r.events).toContainEqual({ type: "won", champion: 4, runnerUp: 2 });
    expect((await at(x)).status).toBe("finished");
    await expect(submit(db, s1!.id, win("home"), x.org, x.rng)).rejects.toThrow(/Void/);
    await submit(db, final.id, win("away"), x.org, x.rng);
    expect(standing(await at(x))).toEqual({ champion: 2, runnerUp: 4 });
    await voidResult(db, final.id, x.org, x.rng);
    expect((await at(x)).status).toBe("active");
  });
  test("a knockout with no result waits for the organizer", async () => {
    const x = await ready({ teams: 2, structure: "KO" }), m = (await at(x)).matches[0]!;
    const r = await submit(db, m.id, { kind: "none" }, x.org, x.rng);
    expect(r.events).toContainEqual({ type: "needsOrganizer", reason: "knockout", matchId: m.id });
    await decide(db, m.id, "away", x.org, x.rng);
    expect(standing(await at(x)).champion).toBe(m.away);
  });
  test("three level teams hold up the next stage until the organizer orders them", async () => {
    const x = await ready({ teams: 4, structure: "RR_PLAYOFFS" });
    await beat(x, 1, 2); await beat(x, 2, 3); await beat(x, 3, 1);
    await beat(x, 1, 4); await beat(x, 2, 4); const last = await beat(x, 3, 4);
    expect(last.events).toContainEqual({ type: "needsOrganizer", reason: "level", seeds: expect.arrayContaining([1, 2, 3]) });
    expect(await knockouts(x)).toEqual([]);
    const s = await at(x), team = (seed: number) => entryOf(s, seed)!.team;
    await expect(settleOrder(db, x.tid, [team(1), team(4)], x.org, x.rng)).rejects.toThrow(/level/);
    await settleOrder(db, x.tid, [team(3), team(1), team(2)], x.org, x.rng);
    expect(await knockouts(x)).toEqual([[1, 3, 4], [1, 1, 2]]);
  });
});

describe("withdrawing", () => {
  const eight = async (games: number) => {
    const x = await ready({ teams: 8 });
    for (let b = 2; b < 2 + games; b++) await beat(x, 1, b);
    await withdrawTeam(db, x.tid, entryOf(await at(x), 1)!.team, x.org, x.rng);
    return { x, s: await at(x) };
  };
  test("before half the games, its results stop counting", async () => {
    const { s } = await eight(3), t = tables(s)[0]!.rows;
    expect(t).toHaveLength(7);
    expect(t.every(r => r.played === 0)).toBe(true);
    expect(s.matches.filter(m => m.result)).toHaveLength(3);
  });
  test("from half the games on, the rest become walkovers", async () => {
    const { x, s } = await eight(4), t = tables(s)[0]!.rows;
    expect(s.matches.filter(m => m.result?.walkover)).toHaveLength(3);
    expect(t.find(r => r.team === 1)).toMatchObject({ played: 7, won: 4, lost: 3 });
    for (const m of openMatches(s)) await submit(db, m.id, win("home"), x.org, x.rng);
    expect(standing(await at(x)).champion).not.toBe(1);
  });
  test("when it ends a round robin, the winner gets the trophy", async () => {
    const x = await ready({ teams: 4 }), s = await at(x);
    for (const [a, b] of [[1, 2], [1, 3], [2, 3]] as const) await beat(x, a, b);
    const { events } = await withdrawTeam(db, x.tid, entryOf(s, 4)!.team, x.org, x.rng);
    expect(events).toContainEqual({ type: "won", champion: 1, runnerUp: 2 });
    expect((await at(x)).status).toBe("finished");
    expect(await rows("SELECT team_id FROM trophies WHERE tournament_id = ?", x.tid)).toEqual([{ team_id: entryOf(s, 1)!.team }]);
    expect(await rows("SELECT seed FROM ratings WHERE tournament_id = ?", x.tid)).toHaveLength(3);
  });
  test("voided results change the table, so it is posted", async () => {
    const x = await ready({ teams: 8 });
    await beat(x, 1, 2);
    expect((await withdrawTeam(db, x.tid, entryOf(await at(x), 1)!.team, x.org, x.rng)).events).toContainEqual({ type: "table" });
  });
  test("one team left in a group goes through without a game", async () => {
    const x = await ready({ teams: 6, structure: "GROUPS_KO" }), a = (await at(x)).seeds.filter(q => q.group === 0);
    for (const q of a.slice(0, 2)) await withdrawTeam(db, x.tid, q.team!, x.org, x.rng);
    for (const m of openMatches(await at(x)).filter(m => m.group === 1)) await submit(db, m.id, win("home", (m.id % 7) + 9), x.org, x.rng);
    const s = await at(x), knockout = s.matches.filter(m => m.stage === "knockout" && m.round === 1);
    expect(knockout.flatMap(m => [m.home, m.away])).toContain(a[2]!.seed);
    for (let i = 0; i < 4; i++) for (const m of openMatches(await at(x)).filter(m => m.stage === "knockout")) await submit(db, m.id, win("home"), x.org, x.rng);
    expect((await at(x)).status).toBe("finished");
  });
  test("in a knockout the opponent goes through", async () => {
    const x = await ready({ teams: 4, structure: "KO" }), m = (await at(x)).matches[0]!;
    await withdrawTeam(db, x.tid, entryOf(await at(x), m.home)!.team, x.org, x.rng);
    expect((await at(x)).matches[0]!.result).toEqual({ outcome: "away", walkover: true });
    await expect(withdrawTeam(db, x.tid, entryOf(await at(x), m.home)!.team, x.org, x.rng)).rejects.toThrow(/already/);
  });
  test("a team waiting on a bye gives its next opponent a walkover", async () => {
    const x = await ready({ teams: 3, structure: "KO" });
    await withdrawTeam(db, x.tid, entryOf(await at(x), 1)!.team, x.org, x.rng);
    await beat(x, 2, 3);
    expect(standing(await at(x)).champion).toBe(2);
  });
});

describe("conditions", () => {
  test("can be set, rerolled and redrawn until there is a result", async () => {
    const x = await ready({ teams: 4 }), m = (await at(x)).matches[0]!;
    await setConditions(db, m.id, { venue: "Lord's", cracks: "Heavy" }, x.org);
    expect((await at(x)).matches[0]!.conditions).toEqual({ ...m.conditions, venue: "Lord's", cracks: "Heavy" });
    await expect(setConditions(db, m.id, { pitch: "Lava" }, x.org)).rejects.toThrow(/Lava/);
    await reroll(db, m.id, x.org, x.rng);
    await submit(db, m.id, win("home"), x.org, x.rng);
    await expect(reroll(db, m.id, x.org, x.rng)).rejects.toThrow(/result/);
    const before = (await at(x)).matches;
    expect(await rerollAll(db, x.tid, x.org, x.rng)).toBe(5);
    const after = (await at(x)).matches;
    expect(after[0]!.conditions).toEqual(before[0]!.conditions);
    expect(new Set(after.map(q => q.conditions!.venue)).size).toBe(6);
    await expect(reroll(db, after[1]!.id, player(x.guild, 1), x.rng)).rejects.toThrow(/organizer/);
  });
  test("nothing moves while they are locked", async () => {
    const x = await ready({ teams: 4 }), m = (await at(x)).matches[0]!;
    await updateSettings(db, x.tid, { conditionsLocked: true }, x.org);
    await expect(reroll(db, m.id, x.org, x.rng)).rejects.toThrow(/locked/);
    await expect(rerollAll(db, x.tid, x.org, x.rng)).rejects.toThrow(/locked/);
    await expect(setConditions(db, m.id, { venue: "Lord's" }, x.org)).rejects.toThrow(/locked/);
  });
});
