import { env } from "cloudflare:test";
import { expect, test } from "vitest";
import exportsFile from "../fixtures/page-exports.json";
import worker from "../../src/index.ts";
import { importTournament } from "../../src/services/transfer.ts";
import { addTeams, createTournament, setImage } from "../../src/services/setup.ts";
import { load } from "../../src/services/store.ts";
import { STARTER_TEAMS, addStarterTeams } from "../../src/starter/teams.ts";
import { db, newGuild, organizer, rows, seeded } from "../helpers.ts";

test("the server's 11 teams are ready, once, with logos", async () => {
  const org = organizer(newGuild());
  expect(await addStarterTeams(db, org)).toBe(11);
  expect(await addStarterTeams(db, org)).toBe(0);
  const all = await rows("SELECT name, image FROM teams WHERE guild = ? ORDER BY id", org.guild);
  expect(all.map(t => t.name)).toEqual(["Karachi Karazies", "Surrey Knight Riders", "Rajasthan Raptors", "Coventry Crusaders", "Seattle Strikers", "Punjab Stars", "Bay Area Battalions", "Calgary Titans", "Houston Hitters", "DC Chargers", "Mumbai Mahayoddhas"]);
  for (const t of all) {
    const r = await worker.fetch(new Request(`https://bot.test/i/${t.image}`) as any, env, {} as any), b = new Uint8Array(await r.arrayBuffer());
    expect([r.status, r.headers.get("content-type"), [...b.slice(1, 4)]]).toEqual([200, "image/png", [80, 78, 71]]);
    expect(b.length).toBeLessThan(60_000);
  }
});
test("short names lead to the full team", async () => {
  const org = organizer(newGuild());
  await addStarterTeams(db, org);
  const tid = await createTournament(db, { name: "Cup", format: "T20", structure: "RR" }, org);
  expect((await addTeams(db, tid, "kk, CC, PS, MM, HH, BAB", org)).map(t => t.name)).toEqual(["Karachi Karazies", "Coventry Crusaders", "Punjab Stars", "Mumbai Mahayoddhas", "Houston Hitters", "Bay Area Battalions"]);
  expect(new Set(STARTER_TEAMS.map(t => t.short)).size).toBe(11);
});
test("the page's tournament joins them up", async () => {
  const org = organizer(newGuild()), data = structuredClone(exportsFile.five.data) as any;
  [...data.players, ...data.pool].forEach((p: any, i: number) => { if (p.team) p.team = ["KK", "CC", "PS", "MM", "HH", "BAB"][i]; });
  await addStarterTeams(db, org);
  const s = await load(db, org.guild, await importTournament(db, JSON.stringify(data), {}, org, seeded(1)));
  expect(s.entries.map(e => e.name)).toContain("Karachi Karazies");
  expect(await rows("SELECT 1 FROM teams WHERE guild = ?", org.guild)).toHaveLength(11);
});
test("a team that already exists is left alone, and a logo can be replaced", async () => {
  const org = organizer(newGuild()), tid = await createTournament(db, { name: "Cup", format: "T20", structure: "RR" }, org), [t] = await addTeams(db, tid, "KK", org);
  expect(await addStarterTeams(db, org)).toBe(11);
  expect((await rows("SELECT name FROM teams WHERE id = ?", t!.id))[0].name).toBe("KK");
  const [r] = await rows("SELECT id FROM teams WHERE guild = ? AND name = 'Punjab Stars'", org.guild);
  await setImage(db, { team: r.id }, null, org);
  expect((await rows("SELECT image FROM teams WHERE id = ?", r.id))[0].image).toBeNull();
});
