import { guildOf, noteProblem } from "./announce.ts";
import { postMessage } from "./api.ts";
import { channelOf } from "./channels.ts";

/** What members will notice in one update. An id is never reused or changed, because it records what has been posted. */
export type Release = { id: string; title: string; lines: string[] };

/** Newest first. Add one for every update people will notice. An update without one posts nothing. */
export const RELEASES: Release[] = [
  { id: "2026-12-24-live", title: "Live scores, and ranked and overall stats", lines: [
    "When a game starts in Stumps, the post that pings both players now shows the live score and keeps updating until the game ends.",
    "If the scorer goes back and fixes something, the score here is corrected too, even after the game.",
    "Tournaments are now ranked or non-ranked. Only ranked ones count for trophies, rankings and `/stats`. Choose Overall in `/stats` to include series and friendlies too."] },
  { id: "2026-12-24-first", title: "Scores from Stumps, and pick your stats", lines: [
    "Finished games in the Stumps app are now added here automatically. I check every minute. The tournament needs the same name in Stumps.",
    "When a game starts in Stumps, its fixture is posted and both players are pinged.",
    "`/stats` now asks which stat you want and posts only that one: highest scores, lowest scores, average totals, or chasing and defending.",
    "Chasing and defending is new. It shows how often each team wins batting second and batting first.",
    "New features will be announced here from now on."] },
];

const text = (r: Release) => `**Night Watchman update: ${r.title}**\n${r.lines.map(l => `- ${l}`).join("\n")}`;

/** Tells one server, each run, about updates it hasn't heard of. A server's first post is only the newest. */
export async function postRelease(env: Env, all: Release[] = RELEASES): Promise<void> {
  const newest = all[0]?.id;
  if (!newest) return;
  const due = await env.DB.prepare("SELECT g.id, m.value AS last FROM guilds g LEFT JOIN meta m ON m.key = 'release ' || g.id WHERE g.channel IS NOT NULL AND m.value IS NOT ?1 LIMIT 1").bind(newest).first<{ id: string; last: string | null }>();
  if (!due) return;
  const key = `release ${due.id}`;
  // Claimed first, so two runs can't both post it.
  if (!(await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2 WHERE value != ?2 RETURNING 1").bind(key, newest).first())) return;
  const heard = all.findIndex(r => r.id === due.last), fresh = heard < 0 ? all.slice(0, 1) : all.slice(0, heard), guild = await guildOf(env.DB, due.id), channel = channelOf(guild, "updates")!;
  let content = fresh.map(text).reverse().join("\n\n");
  if (content.length > 2000) content = text(all[0]!);
  // The nonce makes Discord ignore a repeat, if it did post but its answer got lost.
  const r = await postMessage(env, channel, { content }, { nonce: `up-${newest}` });
  if (r.ok) return;
  if (r.status === 0 || r.status === 429 || r.status >= 500) await (due.last === null ? env.DB.prepare("DELETE FROM meta WHERE key = ?").bind(key) : env.DB.prepare("UPDATE meta SET value = ?2 WHERE key = ?1").bind(key, due.last)).run();
  else await noteProblem(env.DB, due.id, channel);
}
