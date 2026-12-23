import { describe, expect, test } from "vitest";
import { announcement, bracketView, tableView, winnerView } from "../../src/cards/views.ts";
import { toEmbeds } from "../../src/cards/embed.ts";
import { toHtml } from "../../src/cards/html.ts";
import type { Settings } from "../../src/core/settings.ts";
import { cabinet } from "../../src/services/cabinet.ts";
import { plan } from "../../src/services/draw.ts";
import { counts, finished, levelNow, matchLabel, standing, tables } from "../../src/services/progress.ts";
import { finalPlaces, rateTournament } from "../../src/services/ranking.ts";
import { decide, settleOrder, submit, voidResult, withdrawTeam, type Event } from "../../src/services/results.ts";
import { addTeams, createTournament, mergeTeams, updateSettings } from "../../src/services/setup.ts";
import { entryOf, load, type Match, type State } from "../../src/services/store.ts";
import { db, ready, rows, type Setup } from "../helpers.ts";
import { openMatches, win } from "../play.ts";

type X = Awaited<ReturnType<typeof ready>>;
const at = (x: X) => load(db, x.guild, x.tid);
const ko = (s: State) => s.matches.filter(m => m.stage === "knockout");
const shown = (s: State) => ko(s).map(m => `${matchLabel(s, m)}: ${[m.home, m.away].sort((a, b) => a! - b!).join("v")}`);
/** Records a win for a seed in the open match it has against another. */
async function beat(x: X, winner: number, loser: number, by?: number): Promise<Event[]> {
  const m = openMatches(await at(x)).find(m => [m.home, m.away].includes(winner) && [m.home, m.away].includes(loser));
  if (!m) throw new Error(`no open match ${winner} v ${loser}`);
  return (await submit(db, m.id, win(m.home === winner ? "home" : "away", by ?? 50 - winner), x.org, x.rng)).events;
}
/** Plays every open match of a stage; the lower seed wins, by more the better it is. */
async function playStage(x: X, stage: Match["stage"]) {
  for (;;) {
    const s = await at(x), m = openMatches(s).find(m => m.stage === stage && counts(s, m));
    if (!m) return;
    await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 50 - Math.min(m.home, m.away!)), x.org, x.rng);
  }
}
async function league(settings: Partial<Settings>, more: Setup = {}) {
  const x = await ready({ teams: 6, structure: "RR_PLAYOFFS", settings, ...more });
  await playStage(x, "league");
  return x;
}
const team = async (x: X, seed: number) => entryOf(await at(x), seed)!.team;

describe("IPL-style playoffs", () => {
  test("Qualifier 1 and Eliminator, then Qualifier 2, then the final", async () => {
    const x = await league({ playoffs: "ipl" });
    expect(shown(await at(x))).toEqual(["Qualifier 1: 1v2", "Eliminator: 3v4"]);
    await beat(x, 2, 1);
    expect(shown(await at(x))).toHaveLength(2);
    await beat(x, 4, 3);
    expect(shown(await at(x)).slice(2)).toEqual(["Qualifier 2: 1v4"]);
    await beat(x, 4, 1);
    expect(shown(await at(x)).slice(3)).toEqual(["Final: 2v4"]);
    expect(finished(await at(x))).toBe(false);
    await beat(x, 4, 2);
    const s = await at(x), p = finalPlaces(s);
    expect([s.status, standing(s)]).toEqual(["finished", { champion: 4, runnerUp: 2 }]);
    expect([1, 2, 3, 4, 5, 6].map(n => p.get(n))).toEqual([3, 2, 4, 1, 5, 6]);
  });
  test("the loser of Qualifier 1 can still win it all", async () => {
    const x = await league({ playoffs: "ipl" });
    for (const [w, l] of [[1, 2], [3, 4], [2, 3], [2, 1]] as const) await beat(x, w, l);
    expect(standing(await at(x))).toEqual({ champion: 2, runnerUp: 1 });
  });
  test("a correction moves the later matches, unless they have been played", async () => {
    const x = await league({ playoffs: "ipl" });
    await beat(x, 1, 2); await beat(x, 3, 4);
    const [q1, eliminator] = ko(await at(x));
    await submit(db, eliminator!.id, win(eliminator!.home === 4 ? "home" : "away"), x.org, x.rng);
    expect(shown(await at(x)).slice(2)).toEqual(["Qualifier 2: 2v4"]);
    await beat(x, 2, 4);
    await expect(submit(db, q1!.id, win(q1!.home === 2 ? "home" : "away"), x.org, x.rng)).rejects.toThrow(/qualifier 2/);
    expect(shown(await at(x)).at(-1)).toBe("Final: 1v2");
  });
  test("a corrected league result that swaps the top two pairs redraws both matches", async () => {
    const x = await ready({ teams: 4, structure: "RR_PLAYOFFS", settings: { playoffs: "ipl" } });
    // 1 and 2 win both games against 3 and 4. Then those four results are reversed.
    await playStage(x, "league");
    for (const m of (await at(x)).matches.filter(m => m.stage === "league" && Math.min(m.home, m.away!) < 3 && Math.max(m.home, m.away!) > 2))
      await submit(db, m.id, win(m.home > 2 ? "home" : "away", 60 - Math.max(m.home, m.away!)), x.org, x.rng);
    expect(shown(await at(x))).toEqual(["Qualifier 1: 3v4", "Eliminator: 1v2"]);
  });
  test("losing Qualifier 1 isn't the end: that team can withdraw, and its opponent goes through", async () => {
    const x = await league({ playoffs: "ipl" });
    await beat(x, 1, 2);
    await withdrawTeam(db, x.tid, await team(x, 2), x.org, x.rng);
    await beat(x, 3, 4);
    const s = await at(x);
    expect(shown(s).at(-1)).toBe("Final: 1v3");
    await expect(withdrawTeam(db, x.tid, await team(x, 4), x.org, x.rng)).rejects.toThrow(/already out/);
  });
  test("cards name every match", async () => {
    const x = await league({ playoffs: "ipl" });
    await beat(x, 1, 2);
    const v = bracketView(await at(x))!;
    expect(v.rounds.map(r => r.matches.length)).toEqual([2, 1, 1]);
    for (const text of [toHtml(v, "night").html, JSON.stringify(toEmbeds(v))]) for (const name of ["Qualifier 1", "Eliminator", "Qualifier 2", "Final"]) expect(text).toContain(name);
    expect(announcement(await at(x)).facts).toContainEqual(["Playoffs", "Qualifiers and Eliminator (IPL)"]);
  });
});

describe("step-by-step playoffs", () => {
  test("3rd v 4th, then 2nd v the winner, then 1st v the winner", async () => {
    const x = await league({ playoffs: "steps" });
    expect(shown(await at(x))).toEqual(["Eliminator: 3v4"]);
    await beat(x, 4, 3);
    expect(shown(await at(x))).toEqual(["Eliminator: 3v4", "Semi-final: 2v4"]);
    await beat(x, 4, 2);
    expect(shown(await at(x)).at(-1)).toBe("Final: 1v4");
    await beat(x, 1, 4);
    const s = await at(x), p = finalPlaces(s);
    expect(standing(s)).toEqual({ champion: 1, runnerUp: 4 });
    expect([1, 2, 3, 4, 5, 6].map(n => p.get(n))).toEqual([1, 3, 4, 2, 5, 6]);
  });
  test("a team waiting for its step can withdraw", async () => {
    const x = await league({ playoffs: "steps" });
    await withdrawTeam(db, x.tid, await team(x, 1), x.org, x.rng);
    await beat(x, 3, 4); await beat(x, 2, 3);
    expect(standing(await at(x))).toEqual({ champion: 2, runnerUp: 1 });
  });
  test("a corrected Eliminator changes the semi-final", async () => {
    const x = await league({ playoffs: "steps" });
    await beat(x, 3, 4);
    const m = ko(await at(x))[0]!;
    await voidResult(db, m.id, x.org, x.rng);
    expect(shown(await at(x))).toEqual(["Eliminator: 3v4"]);
    await beat(x, 4, 3);
    expect(shown(await at(x)).at(-1)).toBe("Semi-final: 2v4");
  });
});

describe("five-team playoffs", () => {
  const five = { playoffs: "five", playoffTeams: 5 } as const;
  test("two first matches, Eliminator 2, Qualifier 2, then the final", async () => {
    const x = await league(five);
    expect(shown(await at(x))).toEqual(["Qualifier 1: 1v2", "Eliminator 1: 4v5"]);
    await beat(x, 2, 1); await beat(x, 5, 4);
    expect(shown(await at(x)).slice(2)).toEqual(["Eliminator 2: 3v5"]);
    await beat(x, 5, 3);
    expect(shown(await at(x)).slice(3)).toEqual(["Qualifier 2: 1v5"]);
    await beat(x, 5, 1);
    expect(shown(await at(x)).slice(4)).toEqual(["Final: 2v5"]);
    await beat(x, 2, 5);
    const s = await at(x), p = finalPlaces(s);
    expect([s.status, standing(s)]).toEqual(["finished", { champion: 2, runnerUp: 5 }]);
    expect([1, 2, 3, 4, 5, 6].map(n => p.get(n))).toEqual([3, 1, 4, 5, 2, 6]);
  });
  test("Eliminator 2 doesn't wait for Qualifier 1, and correcting Qualifier 1 leaves it alone", async () => {
    const x = await league(five);
    await beat(x, 4, 5); await beat(x, 3, 4);
    expect(shown(await at(x))).toEqual(["Qualifier 1: 1v2", "Eliminator 1: 4v5", "Eliminator 2: 3v4"]);
    await beat(x, 1, 2);
    expect(shown(await at(x)).at(-1)).toBe("Qualifier 2: 2v3");
    const q1 = ko(await at(x)).find(m => m.round === 1 && m.slot === 0)!;
    await submit(db, q1.id, win(q1.home === 2 ? "home" : "away"), x.org, x.rng);
    expect(shown(await at(x)).slice(2)).toEqual(["Eliminator 2: 3v4", "Qualifier 2: 1v3"]);
    const e1 = ko(await at(x)).find(m => m.round === 1 && m.slot === 1)!;
    await expect(submit(db, e1.id, win(e1.home === 5 ? "home" : "away"), x.org, x.rng)).rejects.toThrow(/eliminator 2/);
  });
  test("the 3rd team can withdraw while it waits, and so can the loser of Qualifier 1", async () => {
    const x = await league(five);
    await withdrawTeam(db, x.tid, await team(x, 3), x.org, x.rng);
    await beat(x, 1, 2);
    await withdrawTeam(db, x.tid, await team(x, 2), x.org, x.rng);
    await beat(x, 4, 5);
    expect(shown(await at(x)).at(-1)).toBe("Final: 1v4");
    await expect(withdrawTeam(db, x.tid, await team(x, 5), x.org, x.rng)).rejects.toThrow(/already out/);
  });
  test("with four teams left it is the IPL playoffs, and with three an ordinary bracket", async () => {
    for (const [gone, first] of [[[5, 6], ["Qualifier 1: 1v2", "Eliminator: 3v4"]], [[4, 5, 6], [expect.stringMatching(/Semi-final/), expect.stringMatching(/Semi-final.*2v3/)]]] as const) {
      const x = await ready({ teams: 6, structure: "RR_PLAYOFFS", settings: five });
      for (const seed of gone) await withdrawTeam(db, x.tid, await team(x, seed), x.org, x.rng);
      await playStage(x, "league");
      expect(shown(await at(x))).toEqual(first);
    }
  });
  test("cards name every match", async () => {
    const x = await league({ ...five, finalGames: 3 }), v = bracketView(await at(x))!;
    expect(v.rounds.map(r => r.title)).toEqual(["First playoffs", "Eliminator 2", "Qualifier 2", "Final, best of 3"]);
    for (const text of [toHtml(v, "night").html, JSON.stringify(toEmbeds(v))]) for (const name of ["Qualifier 1", "Eliminator 1", "Eliminator 2", "Qualifier 2", "Final"]) expect(text).toContain(name);
    expect(announcement(await at(x)).facts).toContainEqual(["Playoffs", "Five teams (Qualifiers and Eliminators)"]);
  });
});

test.each(["ipl", "steps"] as const)("%s playoffs with fewer than four teams left become semi-finals and byes", async playoffs => {
  const x = await ready({ teams: 5, structure: "RR_PLAYOFFS", settings: { playoffs } });
  for (const seed of [4, 5]) await withdrawTeam(db, x.tid, await team(x, seed), x.org, x.rng);
  await playStage(x, "league");
  expect(shown(await at(x)).filter(l => !l.includes("null")).at(-1)).toMatch(/Semi-final.*2v3/);
  await beat(x, 2, 3); await beat(x, 1, 2);
  expect(standing(await at(x))).toEqual({ champion: 1, runnerUp: 2 });
});

describe("a best-of-three final", () => {
  const last = (s: State) => shown(s).filter(l => l.startsWith("Final"));
  test("two games are made, and a third only at 1-1", async () => {
    const x = await league({ finalGames: 3 });
    await beat(x, 1, 4); await beat(x, 2, 3);
    expect(last(await at(x))).toEqual(["Final, game 1: 1v2", "Final, game 2: 1v2"]);
    await beat(x, 1, 2);
    expect(finished(await at(x))).toBe(false);
    const events = await beat(x, 2, 1);
    expect(last(await at(x))).toHaveLength(3);
    expect(events.some(e => e.type === "won")).toBe(false);
    expect((await beat(x, 2, 1)).at(-1)).toEqual({ type: "won", champion: 2, runnerUp: 1 });
    const s = await at(x);
    expect(winnerView(s)!.how).toBe(`${entryOf(s, 2)!.name} won the final 2-1`);
    expect(finalPlaces(s).get(1)).toBe(2);
  });
  test("2-0 ends it", async () => {
    const x = await league({ finalGames: 3, playoffs: "ipl" });
    for (const [w, l] of [[1, 2], [3, 4], [2, 3], [1, 2], [1, 2]] as const) await beat(x, w, l);
    const s = await at(x);
    expect([s.status, last(s).length, winnerView(s)!.how]).toEqual(["finished", 2, `${entryOf(s, 1)!.name} won the final 2-0`]);
  });
  test("a correction takes away or adds the third game, but never one that was played", async () => {
    const x = await league({ finalGames: 3 });
    await beat(x, 1, 4); await beat(x, 2, 3); await beat(x, 1, 2); await beat(x, 2, 1);
    const [, two] = ko(await at(x)).filter(m => m.round === 2), flip = (w: number) => submit(db, two!.id, win(two!.home === w ? "home" : "away"), x.org, x.rng);
    await flip(1);
    expect([(await at(x)).status, last(await at(x)).length]).toEqual(["finished", 2]);
    await flip(2);
    expect([(await at(x)).status, last(await at(x)).length]).toEqual(["active", 3]);
    await beat(x, 1, 2);
    await expect(flip(1)).rejects.toThrow(/game 3/);
  });
  test("a semi-final can be corrected until the final starts", async () => {
    const x = await league({ finalGames: 3 });
    await beat(x, 1, 4); await beat(x, 2, 3);
    const semi = ko(await at(x))[1]!;
    await submit(db, semi.id, win(semi.home === 3 ? "home" : "away"), x.org, x.rng);
    expect(last(await at(x))).toEqual(["Final, game 1: 1v3", "Final, game 2: 1v3"]);
  });
  test("a game without a winner is decided by the organizer", async () => {
    const x = await ready({ teams: 2, structure: "KO", settings: { finalGames: 3 } }), [one, two] = (await at(x)).matches;
    expect((await at(x)).matches).toHaveLength(2);
    await submit(db, one!.id, win(one!.home === 1 ? "home" : "away"), x.org, x.rng);
    await submit(db, two!.id, { kind: "none" }, x.org, x.rng);
    expect(finished(await at(x))).toBe(false);
    await decide(db, two!.id, two!.home === 1 ? "home" : "away", x.org, x.rng);
    expect(standing(await at(x)).champion).toBe(1);
  });
  test("withdrawing in the final gives the other team the games it needs", async () => {
    const x = await league({ finalGames: 3 });
    await beat(x, 1, 4); await beat(x, 2, 3); await beat(x, 1, 2);
    await withdrawTeam(db, x.tid, await team(x, 1), x.org, x.rng);
    const s = await at(x);
    expect([standing(s).champion, last(s).length]).toEqual([2, 3]);
  });
  test("works with a third-place match", async () => {
    const x = await league({ finalGames: 3, thirdPlace: true });
    await beat(x, 1, 4); await beat(x, 2, 3); await beat(x, 1, 2); await beat(x, 1, 2);
    expect((await at(x)).status).toBe("active");
    await beat(x, 3, 4);
    expect((await at(x)).status).toBe("finished");
  });
});

describe("two round robins, then playoffs", () => {
  const two: Setup = { teams: 8, structure: "TWO_RR", settings: { secondTeams: 6 } };
  const second = (s: State) => s.matches.filter(m => m.stage === "second");
  test("the top six meet again, then the top four play off", async () => {
    const x = await ready(two);
    expect(plan(await at(x), 8, x.rng).matches).toHaveLength(28);
    await playStage(x, "league");
    let s = await at(x);
    expect(second(s)).toHaveLength(15);
    expect([...new Set(second(s).flatMap(m => [m.home, m.away]))].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(second(s).every(m => m.conditions)).toBe(true);
    expect([matchLabel(s, s.matches[0]!), matchLabel(s, second(s)[0]!)]).toEqual(["First stage, round 1", "Second stage, round 1"]);
    expect(tableView(s).groups.map(g => [g.title, g.through, g.rows.length])).toEqual([["Second stage", 4, 6], ["First stage", 6, 8]]);
    expect(ko(s)).toHaveLength(0);
    await playStage(x, "second");
    expect(shown(await at(x))).toEqual(["Semi-final 1: 1v4", "Semi-final 2: 2v3"]);
    await playStage(x, "knockout");
    s = await at(x);
    const p = finalPlaces(s);
    expect([s.status, standing(s).champion]).toEqual(["finished", 1]);
    expect([5, 6, 7, 8].map(n => p.get(n))).toEqual([5, 6, 7, 8]);
    expect(rateTournament(s).size).toBe(8);
  });
  test.each([["none", 0, 0], ["all", 7, 14], ["between", 5, 10]] as const)("first-stage points: %s", async (carry, played, points) => {
    const x = await ready({ ...two, settings: { secondTeams: 6, carry } });
    await playStage(x, "league");
    const t = tables(await at(x)).find(t => t.stage === "second")!;
    expect(t.rows.find(r => r.team === 1)).toMatchObject({ played, points });
    expect(t.rows).toHaveLength(6);
    expect(t.complete).toBe(false);
  });
  test("a correction that changes who got through is refused once the second stage has started", async () => {
    const x = await ready({ ...two, teams: 5, settings: { secondTeams: 4 } });
    await playStage(x, "league");
    // 5 beat nobody. Give it wins over 4 and 3, so it takes 4's place.
    const flip = async (a: number, b: number) => { const m = (await at(x)).matches.find(m => m.stage === "league" && [m.home, m.away].includes(a) && [m.home, m.away].includes(b))!; await submit(db, m.id, win(m.home === a ? "home" : "away", 60), x.org, x.rng); };
    await flip(5, 4); await flip(5, 3);
    expect([...new Set(second(await at(x)).flatMap(m => [m.home, m.away]))].sort()).not.toContain(4);
    const open = second(await at(x))[0]!;
    await submit(db, open.id, win("home"), x.org, x.rng);
    await expect(flip(4, 5)).rejects.toThrow(/second stage/);
  });
  test("a tie across the cut-off waits for the organizer, and each stage keeps its own ruling", async () => {
    const x = await ready({ ...two, teams: 5, settings: { secondTeams: 4 } });
    for (const m of openMatches(await at(x))) await submit(db, m.id, { kind: "none" }, x.org, x.rng);
    expect(levelNow(await at(x))).toHaveLength(5);
    const order = async (seeds: number[]) => settleOrder(db, x.tid, await Promise.all(seeds.map(n => team(x, n))), x.org, x.rng);
    await order([5, 4, 3, 2, 1]);
    expect(levelNow(await at(x))).toBeNull();
    for (const m of second(await at(x))) await submit(db, m.id, { kind: "none" }, x.org, x.rng);
    expect(levelNow(await at(x))!.sort()).toEqual([2, 3, 4, 5]);
    await order([2, 3, 4, 5]);
    expect(shown(await at(x))).toEqual(["Semi-final 1: 2v5", "Semi-final 2: 3v4"]);
    expect(second(await at(x))).toHaveLength(6);
  });
  test("a team that leaves in the second stage gives away its games there and can't play off", async () => {
    const x = await ready({ ...two, teams: 7, settings: { secondTeams: 6 } });
    await playStage(x, "league");
    await withdrawTeam(db, x.tid, await team(x, 1), x.org, x.rng);
    const s = await at(x);
    expect(second(s)).toHaveLength(15);
    expect(second(s).filter(m => m.result?.walkover)).toHaveLength(5);
    await expect(withdrawTeam(db, x.tid, await team(x, 7), x.org, x.rng)).rejects.toThrow(/already out/);
    await playStage(x, "second");
    expect(shown(await at(x))).toEqual(["Semi-final 1: 2v5", "Semi-final 2: 3v4"]);
  });
  test("with IPL playoffs and a best-of-three final", async () => {
    const x = await ready({ ...two, settings: { secondTeams: 6, playoffs: "ipl", finalGames: 3 } });
    for (const stage of ["league", "second", "knockout"] as const) await playStage(x, stage);
    expect(shown(await at(x)).map(l => l.split(":")[0])).toEqual(["Qualifier 1", "Eliminator", "Qualifier 2", "Final, game 1", "Final, game 2"]);
  });
  test("people are told when the second stage is ready", async () => {
    const x = await ready({ ...two, teams: 5, settings: { secondTeams: 4 } });
    let events: Event[] = [];
    for (const m of openMatches(await at(x))) events = (await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 50 - Math.min(m.home, m.away!)), x.org, x.rng)).events;
    expect(events).toContainEqual({ type: "second", redrawn: false });
  });
});

describe("league ties settled by a Super Over", () => {
  const level = { battedFirst: "home" as const, home: [{ runs: 119, wickets: 10, balls: 116 }], away: [{ runs: 119, wickets: 10, balls: 120 }] };
  test("the winner gets the win and the loser the loss, everywhere", async () => {
    const x = await ready({ teams: 2, settings: { leagueSuperOver: true } }), m = (await at(x)).matches[0]!;
    await expect(submit(db, m.id, { kind: "played", score: level }, x.org, x.rng)).rejects.toThrow(/Super Over/);
    await submit(db, m.id, { kind: "played", score: level, superOver: "away" }, x.org, x.rng);
    const s = await at(x), [top, bottom] = tables(s)[0]!.rows;
    expect([top, bottom]).toMatchObject([{ team: m.away, won: 1, tied: 0, points: 2, nrr: 0 }, { team: m.home, lost: 1, tied: 0, points: 0, nrr: 0 }]);
    expect(standing(s).champion).toBe(m.away);
    expect(rateTournament(s).get(m.away!)).toBe(60 + 30 + 5);
    expect(await cabinet(db, x.guild, entryOf(s, m.away!)!.team)).toMatchObject({ won: 1, lost: 0, tied: 0 });
    expect(await cabinet(db, x.guild, entryOf(s, m.home)!.team)).toMatchObject({ won: 0, lost: 1, tied: 0 });
  });
  test("without the setting a league tie is still a tie", async () => {
    const x = await ready({ teams: 2 }), m = (await at(x)).matches[0]!;
    await submit(db, m.id, { kind: "played", score: level, superOver: "away" }, x.org, x.rng);
    expect(tables(await at(x))[0]!.rows).toMatchObject([{ tied: 1, points: 1 }, { tied: 1, points: 1 }]);
  });
  test("the choice locks at the first result", async () => {
    const x = await ready({ teams: 3 }), m = (await at(x)).matches[0]!;
    await updateSettings(db, x.tid, { leagueSuperOver: true }, x.org);
    await submit(db, m.id, win("home"), x.org, x.rng);
    await expect(updateSettings(db, x.tid, { leagueSuperOver: false }, x.org)).rejects.toThrow(/locked/);
  });
});

test("tournaments saved before these settings existed play as they did", async () => {
  const x = await ready({ teams: 4, structure: "RR_PLAYOFFS" });
  await db.prepare("UPDATE tournaments SET settings = json_remove(settings, '$.playoffs', '$.finalGames', '$.secondTeams', '$.secondDouble', '$.carry', '$.leagueSuperOver') WHERE id = ?").bind(x.tid).run();
  expect((await rows("SELECT settings FROM tournaments WHERE id = ?", x.tid))[0].settings).not.toContain("finalGames");
  await playStage(x, "league"); await playStage(x, "knockout");
  const s = await at(x);
  expect(shown(s)).toEqual(["Semi-final 1: 1v4", "Semi-final 2: 2v3", "Final: 1v2"]);
  expect(s.settings).toMatchObject({ playoffs: "semis", finalGames: 1, carry: "none", leagueSuperOver: false });
  await updateSettings(db, x.tid, { broadcastResults: true }, x.org);
});

test("an owner known only by name keeps the team in later tournaments and after a merge", async () => {
  const x = await ready({ teams: 2 });
  await db.prepare("UPDATE teams SET owner_id = NULL, owner_name = 'Lord Beast' WHERE id = ?").bind(x.teams[0]!.id).run();
  const tid = await createTournament(db, { name: "Later", format: "T20", structure: "RR" }, x.org);
  await addTeams(db, tid, "Team 1, Spare", x.org);
  expect((await load(db, x.guild, tid)).entries.find(e => e.name === "Team 1")).toMatchObject({ playerId: null, playerName: "Lord Beast" });
  const [spare] = await addTeams(db, await createTournament(db, { name: "Other", format: "T20", structure: "RR" }, x.org), "Fresh", x.org);
  await mergeTeams(db, x.teams[0]!.id, spare!.id, x.org);
  expect((await rows("SELECT owner_id, owner_name FROM teams WHERE id = ?", spare!.id))[0]).toEqual({ owner_id: null, owner_name: "Lord Beast" });
});

describe("a qualifier for the last place in the second stage", () => {
  const setup: Setup = { teams: 8, structure: "TWO_RR", settings: { secondTeams: 6, secondQualifier: true } };
  const second = (s: State) => s.matches.filter(m => m.stage === "second"), through = async (x: X) => [...new Set(second(await at(x)).flatMap(m => [m.home, m.away!]))].sort();
  const playIn = async (x: X) => (await at(x)).matches.find(m => m.stage === "playin");
  test("6th plays 7th, and the winner joins the top five", async () => {
    const x = await ready(setup);
    await playStage(x, "league");
    const s = await at(x), m = (await playIn(x))!;
    expect([[m.home, m.away!].sort(), matchLabel(s, m), second(s).length]).toEqual([[6, 7], "Second stage qualifier", 0]);
    const events = await beat(x, 7, 6);
    expect(await through(x)).toEqual([1, 2, 3, 4, 5, 7]);
    expect(events).toContainEqual({ type: "second", redrawn: false });
    for (const stage of ["second", "knockout"] as const) await playStage(x, stage);
    const p = finalPlaces(await at(x));
    expect([5, 7, 6, 8].map(n => p.get(n))).toEqual([5, 6, 7, 8]);
  });
  test("it needs a winner, counts in no table, and is announced", async () => {
    const x = await ready(setup);
    let events: Event[] = [];
    for (const m of openMatches(await at(x))) events = (await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 50 - Math.min(m.home, m.away!)), x.org, x.rng)).events;
    expect(events).toContainEqual({ type: "round", stage: "playin", round: 1, redrawn: false });
    const m = (await playIn(x))!, level = { battedFirst: "home" as const, home: [{ runs: 99, wickets: 10, balls: 116 }], away: [{ runs: 99, wickets: 10, balls: 120 }] };
    await expect(submit(db, m.id, { kind: "played", score: level }, x.org, x.rng)).rejects.toThrow(/Super Over/);
    expect((await submit(db, m.id, { kind: "none" }, x.org, x.rng)).events).toContainEqual({ type: "needsOrganizer", reason: "knockout", matchId: m.id });
    expect(second(await at(x))).toHaveLength(0);
    await decide(db, m.id, m.home === 6 ? "home" : "away", x.org, x.rng);
    expect(await through(x)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(tables(await at(x)).map(t => t.rows.find(r => r.team === 6)!.played)).toEqual([7, 0]);
  });
  test("it can be corrected until the second stage starts", async () => {
    const x = await ready(setup);
    await playStage(x, "league"); await beat(x, 6, 7);
    const m = (await playIn(x))!, flip = (w: number) => submit(db, m.id, win(m.home === w ? "home" : "away"), x.org, x.rng);
    await flip(7);
    expect(await through(x)).toContain(7);
    await playStage(x, "second");
    await expect(flip(6)).rejects.toThrow(/second stage/);
  });
  test("a team that leaves before or during it gives its opponent the place", async () => {
    const x = await ready(setup);
    await playStage(x, "league");
    await withdrawTeam(db, x.tid, await team(x, 2), x.org, x.rng);
    await withdrawTeam(db, x.tid, await team(x, 6), x.org, x.rng);
    const s = await at(x);
    expect(await through(x)).toEqual([1, 2, 3, 4, 5, 7]);
    expect(second(s).filter(m => m.result?.walkover)).toHaveLength(5);
    await expect(withdrawTeam(db, x.tid, await team(x, 8), x.org, x.rng)).rejects.toThrow(/already out/);
  });
});

test("with a qualifier for the last place, the first table marks only the places that are certain", async () => {
  const setup = (secondQualifier: boolean): Setup => ({ teams: 8, structure: "TWO_RR", settings: { secondTeams: 6, secondQualifier } });
  for (const [on, top] of [[true, 5], [false, 6]] as const) expect(tableView(await at(await ready(setup(on)))).groups.at(-1)!.through).toBe(top);
});
