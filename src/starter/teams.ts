import { keyOf } from "../services/setup.ts";
import { history, type Actor } from "../services/store.ts";
import { LOGOS } from "./logos.ts";

/** The server's own teams. Their logos ship with the bot, under image ids 1 to 11; uploaded images have random ids far above that. */
export const STARTER_TEAMS = [
  ["Karachi Karazies", "KK"], ["Surrey Knight Riders", "SKR"], ["Rajasthan Raptors", "RR"], ["Coventry Crusaders", "CC"], ["Seattle Strikers", "SS"], ["Punjab Stars", "PS"],
  ["Bay Area Battalions", "BAB"], ["Calgary Titans", "CT"], ["Houston Hitters", "HH"], ["DC Chargers", "DC"], ["Mumbai Mahayoddhas", "MM"],
].map(([name, short], i) => ({ name: name!, short: short!, image: i + 1 }));

export function starterLogo(id: number): { type: string; bytes: Uint8Array } | null {
  const t = STARTER_TEAMS.find(x => x.image === id);
  return t ? { type: "image/png", bytes: Uint8Array.from(atob(LOGOS[t.name.toLowerCase().replaceAll(" ", "-")]!), c => c.charCodeAt(0)) } : null;
}

/** Adds the starter teams a server doesn't have yet, with their short names. Returns how many were added. */
export async function addStarterTeams(db: D1Database, actor: Actor): Promise<number> {
  const list = JSON.stringify(STARTER_TEAMS.map(t => ({ ...t, key: keyOf(t.name), alias: keyOf(t.short) })));
  const [added] = await db.batch([
    db.prepare(`INSERT INTO teams (guild, name, key, image) SELECT ?1, j.value->>'name', j.value->>'key', j.value->>'image' FROM json_each(?2) j
      WHERE NOT EXISTS (SELECT 1 FROM team_aliases a WHERE a.guild = ?1 AND a.key = j.value->>'key') ORDER BY j.key ON CONFLICT (guild, key) DO NOTHING RETURNING name`).bind(actor.guild, list),
    // A short name that is already a team of its own stays that team.
    db.prepare(`INSERT OR IGNORE INTO team_aliases (guild, key, team_id) SELECT ?1, j.value->>'alias', t.id FROM json_each(?2) j JOIN teams t ON t.guild = ?1 AND t.key = j.value->>'key'
      WHERE NOT EXISTS (SELECT 1 FROM teams x WHERE x.guild = ?1 AND x.key = j.value->>'alias')`).bind(actor.guild, list),
  ]);
  const n = added!.results.length;
  if (n) await history(db, actor, "starter teams added", { after: (added!.results as { name: string }[]).map(t => t.name).join(", ") }).run();
  return n;
}
