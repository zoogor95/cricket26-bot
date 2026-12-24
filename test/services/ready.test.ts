import { expect, test } from "vitest";
import { ranking } from "../../src/services/cabinet.ts";
import { addPast, checkPast } from "../../src/services/past.ts";
import { statistics } from "../../src/services/stats.ts";
import { db, newGuild, organizer } from "../helpers.ts";

const files = Object.values((import.meta as any).glob("../../past-tournaments/ready/*.txt", { query: "?raw", import: "default", eager: true })) as string[];
const over = (t: string) => /^Finished: .*?(\S+)$/m.exec(t)![1]!;

test("the server's 19 past tournaments load, and give every team its known titles", async () => {
  const boss = organizer(newGuild()), season = (l: { format: string; season: number | null }[]) => l.map(t => `${t.format}${t.season}`).sort();
  expect(files).toHaveLength(19);
  for (const t of files.sort((a, b) => over(a).localeCompare(over(b)))) {
    expect((await checkPast(db, t, boss)).warnings.filter(w => /owner|belongs/i.test(w))).toEqual([]);
    await addPast(db, t, boss);
  }
  const all = await ranking(db, boss.guild), titles = Object.fromEntries(all.filter(t => t.trophies.length || t.runnerUps.length).map(t => [t.name, [season(t.trophies), season(t.runnerUps)]]));
  expect(titles).toEqual({
    "Seattle Strikers": [["T202", "T204", "T205", "TEST2"], ["FORTY2", "T102", "T203", "T206"]],
    "Bay Area Battalions": [["FORTY1", "T201", "TEST1"], ["T202"]],
    "Coventry Crusaders": [["FORTY2", "FORTY3", "TEST3"], []],
    "Mumbai Mahayoddhas": [["T103", "T208", "T209"], []],
    "Surrey Knight Riders": [["T101", "T206"], ["FORTY1", "T103", "T208", "TEST2", "TEST3"]],
    "Rajasthan Raptors": [["T102"], ["FORTY3", "T207"]],
    "Beast Bashers": [["T203"], ["T101"]],
    "Calgary Titans": [["T207"], ["T209"]],
    "Karachi Karazies": [["T2010"], []],
    "Punjab Stars": [[], ["T2010"]],
  });
  // Worked out separately from the files, not by the bot.
  const { chases } = await statistics(db, boss.guild, {}), of = (name: string) => { const r = chases.find(x => x.team.name === name)!; return [r.chasing.won, r.chasing.of, r.defending.won, r.defending.of]; };
  expect(["Mumbai Mahayoddhas", "Seattle Strikers", "Surrey Knight Riders", "Karachi Karazies"].map(of)).toEqual([[7, 10, 20, 24], [17, 27, 33, 39], [23, 40, 35, 51], [6, 29, 7, 25]]);
  for (const [format, won, played] of [["FORTY", 42, 67], ["T20", 156, 262], ["T10", 64, 130]] as const) {
    const all = (await statistics(db, boss.guild, { format })).chases, sum = (f: (r: (typeof all)[number]) => number) => all.reduce((n, r) => n + f(r), 0);
    expect([format, sum(r => r.defending.won), sum(r => r.defending.of), sum(r => r.chasing.won), sum(r => r.chasing.of)]).toEqual([format, won, played, played - won, played]);
  }
}, 120000);
