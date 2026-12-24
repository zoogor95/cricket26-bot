import { env } from "cloudflare:test";
import { vi } from "vitest";
import { runCardJobs, type Clock } from "../../src/cards/jobs.ts";
import { handle } from "../../src/discord/handlers.ts";
import { load, entryOf, type State } from "../../src/services/store.ts";
import { db, ready, seeded, type Setup } from "../helpers.ts";

export type Sent = { method: string; path: string; body: any; file: Blob | null };
export type Who = { id: string; name?: string; roles?: string[]; permissions?: string };
export const boss: Who = { id: "org", name: "Organizer", roles: ["R"] };
export const manager: Who = { id: "mgr", permissions: "32" };
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

export const sent: Sent[] = [];
let now = Date.UTC(2026, 11, 23, 12);
export const clock: Clock = { now: () => now, sleep: async ms => { now += ms; } };
/** Stands in for Discord. refuse decides which posts fail. Files are served from its CDN. */
export function discord(refuse: (s: Sent) => number | null = () => null, files: Record<string, Uint8Array | string> = {}) {
  sent.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    if (files[String(url)] !== undefined) return new Response(files[String(url)] as BodyInit);
    const f = init.body instanceof FormData ? init.body : null;
    const s: Sent = { method: init.method ?? "GET", path: String(url).replace("https://discord.com/api/v10", ""), body: init.body ? JSON.parse((f ? f.get("payload_json") : init.body) as string) : null, file: (f?.get("files[0]") as Blob | null) ?? null };
    sent.push(s);
    const status = refuse(s);
    return status ? Response.json({ message: "no" }, { status }) : Response.json({ id: String(sent.length) });
  });
}
export const testEnv = { ...env, DISCORD_TOKEN: "secret", DISCORD_APP_ID: "app", SITE_URL: "", BROWSER: { quickAction: async () => new Response(PNG) } } as unknown as Env;

/** Database queries made. reply is how many the last interaction needed. */
export const queries = { used: 0, reply: 0, log: [] as string[] };
const realDb = testEnv.DB;
(testEnv as any).DB = new Proxy(realDb, { get: (t: any, k) => k === "prepare" ? (sql: string) => { queries.used++; queries.log.push(sql); return t.prepare(sql); } : typeof t[k] === "function" ? t[k].bind(t) : t[k] });

export type Said = { response: any; text: string; cards: Sent[]; posts: Sent[]; followups: Sent[]; edits: Sent[] };
async function send(guild: string | undefined, who: Who, type: number, data: any, message?: any): Promise<Said> {
  const jobs: Promise<unknown>[] = [], from = sent.length;
  queries.used = 0; queries.log = [];
  const i: any = { type, id: "i", token: "tok", application_id: "app", guild_id: guild, channel_id: "here", data, message,
    member: { user: { id: who.id, username: who.name ?? who.id, global_name: null }, nick: null, roles: who.roles ?? [], permissions: who.permissions ?? "0" } };
  const response = await (await handle(i, testEnv, { waitUntil: (p: Promise<unknown>) => void jobs.push(p) }, { rng: seeded(5), clock })).json<any>();
  await Promise.all(jobs);
  queries.reply = queries.used;
  // Cards that didn't fit in the time after the reply are posted by the scheduled job.
  while (await db.prepare("SELECT 1 FROM card_jobs").first()) await runCardJobs(testEnv, clock);
  const out = sent.slice(from), edits = out.filter(s => s.method === "PATCH"), followups = out.filter(s => s.method === "POST" && s.path.startsWith("/webhooks")), posts = out.filter(s => s.path.startsWith("/channels"));
  return { response, edits, followups, posts, cards: posts.filter(p => p.file), text: [response.data?.content, ...edits.map(e => e.body.content), ...followups.map(f => f.body.content)].filter(Boolean).join("\n") };
}
const TYPES: Record<string, number> = { string: 3, number: 4, boolean: 5 };
type Options = Record<string, string | number | boolean | { user: string } | { channel: string } | { file: { url: string; size: number } }>;
export function client(guild: string | undefined) {
  const build = (name: string, options: Options, focused?: string) => {
    const [command, sub] = name.split(" "), resolved: any = { users: {}, members: {}, attachments: {} };
    const list = Object.entries(options).map(([k, v], n) => {
      if (typeof v === "object" && "user" in v) { resolved.users[v.user] = { id: v.user, username: v.user, global_name: `Name ${v.user}` }; resolved.members[v.user] = { nick: null }; return { name: k, type: 6, value: v.user }; }
      if (typeof v === "object" && "channel" in v) return { name: k, type: 7, value: v.channel };
      if (typeof v === "object") { resolved.attachments[`f${n}`] = { id: `f${n}`, filename: "x", ...v.file }; return { name: k, type: 11, value: `f${n}` }; }
      return { name: k, type: TYPES[typeof v], value: v, ...(k === focused ? { focused: true } : {}) };
    });
    return { id: "c", name: command, type: 1, resolved, options: sub ? [{ name: sub, type: 1, options: list }] : list };
  };
  return {
    run: (who: Who, name: string, options: Options = {}) => send(guild, who, 2, build(name, options)),
    pick: async (who: Who, name: string, focused: string, options: Options = {}): Promise<{ name: string; value: string }[]> => (await send(guild, who, 4, build(name, { [focused]: "", ...options }, focused))).response.data.choices,
    click: (who: Who, custom_id: string, values?: string[], message: any = { content: "", components: [] }) => send(guild, who, 3, { custom_id, component_type: values ? 3 : 2, values }, message),
    fill: (who: Who, custom_id: string, fields: Record<string, string>, file?: { url: string; size: number }) => send(guild, who, 5, { custom_id, resolved: file ? { attachments: { f: { id: "f", filename: "s.png", ...file } } } : undefined,
      components: [...Object.entries(fields).map(([k, v]) => ({ type: 18, component: /^(first|winner|super|outcome)$/.test(k) ? { type: 3, custom_id: k, values: v ? [v] : [] } : { type: 4, custom_id: k, value: v } })), ...(file ? [{ type: 18, component: { type: 19, custom_id: "file", values: ["f"] } }] : [])] }),
  };
}
/** A server with the bot set up and a tournament under way. */
export async function server(setup: Setup = {}) {
  const x = await ready(setup);
  await db.batch([db.prepare("INSERT INTO guilds (id, organizer_role, channel) VALUES (?, 'R', 'cup')").bind(x.guild), db.prepare("DELETE FROM card_jobs"), db.prepare("UPDATE browser SET last_at = 0, out_until = 0")]);
  const state = () => load(db, x.guild, x.tid);
  return { ...x, ...client(x.guild), state, holder: (s: State, seed: number): Who => ({ id: entryOf(s, seed)!.playerId!, name: entryOf(s, seed)!.playerName! }) };
}
export const buttons = (body: any): string[] => (body.components ?? []).flatMap((r: any) => r.components.map((b: any) => b.custom_id));
export const advanceTime = (ms: number) => { now += ms; };
