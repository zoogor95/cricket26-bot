import { queueCard } from "../cards/jobs.ts";
import { bracketView, fixturesView, rankingView, resultView, tableView, winnerView, type View } from "../cards/views.ts";
import type { Style } from "../cards/html.ts";
import type { Event } from "../services/progress.ts";
import { isFinal, sideName } from "../services/progress.ts";
import { runningRanking } from "../services/ranking.ts";
import { entryOf, load, seedName, type Match, type State } from "../services/store.ts";
import { postMessage, type Message } from "./api.ts";
import { channelFor, channelOf } from "./channels.ts";
import { button, row, say, type Guild } from "./interaction.ts";

export async function guildOf(db: D1Database, id: string): Promise<Guild> {
  const g = await db.prepare("SELECT id, organizer_role, channel, post_problem, channels FROM guilds WHERE id = ?").bind(id).first<Omit<Guild, "channels"> & { channels: string }>();
  return g ? { ...g, channels: JSON.parse(g.channels) } : { id, organizer_role: null, channel: null, post_problem: null, channels: {} };
}
export const noteProblem = (db: D1Database, guild: string, channel: string | null) => db.prepare("UPDATE guilds SET post_problem = ? WHERE id = ?").bind(channel, guild).run();

const styleOf = (s: State, m: Match): Style => (s.settings.broadcastResults || isFinal(s, m) ? "broadcast" : "night");
const versus = (s: State, m: Match) => `${say(sideName(s, m, "home"))} v ${say(sideName(s, m, "away"))}`;
const players = (s: State, m: Match) => [m.home, m.away].flatMap(x => (x === null ? [] : entryOf(s, x)?.playerId ?? []));

/** Posts plain text to the tournament channel, calling the organizers. Remembers a failure for the next organizer to see. Returns false if trying again later could work. */
export async function callOrganizers(env: Env, guild: Guild, m: Message, nonce?: string): Promise<boolean> {
  if (!guild.channel) return true;
  const role = guild.organizer_role, r = await postMessage(env, guild.channel, { ...m, content: `${role ? `<@&${role}> ` : ""}${m.content}`, roles: role ? [role] : [] }, { nonce });
  if (r.ok) return true;
  await noteProblem(env.DB, guild.id, guild.channel);
  return r.status !== 0 && r.status !== 429 && r.status < 500;
}

/** Queues the card for a score that needs confirming. */
export async function askToConfirm(env: Env, guild: Guild, tid: number, submission: number): Promise<void> {
  const s = await load(env.DB, guild.id, tid), x = s.submissions.find(q => q.id === submission), m = s.matches.find(q => q.id === x?.matchId);
  if (!x || !m || !guild.channel) return;
  const opponent = x.side && entryOf(s, x.side === "home" ? m.away! : m.home), id = opponent?.playerId;
  await queueCard(env.DB, { guild: guild.id, channel: channelOf(guild, "results")!, view: resultView(s, m, x.result, true), style: styleOf(s, m), message: {
    content: id ? `<@${id}>, is this right? Entered by ${say(x.byName)}.` : `Entered by ${say(x.byName)}. Nobody holds the other team, so an organizer needs to confirm it.`,
    users: id ? [id] : [], components: [row(button("Confirm", `ok:${submission}`, 3), button("Dispute", `no:${submission}`, 4))] } });
}

/** Posts the fixture of a game that has just started, calling both players. The post goes on to show the live score. */
export async function gameOn(env: Env, guild: Guild, s: State, m: Match, live: string): Promise<void> {
  const view = fixturesView(s, x => x.id === m.id, "Game on"), channel = channelFor(guild, view), name = (side: "home" | "away") => { const id = entryOf(s, m[side]!)?.playerId; return id ? `<@${id}>` : say(sideName(s, m, side)); };
  if (channel) await queueCard(env.DB, { guild: guild.id, channel, view, style: "night", live, message: { content: `Game on! ${name("home")} v ${name("away")}`, users: players(s, m) } });
}

/** Tells the server's channels what a change led to. */
export async function announce(env: Env, guild: Guild, tid: number, events: Event[]): Promise<void> {
  if (!guild.channel || !events.length) return;
  const s = await load(env.DB, guild.id, tid), find = (id: number) => s.matches.find(m => m.id === id);
  const post = (view: View | null, style: Style = "night", message?: Pick<Message, "content" | "users">, channel = view && channelFor(guild, view)) => (view ? queueCard(env.DB, { guild: guild.id, channel: channel!, view, style, message }) : undefined);
  const results = events.filter(e => e.type === "result");
  // A withdrawal can settle many matches at once. One fixtures card covers them.
  if (results.length > 2) { const ids = new Set(results.map(e => e.matchId)); await post(fixturesView(s, m => ids.has(m.id), "Results"), "night", undefined, channelOf(guild, "results")); }
  else for (const e of results) { const m = find(e.matchId); if (m?.result) await post(resultView(s, m), styleOf(s, m)); }
  if (events.some(e => e.type === "table")) await post(tableView(s));
  for (const e of events) {
    if (e.type === "round" && e.stage === "knockout") {
      const now = s.matches.filter(m => m.stage === "knockout" && m.round === e.round), users = [...new Set(now.filter(m => m.away !== null && !m.result).flatMap(m => players(s, m)))];
      await post(fixturesView(s, m => m.round === e.round && (m.stage === "knockout" || m.stage === "third"), "Next round"), "night",
        { content: `${e.redrawn ? "The knockouts have changed after a correction. " : ""}${users.map(u => `<@${u}>`).join(" ")} you're up next.`, users });
      if (now.length > 1) await post(bracketView(s));
    }
    if (e.type === "round" && e.stage === "playin") {
      const users = s.matches.filter(m => m.stage === "playin" && !m.result).flatMap(m => players(s, m));
      await post(fixturesView(s, m => m.stage === "playin", "Next match"), "night", { content: `${users.map(u => `<@${u}>`).join(" ")} you meet for the last place in the second stage.`, users });
    }
    if (e.type === "second") {
      const users = [...new Set(s.matches.filter(m => m.stage === "second" && !m.result).flatMap(m => players(s, m)))];
      await post(fixturesView(s, m => m.stage === "second", "Second stage"), "night", { content: `${e.redrawn ? "The second stage has changed after a correction. " : ""}${users.map(u => `<@${u}>`).join(" ")} you're through to the second stage.`, users });
    }
    if (e.type === "won") {
      await post(winnerView(s));
      if (!s.settings.ranked) continue;
      const all = await runningRanking(env.DB, guild.id), own = await runningRanking(env.DB, guild.id, s.format);
      // Until a second format is played, both rankings are the same.
      if (JSON.stringify(all) !== JSON.stringify(own)) await post(rankingView(own, s.format));
      await post(rankingView(all));
    }
    if (e.type !== "needsOrganizer") continue;
    if (e.reason === "level") await callOrganizers(env, guild, { content: `These teams are level after every tie-break: ${e.seeds.map(x => say(seedName(s, x))).join(", ")}. Put them in order with \`/table settle\`.` });
    else {
      const m = find(e.matchId), open = s.submissions.find(x => x.matchId === e.matchId);
      if (m && e.reason === "knockout") await callOrganizers(env, guild, { content: `${versus(s, m)} has no winner. Choose who goes through with \`/result decide\`.` });
      if (m && e.reason === "dispute" && open) await callOrganizers(env, guild, { content: `The score for ${versus(s, m)} is disputed. Accept it, throw it out, or enter the right one with \`/result edit\`.`,
        components: [row(button("Accept the score", `ok:${open.id}`, 3), button("Throw it out", `rej:${open.id}`, 4))] });
    }
  }
}
