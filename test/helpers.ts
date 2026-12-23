import { env } from "cloudflare:test";
import type { Format, Rng, Structure } from "../src/core/model.ts";
import type { Settings } from "../src/core/settings.ts";
import { generateFixtures, drawNext } from "../src/services/draw.ts";
import { addTeams, assign, createTournament } from "../src/services/setup.ts";
import type { Actor } from "../src/services/store.ts";

export const db = env.DB;
let guilds = 0;
export const newGuild = () => `guild-${++guilds}-${crypto.randomUUID()}`;
export const organizer = (guild: string): Actor => ({ id: "org", name: "Organizer", organizer: true, guild });
export const player = (guild: string, n: number): Actor => ({ id: `p${n}`, name: `Player ${n}`, organizer: false, guild });
/** Repeatable random numbers (mulberry32). */
export const seeded = (a: number): Rng => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
export const rows = async <T = any>(sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).all<T>()).results;

export type Setup = { teams?: number; structure?: Structure; format?: Format; settings?: Partial<Settings>; draw?: boolean; guild?: string; name?: string };
/** A tournament of Team 1, Team 2... held by Player 1, Player 2..., with fixtures and, unless draw is false, seeds drawn. */
export async function ready({ teams = 4, structure = "RR", format = "T20", settings, draw = true, guild = newGuild(), name = "Cup" }: Setup = {}) {
  const org = organizer(guild), rng = seeded(teams * 31 + 7);
  const tid = await createTournament(db, { name, format, structure, settings }, org);
  const added = await addTeams(db, tid, Array.from({ length: teams }, (_, i) => `Team ${i + 1}`).join(","), org);
  for (const [i, t] of added.entries()) await assign(db, tid, t.id, { id: `p${i + 1}`, name: `Player ${i + 1}` }, org);
  await generateFixtures(db, tid, org, rng);
  if (draw) for (let i = 0; i < teams; i++) await drawNext(db, tid, org, rng);
  return { guild, org, tid, rng, teams: added };
}
