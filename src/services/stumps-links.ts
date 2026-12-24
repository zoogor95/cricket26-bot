import { RuleError } from "../core/model.ts";
import { history, mustOrganize, type Actor } from "./store.ts";

export const letters = (t: string) => t.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** A tournament in Stumps, and the one here that it is. null is one that's only in Stumps, so it's non-ranked. fixed means they share a name. */
export type StumpsTournament = { name: string; games: number; tournament: number | null; fixed: boolean };

export async function stumpsTournaments(db: D1Database, guild: string): Promise<StumpsTournament[]> {
  const [names, here, links] = await db.batch<any>([
    db.prepare("SELECT tournament AS name, sum(status = 'completed') AS games FROM stumps_games WHERE tournament IS NOT NULL GROUP BY tournament ORDER BY max(played_at) DESC, tournament DESC"),
    db.prepare("SELECT id, name FROM tournaments WHERE guild = ? AND status != 'cancelled' ORDER BY id").bind(guild),
    db.prepare("SELECT l.name, l.tournament FROM stumps_links l JOIN tournaments t ON t.id = l.tournament WHERE t.guild = ? AND t.status != 'cancelled'").bind(guild)]);
  const same = new Map(here!.results.map(t => [letters(t.name), t.id as number])), linked = new Map(links!.results.map(l => [l.name, l.tournament as number]));
  return names!.results.map(({ name, games }) => ({ name, games, tournament: same.get(letters(name)) ?? linked.get(name) ?? null, fixed: same.has(letters(name)) }));
}

/** Says which tournament here one in Stumps is, or that it's none of them. */
export async function linkStumps(db: D1Database, name: string, tournament: number | null, actor: Actor): Promise<void> {
  mustOrganize(actor);
  if (!(await db.prepare("SELECT 1 FROM stumps_games WHERE tournament = ? LIMIT 1").bind(name).first())) throw new RuleError("I couldn't find that tournament in Stumps.");
  const to = tournament === null ? null : await db.prepare("SELECT name FROM tournaments WHERE id = ? AND guild = ?").bind(tournament, actor.guild).first<string>("name");
  if (tournament !== null && !to) throw new RuleError("I couldn't find that tournament in this server.");
  await db.batch([tournament === null ? db.prepare("DELETE FROM stumps_links WHERE name = ?").bind(name) : db.prepare("INSERT INTO stumps_links (name, tournament) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET tournament = ?2").bind(name, tournament),
    history(db, actor, "Stumps tournament sorted", { ...(tournament === null ? {} : { tournament }), label: name, after: to ?? "Non-ranked" })]);
}
