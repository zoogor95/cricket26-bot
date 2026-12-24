import { RuleError } from "../core/model.ts";
import type { View } from "../cards/views.ts";
import { history } from "../services/store.ts";
import { postMessage } from "./api.ts";
import type { Act } from "./actions.ts";
import type { Guild } from "./interaction.ts";

/** What can have a channel of its own. Anything without one goes to the main channel from /setup. */
export const TOPICS = {
  fixtures: { name: "Fixtures", about: "New tournaments, the draw, fixtures and match conditions" },
  results: { name: "Results", about: "Scores, scores to confirm and screenshots" },
  tables: { name: "Tables", about: "Standings and knockout brackets" },
  hall: { name: "Hall of fame", about: "Champions and the rankings after a tournament ends" },
  updates: { name: "Bot updates", about: "What's new in Night Watchman, when an update goes live" },
} as const;
export type Topic = keyof typeof TOPICS;
export const TOPIC_KEYS = Object.keys(TOPICS) as Topic[];

const TOPIC_OF: Record<View["kind"], Topic> = { announcement: "fixtures", draw: "fixtures", fixtures: "fixtures", conditions: "fixtures", result: "results", table: "tables", bracket: "tables", winner: "hall", ranking: "hall", cabinet: "hall", stats: "hall" };
export const channelOf = (g: Guild, topic: Topic): string | null => g.channel && (g.channels[topic] ?? g.channel);
export const channelFor = (g: Guild, view: View): string | null => channelOf(g, TOPIC_OF[view.kind]);

export const cannotPost = (channel: string) => `I can't post in ${channel}. Give me View Channel, Send Messages, Embed Links and Attach Files there, or choose another channel with \`/setup\` or \`/channels\`. Everything entered is saved.`;

/** Changes some topics' channels, saying hello in each new one first. One that refuses keeps its old channel. label is how to name a channel to whoever asked. */
export async function setChannels(c: Act, want: Partial<Record<Topic, string>>, label: (id: string) => string): Promise<void> {
  if (!c.guild.channel) throw new RuleError("Run /setup first.");
  const next = { ...c.guild.channels }, moved = new Map<string, Topic[]>(), refused: string[] = [];
  for (const t of TOPIC_KEYS) {
    const to = want[t];
    if (!to || to === channelOf(c.guild, t)) continue;
    if (to === c.guild.channel) delete next[t]; else moved.set(to, [...(moved.get(to) ?? []), t]);
  }
  for (const [channel, topics] of moved) {
    const names = topics.map((t, i) => (i ? TOPICS[t].name.toLowerCase() : TOPICS[t].name)).join(", ").replace(/, ([^,]*)$/, " and $1");
    if ((await postMessage(c.env, channel, { content: `${names} will be posted here.` })).ok) for (const t of topics) next[t] = channel;
    else refused.push(cannotPost(label(channel)));
  }
  const text = JSON.stringify(next);
  if (text !== JSON.stringify(c.guild.channels)) await c.db.batch([c.db.prepare("UPDATE guilds SET channels = ? WHERE id = ?").bind(text, c.guild.id), history(c.db, c.actor, "channels changed")]);
  c.guild.channels = next;
  if (refused.length) throw new RuleError(refused.join("\n"));
}

/** Posts someone's own words as the bot. everyone notifies the whole server, if the bot has that permission. */
export async function postAnnouncement(c: Act, channel: { id: string; name: string }, text: string, everyone: boolean): Promise<void> {
  const content = everyone ? `@everyone\n${text}` : text;
  if (content.length > 2000) throw new RuleError(`That is ${content.length} characters. Discord allows 2,000.`);
  const r = await postMessage(c.env, channel.id, { content, everyone });
  if (!r.ok) throw new RuleError(r.status === 403 || r.status === 404 ? `I can't post in #${channel.name}. In Discord, let me view it and send messages there.` : "Discord didn't confirm the post. Look in the channel before you try again.");
  await history(c.db, c.actor, "announcement posted", { label: `#${channel.name}`, after: text }).run();
}
