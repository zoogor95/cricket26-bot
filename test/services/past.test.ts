import t10Season2Table from "../fixtures/past/t10-2-table.txt?raw";
import leagueCupTable from "../fixtures/past/league-cup-2-table.txt?raw";
import season7Table from "../fixtures/past/season-7-table.txt?raw";
import season8Table from "../fixtures/past/season-8-table.txt?raw";
import season9Table from "../fixtures/past/season-9-table.txt?raw";
import t10Season3Table from "../fixtures/past/t10-3-table.txt?raw";
import fortyOver3Table from "../fixtures/past/40-over-3-table.txt?raw";
import season6Table from "../fixtures/past/season-6-table.txt?raw";
import readme from "../../README.md?raw";
import { describe, expect, test } from "vitest";
import { announcement, bracketView, fixturesView, tableView, winnerView } from "../../src/cards/views.ts";
import { cabinet } from "../../src/services/cabinet.ts";
import { addPast, checkPast } from "../../src/services/past.ts";
import { finalSeries, matchLabel, standing, tables } from "../../src/services/progress.ts";
import { finalPlaces, rateTournament, runningRanking } from "../../src/services/ranking.ts";
import { resultText, submit, voidResult } from "../../src/services/results.ts";
import { addTeams, copyTournament, createTournament, setOwner } from "../../src/services/setup.ts";
import { entryOf, load, seedName, type State } from "../../src/services/store.ts";
import { statistics } from "../../src/services/stats.ts";
import { addStarterTeams } from "../../src/starter/teams.ts";
import { db, newGuild, organizer, rows, seeded } from "../helpers.ts";
import { TEAMS, fortyOver3, leagueCup2, season2, season3, season6, season7, season8, season9, super40, t10Real, t10Season2, t10Season3, t10Smash, teamsOf, test2, test3 } from "../past.ts";

const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);
async function add(text: string, guild = newGuild()) {
  const org = organizer(guild), tid = await addPast(db, text, org);
  return { guild, org, tid, s: await load(db, guild, tid), again: () => load(db, guild, tid) };
}
const shown = (s: State, stage = 0) => tables(s)[stage]!.rows.map(r => `${seedName(s, r.team)} W${r.won} L${r.lost} ${s.format === "TEST" ? "" : r.nrr.toFixed(3)}`.trim());
const ends = (s: State) => { const { champion, runnerUp } = standing(s); return [seedName(s, champion!), seedName(s, runnerUp!)]; };
const count = async (guild: string) => (await rows("SELECT (SELECT count(*) FROM tournaments WHERE guild = ?1) + (SELECT count(*) FROM teams WHERE guild = ?1) + (SELECT count(*) FROM history WHERE guild = ?1) AS n", guild))[0].n;
const teamId = async (guild: string, name: string) => (await rows("SELECT id FROM teams WHERE guild = ? AND name = ?", guild, name))[0].id;
const text = (s: State, n: number) => { const m = s.matches.find(m => m.slot === n - 1 && m.stage !== "knockout")!; return resultText(s, m, m.result); };

// The tables here are what past-tournaments/check.py and check-tests.py print for the same files.
describe("the organizer's own seasons", () => {
  test("T20 Season 2", async () => {
    const { s } = await add(season2);
    expect([s.status, s.finishedAt, s.past!.from, s.matches.length]).toEqual(["finished", noon("2023-10-02"), noon("2023-09-11"), 60]);
    // The bot leaves the shortened match out of run rate, so Beast Bashers and Karachi differ from check.py. See the next test.
    expect(shown(s)).toEqual(["Seattle Strikers W12 L2 1.930", "Bay Area Battalions W11 L3 1.390", "Punjab Stars W10 L4 2.073", "Surrey Knight Riders W10 L4 1.633",
      "Coventry Crusaders W4 L10 -1.283", "Beast Bashers W4 L10 -1.509", "Rajasthan Raptors W3 L11 -2.797", "Karachi Karazies W2 L12 -1.804"]);
    expect(ends(s)).toEqual(["Seattle Strikers", "Bay Area Battalions"]);
    expect(bracketView(s)!.rounds.map(r => r.title)).toEqual(["First playoffs", "Qualifier 2", "Final"]);
    expect(winnerView(s)!.how).toBe("Seattle Strikers won by 3 wickets");
    expect(text(s, 29)).toBe("Beast Bashers won by 23 runs (DLS) (Beast Bashers 109 all out (16.1), Karachi Karazies 76/9 (8.3))");
    expect(text(s, 38)).toMatch(/^Tied, Seattle Strikers won the Super Over/);
    expect(s.matches.every(m => m.conditions === null)).toBe(true);
  });
  test("the shortened match is left out of run rate, and the difference is written down", async () => {
    const { s } = await add(season2), note = s.past!.notes.find(n => n.includes("Match 29"))!;
    expect(note).toMatch(/left out of net run rate/);
    for (const x of ["Beast Bashers -1.378 instead of -1.509", "Karachi Karazies -1.854 instead of -1.804", "No team would change place"]) expect(note).toContain(x);
    expect(tableView(s).note).toMatch(/match 29.*left out of net run rate/i);
  });
  test("T20 Season 3, with Seattle straight in the final from second place", async () => {
    const { s } = await add(season3);
    expect(shown(s)).toEqual(["Beast Bashers W7 L1 4.314", "Seattle Strikers W7 L1 3.295", "Coventry Crusaders W6 L2 3.676", "Surrey Knight Riders W5 L3 0.655", "Indori Super Kings W4 L4 -0.488",
      "Punjab Stars W3 L5 -0.721", "Bay Area Battalions W3 L5 -2.935", "Karachi Karazies W1 L7 -3.099", "Calgary Titans W0 L8 -4.473"]);
    expect(ends(s)).toEqual(["Beast Bashers", "Seattle Strikers"]);
    expect(s.matches.filter(m => m.stage === "knockout").map(m => `${matchLabel(s, m)}: ${[m.home, m.away!].map(x => seedName(s, x)).sort().join(" v ")}`))
      .toEqual(["Eliminator: Coventry Crusaders v Surrey Knight Riders", "Semi-final: Beast Bashers v Coventry Crusaders", "Final: Beast Bashers v Seattle Strikers"]);
    expect(s.past!.notes).toContainEqual(expect.stringMatching(/Seattle Strikers.*1st.*table.*Beast Bashers/));
    expect(s.past!.notes).toContainEqual(expect.stringMatching(/Match 16.*as told/));
    expect(text(s, 16)).toMatch(/Surrey Knight Riders won by 20 runs/);
  });
  test("Test 2, with a follow-on and a declaration", async () => {
    const { s } = await add(test2);
    expect([shown(s, 0), shown(s, 1)]).toEqual([["Seattle Strikers W3 L0", "Beast Bashers W2 L1", "Rajasthan Raptors W1 L2", "Calgary Titans W0 L3"], ["Surrey Knight Riders W3 L0", "Bay Area Battalions W2 L1", "Punjab Stars W1 L2", "Coventry Crusaders W0 L3"]]);
    expect([ends(s), winnerView(s)!.how, s.past!.notes]).toEqual([["Seattle Strikers", "Surrey Knight Riders"], "Seattle Strikers won by 34 runs", []]);
    expect(text(s, 10)).toMatch(/Seattle Strikers won by an innings and 125 runs/);
    expect(text(s, 9)).toContain("121/8d");
  });
  test("ranking, trophies and dates follow when they were played, not when they were added", async () => {
    const guild = newGuild(), org = organizer(guild), added: Record<string, number> = {};
    for (const [name, t] of [["t", test2], ["s2", season2], ["s3", season3]] as const) added[name] = (await add(t, guild)).tid;
    expect((await rows("SELECT id FROM tournaments WHERE guild = ? ORDER BY finished_at", guild)).map(r => r.id)).toEqual([added.s2, added.s3, added.t]);
    const ss = await cabinet(db, guild, await teamId(guild, "Seattle Strikers"));
    expect([ss.trophies.map(t => [t.tournament, t.at, t.player]), ss.runnerUps.map(t => t.tournament), ss.tournaments]).toEqual([[["Test 2", noon("2024-01-21"), "Provoked AJ"], ["The League, Season 2", noon("2023-10-02"), "Provoked AJ"]], ["The League, Season 3"], 3]);
    // Indori played only the middle one, so one tournament has passed since.
    const rank = await runningRanking(db, guild), t20 = await runningRanking(db, guild, "T20");
    expect(rank.find(r => r.name === "Indori Super Kings")).toMatchObject({ tournaments: 1, of: 2 });
    const rating = async (id: number) => (await rows("SELECT r.rating FROM ratings r JOIN seeds s ON s.tournament_id = r.tournament_id AND s.seed = r.seed WHERE r.tournament_id = ? AND s.team_id = ?", id, ss.id))[0].rating;
    expect(rank.find(r => r.id === ss.id)!.latest).toBe(await rating(added.t!));
    expect(t20.find(r => r.id === ss.id)!.latest).toBe(await rating(added.s3!));
    expect(await rows("SELECT what FROM history WHERE guild = ? AND what = 'past tournament added'", org.guild)).toHaveLength(3);
  });
});

describe("two round robins with a qualifier and a best-of-three final", () => {
  const six = ["BB", "CC", "SKR", "CT", "PS", "KK"], pairs = six.flatMap((a, i) => six.slice(i + 1).map(b => [a, b] as const));
  const second = pairs.map(([a, b], i) => `${30 + i} | ${a} ${120 - i}/5 (10) | ${b} ${60 + six.indexOf(a)}/9 (10)`).join("\n");
  const playoffs = ["45 | BB 90/5 (10) | CT 80/9 (10)", "46 | SKR 90/5 (10) | CC 80/9 (10)", "47 | BB 90/5 (10) | SKR 80/9 (10)", "48 | BB 70/9 (10) | SKR 71/3 (8)", "49 | SKR 60/9 (10) | BB 61/2 (7)"].join("\n");
  test("comes in as it was played", async () => {
    const { s } = await add(t10Smash(second, playoffs));
    expect(shown(s, 0).map(x => x.replace(/ L.*/, ""))).toEqual(["Beast Bashers W7", "Coventry Crusaders W4", "Surrey Knight Riders W4", "Calgary Titans W4", "Punjab Stars W2", "Karachi Karazies W2", "Bay Area Battalions W2", "Rajasthan Raptors W2"].map(x => expect.stringContaining(x.split(" W")[1]!)));
    expect(tables(s)[1]!.rows.map(r => r.played)).toEqual([5, 5, 5, 5, 5, 5]);
    expect([finalSeries(s).games.length, ends(s), winnerView(s)!.how]).toEqual([3, ["Beast Bashers", "Surrey Knight Riders"], "Beast Bashers won the final 2-1"]);
    expect(s.past!.notes).toContainEqual(expect.stringMatching(/qualifier.*Rajasthan Raptors.*Karachi Karazies.*table/i));
  });
  test("a final that stops short, or a match that doesn't fit, is explained", async () => {
    const lines = playoffs.split("\n");
    await expect(add(t10Smash(second, lines.slice(0, 4).join("\n")))).rejects.toThrow(/final.*isn't finished|no winner/i);
    await expect(add(t10Smash(second, [...lines.slice(0, 3), "48 | BB 70/9 (10) | CC 71/3 (8)", lines[4]].join("\n")))).rejects.toThrow(/Match 48|Match 49/);
  });
});

const small = (more: string, results: string, playoffs = "", structure = "Round robin", teams = teamsOf("SS", "BB", "KK")) => `Tournament: Small Cup\nFormat: T20\nStructure: ${structure}\nFinished: 2024-03-01\n${more}\n${teams}\nLeague\n${results}${playoffs && `\nPlayoffs\n${playoffs}`}`;
const THREE = ["1 | SS 150/5 (20) | BB 140/9 (20)", "2 | SS 150/5 (20) | KK 120/9 (20)", "3 | BB 150/5 (20) | KK 120/9 (20)"];

describe("brackets", () => {
  const four = teamsOf("SS", "BB", "KK", "PS"), league = ["SS BB", "SS KK", "SS PS", "BB KK", "BB PS", "KK PS"].map((p, i) => { const [a, b] = p.split(" "); return `${i + 1} | ${a} ${190 - i}/5 (20) | ${b} 120/9 (20)`; }).join("\n");
  const semi = (a: string, b: string, n: number) => `${n} | ${a} 150/5 (20) | ${b} 120/9 (20)`;
  test("semi-finals that differ from the table are kept and noted, with a third-place match", async () => {
    const { s } = await add(small("Third-place match: On", league, [semi("SS", "BB", 7), semi("PS", "KK", 8), semi("BB", "KK", 9), semi("PS", "SS", 10)].join("\n"), "Round robin, then playoffs", four));
    expect(ends(s)).toEqual(["Punjab Stars", "Seattle Strikers"]);
    expect(s.matches.filter(m => m.stage === "third")).toHaveLength(1);
    expect(s.past!.notes).toContainEqual(expect.stringMatching(/table.*Seattle Strikers v Punjab Stars/));
  });
  test("a knockout with a bye", async () => {
    const { s } = await add(small("", "", [semi("BB", "KK", 1), semi("SS", "BB", 2)].join("\n"), "Knockout"));
    expect([ends(s), s.matches.filter(m => m.away === null).length]).toEqual([["Seattle Strikers", "Beast Bashers"], 1]);
  });
  test("a knockout decided off the field", async () => {
    const { s } = await add(small("", "", "1 | SS | BB | WALKOVER SS\n2 | SS | KK | NO RESULT | THROUGH KK", "Knockout"));
    expect(ends(s)).toEqual(["Karachi Karazies", "Seattle Strikers"]);
  });
});

describe("owners", () => {
  test("someone known only by name owns the team from then on, and people are never matched by name", async () => {
    const { guild } = await add(season3), owners = Object.fromEntries((await rows("SELECT name, owner_id, owner_name FROM teams WHERE guild = ?", guild)).map(r => [r.name, [r.owner_id, r.owner_name]]));
    expect(owners).toMatchObject({ "Beast Bashers": [null, "Lord Beast"], "Indori Super Kings": [null, "Loki 007"] });
    const later = await add(season2, guild);
    expect(later.s.entries.find(e => e.name === "Rajasthan Raptors")).toMatchObject({ playerId: null, playerName: "Loki" });
  });
  test("a team keeps the owner it has here, and a different name is pointed out", async () => {
    const guild = newGuild(), org = organizer(guild);
    await addStarterTeams(db, org);
    await setOwner(db, await teamId(guild, "Surrey Knight Riders"), { id: "b1", name: "brar_22" }, org);
    const c = await checkPast(db, season2, org), { s } = await add(season2, guild);
    expect(c.warnings).toContainEqual(expect.stringMatching(/Surrey Knight Riders.*brar_22.*Brar/));
    expect(c.warnings).toContainEqual(expect.stringMatching(/New.*Beast Bashers/));
    expect(s.entries.find(e => e.name === "Surrey Knight Riders")).toMatchObject({ playerId: "b1", playerName: "brar_22" });
  });
  test("linking a team to a Discord member later reaches its past tournaments", async () => {
    const { guild, org, again } = await add(season2), id = await teamId(guild, "Seattle Strikers");
    await setOwner(db, id, { id: "aj", name: "Provoked AJ" }, org);
    expect((await again()).entries.find(e => e.team === id)).toMatchObject({ playerId: "aj" });
  });
  test("one person can't hold two teams in a tournament, so the second keeps only the name", async () => {
    const guild = newGuild(), org = organizer(guild), t = await createTournament(db, { name: "X", format: "T20", structure: "RR" }, org), [a, b] = await addTeams(db, t, "Seattle Strikers, Beast Bashers", org);
    await db.prepare("UPDATE teams SET owner_id = 'same', owner_name = 'Same' WHERE id IN (?, ?)").bind(a!.id, b!.id).run();
    const { s } = await add(small("", THREE.join("\n")), guild);
    expect(s.entries.filter(e => e.playerId === "same")).toHaveLength(1);
    expect(s.entries.filter(e => e.playerName === "Same")).toHaveLength(2);
  });
});

describe("afterwards", () => {
  test("a correction keeps the real date", async () => {
    const { s, org, again } = await add(season2), final = s.matches.at(-1)!, input = { kind: "played", score: final.result!.score! } as const;
    await voidResult(db, final.id, org, seeded(1));
    expect(await again()).toMatchObject({ status: "active", finishedAt: null });
    await submit(db, final.id, input, org, seeded(1));
    expect(await again()).toMatchObject({ status: "finished", finishedAt: noon("2023-10-02") });
    expect(await rows("SELECT won_at FROM trophies WHERE tournament_id = ?", s.id)).toEqual([{ won_at: noon("2023-10-02") }]);
  });
  test("correcting the league never redraws the playoffs", async () => {
    const { s, org, again } = await add(season3), m = s.matches.find(m => m.slot === 2 && m.stage === "league")!;
    await submit(db, m.id, { kind: "walkover", winner: "home" }, org, seeded(1));
    expect(ends(await again())).toEqual(["Beast Bashers", "Seattle Strikers"]);
  });
  test("its format can be copied to a new tournament, with grounds drawn again", async () => {
    const { tid, org, guild } = await add(season2), id = await copyTournament(db, tid, "Season 4", org);
    expect(await load(db, guild, id)).toMatchObject({ past: null, status: "setup", settings: { conditions: true, playoffs: "ipl", double: true, leagueSuperOver: true } });
  });
});

describe("checking", () => {
  test("shows what would be added and saves nothing", async () => {
    const org = organizer(newGuild()), c = await checkPast(db, season3, org);
    expect(c).toMatchObject({ name: "The League, Season 3", results: 39, dates: "5 Dec 2023 to 28 Dec 2023", champion: "Beast Bashers", runnerUp: "Seattle Strikers" });
    expect(c.table!.groups[0]!.rows[0]).toMatchObject({ team: { name: "Beast Bashers" }, won: 7 });
    expect(c.notes).toHaveLength(2);
    expect(await count(org.guild)).toBe(0);
  });
  test("a missing pairing is pointed out, not filled in", async () => {
    const c = await checkPast(db, small("", THREE.slice(0, 2).join("\n")), organizer(newGuild()));
    expect(c.notes).toContainEqual(expect.stringMatching(/Beast Bashers v Karachi Karazies/));
  });
  test("adding it twice is refused", async () => {
    const { guild, org } = await add(season2), before = await count(guild);
    await expect(addPast(db, season2, org)).rejects.toThrow(/already/);
    expect(await count(guild)).toBe(before);
  });
  test("only an organizer can", async () => {
    for (const f of [checkPast, addPast]) await expect(f(db, season2, { ...organizer(newGuild()), organizer: false })).rejects.toThrow(/organizer/);
  });
  const L = THREE.join("\n");
  test.each<[string, string, RegExp]>([
    ["nothing", "hello", /Tournament/], ["no finish date", small("", L).replace(/Finished.*\n/, ""), /Finished/],
    ["a date that doesn't exist", small("", L).replace("2024-03-01", "2024-02-30"), /date/], ["a date to come", small("", L).replace("2024-03-01", "2999-01-01"), /future/],
    ["a start after the finish", small("Started: 2024-04-01", L), /before/], ["an unknown rule", small("Overs: 20", L), /Overs/], ["an unknown choice", small("Teams meet: Thrice", L), /Twice/],
    ["an unknown format", small("", L).replace("T20", "T5"), /T10/], ["an unknown team", small("", `${L}\n4 | XX 10/10 (5) | SS 11/0 (1)`), /XX/], ["a team against itself", small("", `${L}\n4 | SS 10/10 (5) | SS 11/0 (1)`), /itself/],
    ["the same number twice", small("", `${L}\n3 | SS 150/5 (20) | BB 140/9 (20)`), /3.*twice|twice.*3/], ["an impossible score", small("", L.replace("140/9 (20)", "140/9 (12)")), /Match 1/],
    ["a misspelt mark", small("", `${L.replace("140/9 (20)", "140/9 (12) | AS TOL")}`), /AS TOL/], ["a tie with no Super Over rule", small("", L.replace("140/9 (20)", "150/9 (20) | SO SS")), /Tied league matches/],
    ["a Super Over without a tie", small("Tied league matches: Super Over decides", `${L} | SO BB`), /level/], ["two teams with one name", small("", L, "", "Round robin", teamsOf("SS", "BB") + "KK | seattle strikers | X\n"), /Two teams|twice/],
    ["a team that never played", small("", L, "", "Round robin", teamsOf("SS", "BB", "KK", "PS")), /Punjab Stars/], ["too few teams", small("", "", "", "Round robin", teamsOf("SS")), /teams/],
    ["level teams with nobody to separate them", small("", ["SS BB", "BB KK", "KK SS"].map((p, i) => `${i + 1} | ${p.replace(" ", " 150/5 (20) | ")} 140/9 (20)`).join("\n")), /Level teams/],
  ])("%s is refused and saves nothing", async (_, bad, why) => {
    const org = organizer(newGuild());
    await expect(addPast(db, bad, org)).rejects.toMatchObject({ name: "RuleError", message: expect.stringMatching(why) });
    expect(await count(org.guild)).toBe(0);
  });
  test("the organizer's order settles level teams", async () => {
    const { s } = await add(small("Level teams: KK, SS, BB\nNote: Decided by a coin toss", ["SS BB", "BB KK", "KK SS"].map((p, i) => `${i + 1} | ${p.replace(" ", " 150/5 (20) | ")} 140/9 (20)`).join("\n")));
    expect([ends(s), s.past!.notes]).toEqual([["Karachi Karazies", "Seattle Strikers"], ["Decided by a coin toss"]]);
  });
});

const lines = (g: { rows: { team: { name: string }; points: number; rate: string }[] }) => g.rows.map(r => `${r.team.name} ${r.points} ${r.rate}`);

test("T10 Smash as it was played, with a team left out after round one and four forfeits", async () => {
  const org = organizer(newGuild()), c = await checkPast(db, t10Real, org), [two, one] = c.table!.groups;
  expect([c.champion, c.runnerUp, c.dates, c.results]).toEqual(["Surrey Knight Riders", "Beast Bashers", "29 Jan 2024 to 18 Feb 2024", 48]);
  expect(lines(one!)).toEqual(["Beast Bashers 14 +3.732", "Coventry Crusaders 8 +0.536", "Surrey Knight Riders 8 +0.144", "Calgary Titans 8 -1.394", "Punjab Stars 6 +0.828", "Karachi Karazies 4 -0.965", "Bay Area Battalions 4 -1.641", "Rajasthan Raptors 4 -1.653"]);
  expect(lines(two!)).toEqual(["Beast Bashers 8 +5.985", "Surrey Knight Riders 8 -0.581", "Coventry Crusaders 6 -1.539", "Karachi Karazies 4 -0.856", "Bay Area Battalions 2 -1.473", "Calgary Titans 2 -3.477"]);
  // The semi-finals follow from the table, so the only differences noted are Punjab's.
  expect(c.notes).toEqual([expect.stringMatching(/^Punjab Stars were left out/), expect.stringMatching(/^Bay Area Battalions gave away/),
    "The qualifier was Rajasthan Raptors v Karachi Karazies. By the table it would have been Karachi Karazies v Bay Area Battalions.", "Punjab Stars didn't play the second stage, though the table puts it through."]);
  const s = await load(db, org.guild, await addPast(db, t10Real, org));
  expect(s.matches.filter(m => m.stage === "knockout" && m.away !== null)).toHaveLength(4);
});

test("Super 40 as it was played, with a match nobody won", async () => {
  const org = organizer(newGuild()), c = await checkPast(db, super40, org);
  expect([c.champion, c.runnerUp, c.dates, c.results]).toEqual(["Bay Area Battalions", "Surrey Knight Riders", "4 Mar 2024 to 17 Mar 2024", 24]);
  expect(lines(c.table!.groups[0]!)).toEqual(["Seattle Strikers 10 +2.027", "Bay Area Battalions 8 +1.561", "Rajasthan Raptors 6 +0.043", "Surrey Knight Riders 6 -0.076", "Coventry Crusaders 5 -1.936", "Punjab Stars 4 -1.202", "Calgary Titans 3 -0.840"]);
  expect(c.notes).toEqual([expect.stringMatching(/^Match 13: Coventry Crusaders made 254 all out/)]);
  expect((await load(db, org.guild, await addPast(db, super40, org))).status).toBe("finished");
});

test("the README's examples work as written", async () => {
  const [whole, only] = [...readme.matchAll(/```text\n([\s\S]*?)```/g)].map(m => m[1]!), org = organizer(newGuild()), c = await checkPast(db, whole!, org);
  expect(await checkPast(db, only!, org)).toMatchObject({ champion: "Team One", results: 0, dates: "Finished before 11 Sep 2023" });
  expect([c.champion, c.runnerUp, c.results]).toEqual(["Team One", "Team Three", 7]);
});

test("Season 6: the organizer's own table, and five-team playoffs", async () => {
  const org = organizer(newGuild()), c = await checkPast(db, season6, org), rows = c.table!.groups[0]!.rows;
  expect([c.champion, c.runnerUp, c.dates, c.results]).toEqual(["Surrey Knight Riders", "Seattle Strikers", "26 Aug 2024 to 14 Sep 2024", 60]);
  const names = new Map(Object.entries(TEAMS).map(([k, v]) => [v.split(" | ")[0]!, k]));
  const theirs = season6Table.split("\n").filter(l => /^\w/.test(l)).map(l => l.split("|").map(x => x.trim())), ours = rows.map(r => [names.get(r.team.name), r.won, r.lost, r.points].join());
  expect(ours).toEqual(theirs.map(t => [t[0], t[2], t[3], t[4]].join()));
  // The shortened match 43 is left out of net run rate, so only its two sides differ.
  expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![5])) > 0.0051).map(r => names.get(r.team.name))).toEqual(["RR", "BAB"]);
  expect(c.bracket!.rounds.map(r => [r.title, r.matches.length])).toEqual([["First playoffs", 2], ["Eliminator 2", 1], ["Qualifier 2", 1], ["Final", 1]]);
  expect(c.notes).toHaveLength(4);
  expect(c.notes[3]).toMatch(/^Match 43 was shortened/);
  expect(c.warnings.join()).not.toContain("No owner");
  const s = await load(db, org.guild, await addPast(db, season6, org));
  expect([s.status, s.matches.filter(m => m.stage === "knockout").length]).toEqual(["finished", 5]);
});

/** A table the organizer sent, or one of ours, as "SS 14 10 4 1 20": played, won, lost, tied or no result, points. */
const theirTable = (text: string) => text.split("\n").filter(l => /^\w/.test(l)).map(l => l.split("|").map(x => x.trim()));
const shortNames = new Map(Object.entries(TEAMS).map(([k, v]) => [v.split(" | ")[0]!, k]));

test("T10 Season 2: matches never played give nobody points, and the one stopped halfway gives one each", async () => {
  const { s, org } = await add(t10Season2), rows = tableView(s).groups[0]!.rows, theirs = theirTable(t10Season2Table);
  expect(rows.map(r => [shortNames.get(r.team.name), r.played, r.won, r.lost, r.noResult, r.points].join(" "))).toEqual(theirs.map(t => t.slice(0, 6).join(" ")));
  expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![6])) > 0.0051).map(r => [shortNames.get(r.team.name), Number(r.rate).toFixed(2)])).toEqual([["DD", "-0.13"], ["DC", "-2.83"]]);
  expect(ends(s)).toEqual(["Rajasthan Raptors", "Seattle Strikers"]);
  expect(bracketView(s)!.rounds.map(r => [r.title, r.matches.length])).toEqual([["First playoffs", 2], ["Qualifier 2", 1], ["Final", 1]]);
  expect([text(s, 15), text(s, 57)]).toEqual(["No result", "Never played"]);
  expect(s.past!.notes).toEqual([expect.stringMatching(/^Match 15: Coventry Crusaders made 91\/7/), expect.stringMatching(/^The app showed/),
    "Never played, so nobody got points: Coventry Crusaders v Rajasthan Raptors, DC Chargers v Punjab Stars (twice), DC Chargers v Rajasthan Raptors."]);
  const c = await checkPast(db, t10Season2.replace("T10, Season 2", "Again"), org);
  expect([c.dates, c.results, c.warnings]).toEqual(["12 Oct 2024 to 7 Nov 2024", 56, []]);
  expect(announcement(s).facts).toContainEqual(["Matches", "56"]);
});

describe("a league limited to some matches per team", () => {
  // Ten teams with six matches each, and made-up scores.
  const names = ["CC", "SS", "SKR", "HH", "CT", "RR", "PS", "BAB", "DD", "DC"];
  const cup = (league: string[], more = "", rule = "Matches per team: 6") => `Tournament: Cup\nFormat: 40 Over\nStructure: Round robin\n${rule}\nFinished: 2025-01-10\n${more}\n${teamsOf(...names)}\nLeague\n${league.join("\n")}`;
  // Six rounds of a circle, so each team has six matches: the lower team in the list wins by more.
  const rounds = Array.from({ length: 6 }, (_, r) => [[9, r], ...[1, 2, 3, 4].map(i => [(r + i) % 9, (r - i + 9) % 9])]).flat().map(p => p.sort((a, b) => a - b).map(i => names[i]!));
  const line = ([a, b]: string[], n: number, flag?: string) => `${n + 1} | ${flag ? `${a} | ${b} | ${flag}` : `${a} ${200 - names.indexOf(a!)}/5 (40) | ${b} 150/9 (40)`}`;
  const all = rounds.map((p, i) => line(p, i));

  test("a full list is quiet, though most teams never met", async () => {
    const { s } = await add(cup(all));
    expect(s.settings.leagueGames).toBe(6);
    expect(s.past!.notes).toEqual([]);
    expect(tables(s)[0]!.rows.map(r => r.played)).toEqual(names.map(() => 6));
    expect(announcement(s).facts).toContainEqual(["Matches per team", "6"]);
  });
  test("no results give a point each, and planned matches never played give none", async () => {
    const { s } = await add(cup(rounds.map((p, i) => line(p, i, i === 0 ? "NO RESULT" : i === 5 || i === 7 ? "NOT PLAYED" : undefined)))), row = (short: string) => tables(s)[0]!.rows.find(r => seedName(s, r.team) === TEAMS[short]!.split(" | ")[0])!;
    for (const short of rounds[0]!) expect(row(short)).toMatchObject({ noResult: 1 });
    for (const short of names) expect(row(short).played).toBe(6 - [5, 7].filter(i => rounds[i]!.includes(short)).length);
    expect(tables(s)[0]!.rows.reduce((n, r) => n + r.points, 0)).toBe(28 * 2);
    expect(s.past!.notes).toEqual([expect.stringMatching(/^Never played, so nobody got points: /)]);
  });
  test("a missing match, and a pair that met too often, are pointed out", async () => {
    expect((await checkPast(db, cup(all.slice(1)), organizer(newGuild()))).notes.join()).toMatch(/^Not 6 matches each: .+ \(5\), .+ \(5\)\.$/);
    const again = [...all.slice(1), line(rounds[1]!, 30)];
    expect((await checkPast(db, cup(again), organizer(newGuild()))).notes.join()).toContain("(2 of 1)");
  });
  test("numbers that can't work, and two rules at once, are refused", async () => {
    const org = organizer(newGuild());
    await expect(checkPast(db, cup(all, "", "Matches per team: 20"), org)).rejects.toThrow(/at most 18/);
    await expect(checkPast(db, cup(all, "Teams meet: Twice"), org)).rejects.toThrow("Use either Teams meet or Matches per team, not both.");
  });
});

describe("The League Cup, Season 2", () => {
  test("matches the organizer's table, without the team whose matches were all abandoned", async () => {
    const { s } = await add(leagueCup2), v = tableView(s), rows = v.groups[0]!.rows, theirs = theirTable(leagueCupTable);
    expect(rows.map(r => [shortNames.get(r.team.name), r.played, r.won, r.lost, r.noResult, r.points].join(" "))).toEqual(theirs.map(t => t.slice(0, 6).join(" ")));
    expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![6])) > 0.0051).map(r => `${r.team.name} ${r.rate}`)).toEqual([]);
    expect(v.note).toBe("Not in the table: Karachi Karazies. None of their matches had a result.");
    expect(ends(s)).toEqual(["Coventry Crusaders", "Seattle Strikers"]);
    expect(bracketView(s)!.rounds.map(r => [r.title, r.matches.length])).toEqual([["Semi-finals", 2], ["Final", 1]]);
    expect([text(s, 29), text(s, 35), text(s, 36)]).toEqual(["No result", "Never finished, not counted", "Never played"]);
    expect(s.past!.notes.slice(3)).toEqual(["Never finished, so nobody got points: DC Chargers v Deccan Dynamite.", "Never played, so nobody got points: DC Chargers v Bay Area Battalions."]);
    expect(announcement(s).facts).toEqual(expect.arrayContaining([["Teams", "11"], ["Matches per team", "6"]]));
  });
  test("a team without a result gets no place and no rating, but is still in the tournament", async () => {
    const { s, guild } = await add(leagueCup2), kk = s.seeds.find(x => seedName(s, x.seed) === "Karachi Karazies")!;
    expect(s.entries.map(e => e.name)).toContain("Karachi Karazies");
    expect(rateTournament(s).size).toBe(10);
    expect(rateTournament(s).has(kk.seed)).toBe(false);
    expect((await runningRanking(db, guild)).map(r => r.name)).not.toContain("Karachi Karazies");
    expect(await cabinet(db, guild, kk.team!)).toMatchObject({ won: 0, lost: 0, trophies: [], runnerUps: [] });
  });
  test("only a team without any result can be left out of the table", async () => {
    const org = organizer(newGuild()), but = (line: string) => checkPast(db, leagueCup2.replace("Not in the table: KK", line), org);
    await expect(but("Not in the table: KK, DC")).rejects.toThrow("Not in the table: DC Chargers has a match with a result, so it belongs in the table.");
    await expect(but("Not in the table: XX")).rejects.toThrow(/names from the Teams list/);
    expect((await but("")).table!.groups[0]!.rows).toHaveLength(11);
  });
});

describe("T20 Season 7", () => {
  const seedOf = (s: State, short: string) => s.seeds.find(x => seedName(s, x.seed) === TEAMS[short]!.split(" | ")[0])!;
  test("matches the organizer's table, counting the overs Deccan batted in match 36", async () => {
    const { s } = await add(season7), v = tableView(s), rows = v.groups[0]!.rows, theirs = theirTable(season7Table);
    expect(rows.map(r => [shortNames.get(r.team.name), r.played, r.won, r.lost, r.points].join(" "))).toEqual(theirs.map(t => t.slice(0, 5).join(" ")));
    expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![5])) > 0.0051).map(r => `${r.team.name} ${r.rate}`)).toEqual([]);
    expect(v.note).toBe("Not in the table: Surrey Knight Riders. Their matches don't count.");
    expect(s.past!.notes.slice(3)).toEqual(["Match 36 is kept as told, though the overs or wickets are unusual.",
      "Never played, so nobody got points: Bay Area Battalions v Coventry Crusaders (twice), Bay Area Battalions v Calgary Titans."]);
    expect((await checkPast(db, season7, organizer(newGuild()))).results).toBe(44);
  });
  test("a team that isn't counted keeps its matches in view, and out of every record", async () => {
    const { s, guild, tid } = await add(season7), skr = seedOf(s, "SKR"), sections = fixturesView(s).sections;
    expect(skr.withdrawn).toBe("void");
    expect(sections.map(x => [x.title, x.matches.length])).toEqual([["League matches", 42], ["Cancelled matches, not counted", 12], ["Qualifier 1", 1], ["Eliminator", 1], ["Qualifier 2", 1], ["Replacement qualifier", 1], ["Final", 1]]);
    expect(sections[1]!.matches[0]).toMatchObject({ scores: ["140/9 (20)", "134/9 (20)"], note: "Surrey Knight Riders won by 6 runs" });
    expect(rateTournament(s).size).toBe(7);
    expect(await cabinet(db, guild, skr.team!)).toMatchObject({ won: 0, lost: 0 });
    expect(await cabinet(db, guild, seedOf(s, "CC").team!)).toMatchObject({ won: 4, lost: 6 });
    const stats = await statistics(db, guild, { tournament: tid });
    expect(stats.averages.map(a => a.team.name)).not.toContain("Surrey Knight Riders");
    expect(stats.lowest.map(x => x.runs)).not.toContain(41);
  });
  test("the replacement match decides who meets Rajasthan in the final", async () => {
    const { s, org, again } = await add(season7), name = (short: string) => seedOf(s, short).seed;
    expect(ends(s)).toEqual(["Calgary Titans", "Rajasthan Raptors"]);
    expect(bracketView(s)!.rounds.map(r => [r.title, r.matches.map(m => `${m!.name ?? ""}:${m!.note}`)])).toEqual([
      ["First playoffs", ["Qualifier 1:Rajasthan Raptors won by 58 runs", "Eliminator:Punjab Stars won by 76 runs"]],
      ["Qualifier 2", ["Qualifier 2:Deccan Dynamite won by 8 wickets", "Replacement qualifier:Calgary Titans won by 36 runs"]],
      ["Final", [":Calgary Titans won by 75 runs"]]]);
    expect(["CT", "RR", "PS", "DD"].map(x => finalPlaces(s).get(name(x)))).toEqual([1, 2, 3, 4]);
    // Correcting its score afterwards keeps everything in place.
    const m = s.matches.find(x => x.stage === "knockout" && x.round === 2 && x.slot === 1)!, side = m.home === name("CT") ? "home" : "away";
    const ct = [{ runs: 153, wickets: 9, balls: 120 }], ps = [{ runs: 116, wickets: 10, balls: 108 }];
    await submit(db, m.id, { kind: "played", score: { battedFirst: side, home: side === "home" ? ct : ps, away: side === "home" ? ps : ct } }, org, seeded(1));
    expect(ends(await again())).toEqual(["Calgary Titans", "Rajasthan Raptors"]);
  });
  test("what doesn't fit is refused", async () => {
    const org = organizer(newGuild()), swap = (a: string | RegExp, b: string) => checkPast(db, season7.replace(a, b), org);
    await expect(swap(" | REPLACEMENT", "")).rejects.toThrow(/REPLACEMENT|doesn't follow/);
    await expect(swap(/^43 .*$/m, "43 | RR 152/9 (20) | PS 116/10 (18) | REPLACEMENT")).rejects.toThrow("Match 43: a REPLACEMENT is between the side that lost Qualifier 2 and the side that lost the Eliminator.");
    await expect(swap("Playoff style: Qualifiers and Eliminator (IPL)", "Playoff style: Step by step")).rejects.toThrow(/REPLACEMENT is only for .*IPL/);
    await expect(swap("1 | RR 112/10 (16.3) | DD 74/10 (15.4)", "1 | RR 112/10 (16.3) | DD 74/10 (15.4) | REPLACEMENT")).rejects.toThrow(/Match 1: .*playoffs/);
    await expect(swap("Not counted: SKR", "Not counted: CT")).rejects.toThrow("Not counted: Calgary Titans played in the playoffs, so its matches count.");
    await expect(swap("Not counted: SKR", "Not counted: XX")).rejects.toThrow(/names from the Teams list/);
  });
});

describe("T20 Season 8 and T10 Super Clash, Season 3", () => {
  const compare = (s: State, table: string) => {
    const rows = tableView(s).groups[0]!.rows, theirs = theirTable(table);
    expect(rows.map(r => [shortNames.get(r.team.name), r.played, r.won, r.lost, r.points].join(" "))).toEqual(theirs.map(t => t.slice(0, 5).join(" ")));
    expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![5])) > 0.0051).map(r => `${r.team.name} ${r.rate}`)).toEqual([]);
  };
  const playoffs = (s: State) => s.matches.filter(m => m.stage === "knockout").map(m => `${matchLabel(s, m)}: ${resultText(s, m, m.result)!.replace(/ \(.*/, "")}`).sort();
  test("Season 8 matches the organizer's table, and three matches gave nobody points", async () => {
    const { s } = await add(season8);
    compare(s, season8Table);
    expect(ends(s)).toEqual(["Mumbai Mahayoddhas", "Surrey Knight Riders"]);
    expect([s.past!.from, s.finishedAt, s.settings.season]).toEqual([noon("2025-05-08"), noon("2025-07-12"), 8]);
    expect(text(s, 31)).toMatch(/^Mumbai Mahayoddhas won by 3 runs/);
    expect(playoffs(s)).toEqual(["Eliminator: Surrey Knight Riders won by 5 wickets", "Final: Mumbai Mahayoddhas won by 90 runs", "Qualifier 1: Mumbai Mahayoddhas won by 3 wickets", "Qualifier 2: Surrey Knight Riders won by 42 runs"]);
    expect(s.past!.notes.slice(3)).toEqual(["Never finished, so nobody got points: Karachi Karazies v Punjab Stars.", "Never played, so nobody got points: Punjab Stars v Houston Hitters, Punjab Stars v Bay Area Battalions."]);
  });
  test("T10 Season 3 matches the organizer's table, with Karachi's matches cancelled", async () => {
    const { s, guild, tid } = await add(t10Season3), kk = s.seeds.find(x => seedName(s, x.seed) === "Karachi Karazies")!;
    compare(s, t10Season3Table);
    expect(ends(s)).toEqual(["Mumbai Mahayoddhas", "Surrey Knight Riders"]);
    expect([s.past!.from, s.finishedAt, s.settings.season]).toEqual([noon("2025-07-23"), noon("2025-09-12"), 3]);
    expect(playoffs(s)).toEqual(["Eliminator: Coventry Crusaders won by 40 runs", "Final: Mumbai Mahayoddhas won by 12 runs", "Qualifier 1: Mumbai Mahayoddhas won by 3 wickets", "Qualifier 2: Surrey Knight Riders won by 15 runs"]);
    expect(tableView(s).note).toBe("Not in the table: Karachi Karazies. Their matches don't count.");
    const cancelled = fixturesView(s).sections.find(x => x.title === "Cancelled matches, not counted")!;
    expect(cancelled.matches.map(m => m.note)).toEqual(["Surrey Knight Riders won by 45 runs", "Never finished, not counted"]);
    expect([kk.withdrawn, rateTournament(s).has(kk.seed), rateTournament(s).size]).toEqual(["void", false, 6]);
    expect(await cabinet(db, guild, kk.team!)).toMatchObject({ won: 0, lost: 0 });
    const stats = await statistics(db, guild, { tournament: tid });
    expect(stats.averages.map(a => a.team.name)).not.toContain("Karachi Karazies");
    expect(stats.lowest.map(x => x.runs)).not.toContain(54);
    expect(s.past!.notes.slice(2)).toEqual(["Never finished, so nobody got points: Mumbai Mahayoddhas v Karachi Karazies.", "Never played, so nobody got points: Mumbai Mahayoddhas v Surrey Knight Riders, Mumbai Mahayoddhas v Bay Area Battalions."]);
  });
});

describe("40 Over Season 3", () => {
  test("matches the organizer's table, and Calgary keep their one win and their place", async () => {
    const { s, guild } = await add(fortyOver3), rows = tableView(s).groups[0]!.rows, theirs = theirTable(fortyOver3Table);
    expect(rows.map(r => [shortNames.get(r.team.name), r.played, r.won, r.lost, r.points].join(" "))).toEqual(theirs.map(t => t.slice(0, 5).join(" ")));
    expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![5])) > 0.0051).map(r => `${r.team.name} ${r.rate}`)).toEqual([]);
    expect(await cabinet(db, guild, await teamId(guild, "Calgary Titans"))).toMatchObject({ won: 1, lost: 0 });
    expect([s.past!.from, s.finishedAt, s.settings.season]).toEqual([noon("2025-08-30"), noon("2025-11-05"), 3]);
  });
  test("Punjab Stars play the semi-final from 7th, and the notes say who was due", async () => {
    const { s } = await add(fortyOver3);
    expect(ends(s)).toEqual(["Coventry Crusaders", "Rajasthan Raptors"]);
    expect(bracketView(s)!.rounds.map(r => [r.title, r.matches.map(m => m!.note).sort()])).toEqual([["Semi-finals", ["Coventry Crusaders won by 16 runs", "Rajasthan Raptors won by 115 runs"]], ["Final", ["Coventry Crusaders won by 75 runs"]]]);
    const semis = s.matches.filter(m => m.stage === "knockout" && m.round === 1).map(m => [m.home, m.away!].map(x => seedName(s, x)).sort().join(" v ")).sort();
    expect(semis).toEqual(["Coventry Crusaders v Mumbai Mahayoddhas", "Punjab Stars v Rajasthan Raptors"]);
    expect(s.past!.notes.slice(2)).toEqual(["By the table, the first knockout matches would have been Rajasthan Raptors v Coventry Crusaders and Mumbai Mahayoddhas v Punjabi Patanders.",
      "Never finished, so nobody got points: Calgary Titans v Surrey Knight Riders.", "Never played, so nobody got points: Calgary Titans v Rajasthan Raptors, Calgary Titans v Punjab Stars."]);
    expect(finalPlaces(s).get(s.seeds.find(x => seedName(s, x.seed) === "Punjab Stars")!.seed)).toBe(3.5);
  });
  test("correcting a semi-final afterwards keeps Punjab Stars in it", async () => {
    const { s, org, again } = await add(fortyOver3), semis = (x: State) => x.matches.filter(m => m.stage === "knockout" && m.round === 1).map(m => [m.home, m.away!].map(y => seedName(x, y)).sort().join(" v ")).sort();
    const m = s.matches.find(x => x.stage === "knockout" && x.round === 1 && [x.home, x.away!].some(y => seedName(s, y) === "Punjab Stars"))!, rr = [{ runs: 257, wickets: 9, balls: 240 }], ps = [{ runs: 141, wickets: 10, balls: 143 }];
    const side = seedName(s, m.home) === "Rajasthan Raptors" ? "home" : "away";
    await submit(db, m.id, { kind: "played", score: { battedFirst: side, home: side === "home" ? rr : ps, away: side === "home" ? ps : rr } }, org, seeded(1));
    const after = await again();
    expect([ends(after), semis(after)]).toEqual([["Coventry Crusaders", "Rajasthan Raptors"], semis(s)]);
  });
  test("Punjabi Patanders and Punjab Stars stay two teams, each with its owner", async () => {
    const guild = newGuild();
    await add(season8, guild); await add(fortyOver3, guild);
    expect((await rows("SELECT name, owner_name FROM teams WHERE guild = ? AND name LIKE 'Punjab%' ORDER BY name", guild)).map(r => [r.name, r.owner_name])).toEqual([["Punjab Stars", "MD PS"], ["Punjabi Patanders", "Harshaib"]]);
  });
});

describe("T20 Season 9", () => {
  test("matches the organizer's table for the seven teams that played", async () => {
    const { s } = await add(season9), rows = tableView(s).groups[0]!.rows, theirs = theirTable(season9Table).filter(t => t[0] !== "SKR");
    expect(rows.map(r => [shortNames.get(r.team.name), r.played, r.won, r.lost, r.points].join(" "))).toEqual(theirs.map(t => t.slice(0, 5).join(" ")));
    expect(rows.filter((r, i) => Math.abs(Number(r.rate) - Number(theirs[i]![5])) > 0.0051).map(r => `${r.team.name} ${r.rate}`)).toEqual([]);
    expect([ends(s), winnerView(s)!.how, s.past!.from, s.finishedAt, s.settings.season]).toEqual([["Mumbai Mahayoddhas", "Calgary Titans"], "Mumbai Mahayoddhas won by 46 runs", noon("2026-01-12"), noon("2026-03-11"), 9]);
    expect(bracketView(s)!.rounds.map(r => r.matches.map(x => x!.note))).toEqual([["Mumbai Mahayoddhas won by 7 wickets", "Punjab Stars won by 2 wickets"], ["Calgary Titans won by 137 runs"], ["Mumbai Mahayoddhas won by 46 runs"]]);
    expect(s.past!.notes.slice(4)).toEqual(["Never played, so nobody got points: Coventry Crusaders v Bay Area Battalions."]);
  });
  test("Surrey, who never played, get no tournament and no rating from it", async () => {
    const guild = newGuild();
    await add(season8, guild);
    const id = await teamId(guild, "Surrey Knight Riders"), before = await cabinet(db, guild, id), { s } = await add(season9, guild), after = await cabinet(db, guild, id);
    expect([before.tournaments, after.tournaments, rateTournament(s).size]).toEqual([1, 1, 7]);
    expect([after.won, after.lost]).toEqual([before.won, before.lost]);
  });
  test("San Remo's missing owner is pointed out, and nobody is guessed", async () => {
    const org = organizer(newGuild()), c = await checkPast(db, season9, org);
    expect(c.warnings).toContain("No owner is given for San Remo Facebook Party.");
    await addPast(db, season9, org);
    expect((await rows("SELECT owner_name FROM teams WHERE guild = ? AND name = 'San Remo Facebook Party'", org.guild))[0].owner_name).toBeNull();
  });
});

test("a season and a trophy are kept, and only what is written", async () => {
  const org = organizer(newGuild()), settings = async (text: string) => (await load(db, org.guild, await addPast(db, text, org))).settings;
  const plain = test2.replace(/^(Season|Trophy): .*\n/gm, ""), more = (lines: string, name: string) => plain.replace("Tournament: Test 2", `Tournament: ${name}\n${lines}`);
  expect(await settings(plain)).toMatchObject({ season: null, trophy: "format" });
  expect(await settings(more("Season: 4\nTrophy: World Cup edition", "A"))).toMatchObject({ season: 4, trophy: "WORLD" });
  // "IPL edition" is what it was called first, so files written then still work.
  for (const [i, name] of ["IPLxPSL edition", "iplxpsl edition", "IPL edition"].entries()) expect(await settings(more(`Trophy: ${name}`, `Edition ${i}`))).toMatchObject({ trophy: "IPL" });
  expect((await checkPast(db, more("Season: 2\nTrophy: IPL edition", "E"), org)).trophy).toBe("Test, IPLxPSL edition, Season 2");
  expect(await settings(more("Trophy: Test", "B"))).toMatchObject({ season: null, trophy: "format" });
  await expect(settings(more("Season: four", "C"))).rejects.toThrow(/1 to 99/);
  await expect(settings(more("Trophy: T20", "D"))).rejects.toThrow('"Trophy" can be: Test; IPLxPSL edition; World Cup edition.');
});
test("the organizer's tournaments have their format's trophy and their season", async () => {
  const org = organizer(newGuild()), all = { "The League, Season 2": season2, "The League, Season 3": season3, "The League, Season 6": season6, "The League, Season 7": season7, "The League, Season 8": season8, "The League, Season 9": season9, "Test 2": test2, "Test Championship 3": test3, "T10 Smash, Season 1": t10Real, "T10, Season 2": t10Season2, "T10 Super Clash, Season 3": t10Season3, "Super 40, Season 1": super40, "The League Cup, Season 2": leagueCup2, "40 Over, Season 3": fortyOver3 };
  const got = await Promise.all(Object.values(all).map(t => checkPast(db, t, org)));
  expect(got.map(c => c.trophy)).toEqual(["T20, Season 2", "T20, Season 3", "T20, Season 6", "T20, Season 7", "T20, Season 8", "T20, Season 9", "Test, Season 2", "Test, Season 3", "T10, Season 1", "T10, Season 2", "T10, Season 3", "40 Over, Season 1", "40 Over, Season 2", "40 Over, Season 3"]);
});

test("NOT PLAYED takes no scores and is only for the league", async () => {
  const org = organizer(newGuild());
  await expect(checkPast(db, t10Season2.replace("57 | CC | RR |", "57 | CC 91/7 (10) | RR |"), org)).rejects.toThrow(/Match 57: a match that was never played has no scores/);
  await expect(checkPast(db, leagueCup2.replace("35 | DC | DD |", "35 | DC 15/1 (3.2) | DD |"), org)).rejects.toThrow(/Match 35: .*never finished.*Note/);
  await expect(checkPast(db, t10Season2.replace(/^56 .*$/m, "56 | SS | RR | NOT PLAYED"), org)).rejects.toThrow(/Match 56: .*league/);
});

test("Test Championship 3: the finalists stay as they were, though the usual points say otherwise", async () => {
  const org = organizer(newGuild()), c = await checkPast(db, test3, org), rows = c.table!.groups[0]!.rows;
  expect([c.champion, c.runnerUp, c.how, c.dates, c.results]).toEqual(["Coventry Crusaders", "Surrey Knight Riders", "Coventry Crusaders won by 174 runs", "13 Jul 2024 to 25 Aug 2024", 16]);
  expect(rows.map(r => `${r.team.name} ${r.won}-${r.lost}-${r.drawn}`)).toEqual(["Surrey Knight Riders 4-0-1", "Bay Area Battalions 3-1-1", "Coventry Crusaders 2-0-3", "Punjab Stars 1-3-1", ...rows.slice(4).map(r => `${r.team.name} 1-4-0`)]);
  expect(c.notes).toEqual([expect.stringMatching(/scale isn't remembered/), "By the table, the first knockout matches would have been Surrey Knight Riders v Bay Area Battalions."]);
  const s = await load(db, org.guild, await addPast(db, test3, org)), final = s.matches.find(m => m.stage === "knockout")!;
  expect([final.home, final.away].map(x => entryOf(s, x!)!.name).sort()).toEqual(["Coventry Crusaders", "Surrey Knight Riders"]);
});

test("five-team playoffs can be listed in any order they could be played in", async () => {
  const [e1, q1, e2, ...rest] = season6.slice(season6.indexOf("Playoffs\n") + 9).split("\n").filter(l => /^\d/.test(l)), top = season6.slice(0, season6.indexOf("Playoffs\n") + 9), org = organizer(newGuild());
  for (const order of [[q1, e1, e2], [e1, e2, q1]]) expect((await checkPast(db, top + [...order, ...rest].join("\n"), org)).champion).toBe("Surrey Knight Riders");
  await expect(checkPast(db, top + [e1, q1, e2, rest[1]].join("\n"), org)).rejects.toThrow(/Match 58/);
  await expect(checkPast(db, top + [e1, q1, e2].join("\n"), org)).rejects.toThrow(/no winner yet|more matches/);
});
