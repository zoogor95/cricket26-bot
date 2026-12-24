import { describe, expect, test } from "vitest";
import { toEmbeds } from "../../src/cards/embed.ts";
import { toHtml } from "../../src/cards/html.ts";
import { onlyStat, pages, statsView } from "../../src/cards/views.ts";
import { addPast } from "../../src/services/past.ts";
import { submit, withdrawTeam } from "../../src/services/results.ts";
import { statistics } from "../../src/services/stats.ts";
import { entryOf, load } from "../../src/services/store.ts";
import { db, newGuild, organizer, ready } from "../helpers.ts";
import { openMatches } from "../play.ts";
import { season2, season3, test2 } from "../past.ts";

// Expected numbers are worked out here straight from the text, not by the bot.
type Innings = { team: string; runs: number; wickets: number; overs: string; second: boolean; short: boolean };
const NAMES: Record<string, string> = { SS: "Seattle Strikers", BB: "Beast Bashers", KK: "Karachi Karazies", CC: "Coventry Crusaders", BAB: "Bay Area Battalions", PS: "Punjab Stars", SKR: "Surrey Knight Riders", RR: "Rajasthan Raptors", CT: "Calgary Titans", ISK: "Indori Super Kings" };
const read = (text: string): Innings[] => text.split("\n").filter(l => /^\d/.test(l)).flatMap(l => l.split("|").filter(c => /\d\/\d/.test(c)).map((c, i) => {
  const [, t, runs, wickets, overs] = /(\w+) (\d+)\/(\d+)(?:d| \((.*?)\))?/.exec(c.trim())!;
  return { team: NAMES[t!]!, runs: Number(runs), wickets: Number(wickets), overs: overs ?? "", second: i === 1, short: l.includes("DLS") };
}));
const mean = (all: Innings[], team: string, second: boolean) => { const x = all.filter(i => i.team === team && i.second === second && !i.short); return x.length ? Math.round(x.reduce((n, i) => n + i.runs, 0) / x.length * 10) / 10 : null; };

async function seasons() {
  const guild = newGuild(), org = organizer(guild), ids = [];
  for (const t of [season2, season3, test2]) ids.push(await addPast(db, t, org));
  return { guild, org, ids: ids as [number, number, number] };
}

describe("from the organizer's seasons", () => {
  test("one tournament's highest, lowest and averages", async () => {
    const { guild, ids } = await seasons(), s = await statistics(db, guild, { tournament: ids[1] }), all = read(season3);
    expect(s.highest.map(x => [x.team.name, x.score, x.against])).toEqual([["Coventry Crusaders", "354/8 (20)", "Bay Area Battalions"], ["Coventry Crusaders", "234 all out (19.4)", "Karachi Karazies"], ["Beast Bashers", "233 all out (20)", "Coventry Crusaders"], ["Seattle Strikers", "233/9 (20)", "Calgary Titans"], ["Beast Bashers", "230 all out (18.1)", "Calgary Titans"]].sort((a, b) => parseInt(b[1]!) - parseInt(a[1]!) || s.highest.findIndex(x => x.score === a[1]) - s.highest.findIndex(x => x.score === b[1])));
    expect(s.lowest.map(x => x.runs)).toEqual(all.filter(i => i.wickets === 10 || i.overs === "20").map(i => i.runs).sort((a, b) => a - b).slice(0, 5));
    // Punjab's 47/2 and the like are finished chases, not low scores.
    expect(s.lowest.map(x => x.score)).not.toContain("47/2 (3.4)");
    for (const r of s.averages) expect([r.team.name, r.first.average, r.second.average]).toEqual([r.team.name, mean(all, r.team.name, false), mean(all, r.team.name, true)]);
    expect(s.averages).toHaveLength(9);
  });
  test("a shortened match counts for the highest scores, but not the averages or the lowest", async () => {
    const { guild, ids } = await seasons(), s = await statistics(db, guild, { tournament: ids[0] }), all = read(season2), bb = s.averages.find(r => r.team.name === "Beast Bashers")!;
    expect([bb.first.average, bb.first.innings]).toEqual([mean(all, "Beast Bashers", false), all.filter(i => i.team === "Beast Bashers" && !i.second && !i.short).length]);
    expect(s.lowest[0]).toMatchObject({ score: "16 all out (8.2)", team: { name: "Seattle Strikers" }, against: "Punjab Stars" });
  });
  test("a Test counts every innings for the records, and each side's first for the averages", async () => {
    const { guild, ids } = await seasons(), s = await statistics(db, guild, { tournament: ids[2] });
    expect([s.highest[0]!.score, s.lowest[0]!.score]).toEqual(["353 all out", "39 all out"]);
    // Seattle batted first against BB, CT and SKR (217, 291, 152), and second against RR (213).
    expect(s.averages.find(r => r.team.name === "Seattle Strikers")).toMatchObject({ first: { innings: 3, average: 220 }, second: { innings: 1, average: 213 } });
  });
  test("one format, and everything together", async () => {
    const { guild, ids } = await seasons(), t20 = await statistics(db, guild, { format: "T20" }), all = await statistics(db, guild, {}), both = [...read(season2), ...read(season3)];
    expect(t20.highest[0]).toMatchObject({ score: "354/8 (20)", tournament: "The League, Season 3" });
    expect(t20.averages.find(r => r.team.name === "Karachi Karazies")!.second.average).toBe(mean(both, "Karachi Karazies", true));
    expect(all.highest.slice(0, 2).map(x => x.tournament)).toEqual(["The League, Season 3", "Test 2"]);
    expect((await statistics(db, guild, { format: "T10" })).highest).toEqual([]);
    expect(ids).toHaveLength(3);
  });
});

test("another server's scores, walkovers and voided results don't count", async () => {
  const x = await ready({ teams: 4 }), s = await load(db, x.guild, x.tid), [a, b] = openMatches(s), score = (n: number) => ({ kind: "played" as const, score: { battedFirst: "home" as const, home: [{ runs: n, wickets: 5, balls: 120 }], away: [{ runs: 90, wickets: 10, balls: 100 }] } });
  await submit(db, a!.id, score(300), x.org, x.rng); await submit(db, b!.id, { kind: "walkover", winner: "home" }, x.org, x.rng);
  expect((await statistics(db, x.guild, {})).highest.map(h => h.runs)).toEqual([300, 90]);
  expect((await statistics(db, newGuild(), {})).averages).toEqual([]);
  await withdrawTeam(db, x.tid, entryOf(s, a!.home)!.team, x.org, x.rng);
  expect((await statistics(db, x.guild, {})).highest).toEqual([]);
});

test("a shortened innings isn't a low score, even all out", async () => {
  const x = await ready({ teams: 4 }), [a] = openMatches(await load(db, x.guild, x.tid));
  await submit(db, a!.id, { kind: "shortened", winner: "home", score: { battedFirst: "home", home: [{ runs: 40, wickets: 3, balls: 30 }], away: [{ runs: 9, wickets: 10, balls: 20 }] } }, x.org, x.rng);
  expect(await statistics(db, x.guild, {})).toMatchObject({ highest: [{ runs: 40 }, { runs: 9 }], lowest: [], averages: [] });
});

test("the card says the same as a picture and as text, on three pages", async () => {
  const { guild, ids } = await seasons(), v = pages(statsView(await statistics(db, guild, { tournament: ids[1] }), "The League, Season 3")), html = v.map(p => toHtml(p, "night").html), plain = v.map(p => JSON.stringify(toEmbeds(p)));
  expect(v).toHaveLength(3);
  for (const all of [html, plain]) { for (const f of ["354/8", "Highest", "Lowest", "Season 3"]) expect(all[0]).toContain(f); expect(all[1]).toMatch(/Batting first/i); expect(all[1]).toContain("Indori Super Kings"); }
  const everything = pages(statsView(await statistics(db, guild, {}), null)).map(p => JSON.stringify(toEmbeds(p))).join();
  expect(everything).toMatch(/every match format/i);
});

test("chasing and defending count only matches with a target and a winner", async () => {
  const x = await ready({ teams: 6 }), open = openMatches(await load(db, x.guild, x.tid)), score = (a: number, b: number) => ({ battedFirst: "home" as const, home: [{ runs: a, wickets: 5, balls: 120 }], away: [{ runs: b, wickets: 5, balls: 120 }] });
  const name = async (seed: number) => entryOf(await load(db, x.guild, x.tid), seed)!.name;
  await submit(db, open[0]!.id, { kind: "played", score: score(150, 120) }, x.org, x.rng);
  await submit(db, open[1]!.id, { kind: "played", score: score(150, 150) }, x.org, x.rng);
  await submit(db, open[2]!.id, { kind: "shortened", winner: "away", score: score(150, 90) }, x.org, x.rng);
  const next = openMatches(await load(db, x.guild, x.tid));
  if (next[0]) await submit(db, next[0].id, { kind: "walkover", winner: "home" }, x.org, x.rng);
  const { chases } = await statistics(db, x.guild, {});
  expect(chases.map(r => [r.team.name, r.chasing, r.defending])).toEqual([[await name(open[0]!.away!), { won: 0, of: 1 }, { won: 0, of: 0 }], [await name(open[0]!.home), { won: 0, of: 0 }, { won: 1, of: 1 }]]);
});
test("Tests have no chases", async () => { const { guild, ids } = await seasons(); expect((await statistics(db, guild, { tournament: ids[2] })).chases).toEqual([]); });
test("one kind of statistic is one card, with only its own notes", async () => {
  const { guild } = await seasons(), v = statsView(await statistics(db, guild, { format: "T20" }), null), text = (t: Parameters<typeof onlyStat>[1]) => { const p = pages(onlyStat(v, t)!); expect([t, p.length]).toEqual([t, 1]); return [toHtml(p[0]!, "night").html, JSON.stringify(toEmbeds(p[0]!))]; };
  const headings = { highest: "Highest scores", lowest: "Lowest scores", averages: "Average total", chasing: "Chasing and defending" } as const;
  for (const t of Object.keys(headings) as (keyof typeof headings)[]) for (const all of text(t)) for (const [k, words] of Object.entries(headings)) expect([t, k, all.includes(words)]).toEqual([t, k, k === t]);
  for (const all of text("highest")) expect(all).not.toMatch(/Lowest/);
  for (const all of text("chasing")) expect(all).toMatch(/\d+% \(\d+\/\d+\)/);
});
