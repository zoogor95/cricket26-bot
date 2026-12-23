import { expect, test } from "vitest";
import { ranking } from "../../src/services/cabinet.ts";
import { addPast, checkPast } from "../../src/services/past.ts";
import { db, newGuild, organizer } from "../helpers.ts";

const files = Object.values((import.meta as any).glob("../../past-tournaments/ready/*.txt", { query: "?raw", import: "default", eager: true })) as string[];
const over = (t: string) => /between \S+ and (\S+)|^Finished: (?:before |after )?(\S+)/m.exec(t)!.slice(1).find(Boolean)!;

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
}, 120000);
