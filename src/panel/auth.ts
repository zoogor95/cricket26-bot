import type { Guild } from "../discord/interaction.ts";
import { actorOf, isOrganizer } from "../discord/interaction.ts";
import { guildOf } from "../discord/announce.ts";
import type { Actor } from "../services/store.ts";

const API = "https://discord.com/api/v10", DAYS = 7, SESSION = "__Host-session", STATE = "__Host-state";
export type User = { id: string; name: string };
export class DiscordDown extends Error {}

const text = new TextEncoder();
const encode = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const decode = (s: string): Uint8Array<ArrayBuffer> | null => { try { return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)); } catch { return null; } };
const key = (env: Env) => crypto.subtle.importKey("raw", text.encode(`panel session:${env.DISCORD_CLIENT_SECRET}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
const readCookie = (r: Request, name: string) => (r.headers.get("cookie") ?? "").split(/;\s*/).find(c => c.startsWith(`${name}=`))?.slice(name.length + 1) || null;
const go = (to: string, ...set: string[]) => { const h = new Headers({ location: to, "cache-control": "no-store" }); for (const c of set) h.append("set-cookie", c); return new Response(null, { status: 302, headers: h }); };

/** Sends the person to Discord, which will only tell us who they are. */
export function login(request: Request, env: Env): Response {
  const state = encode(crypto.getRandomValues(new Uint8Array(24)));
  const q = new URLSearchParams({ client_id: env.DISCORD_APP_ID, response_type: "code", scope: "identify", state, redirect_uri: `${new URL(request.url).origin}/callback`, prompt: "none" });
  return go(`https://discord.com/oauth2/authorize?${q}`, cookie(STATE, state, 600));
}

/** Discord sends the person back here. The state must be the one this browser was given. */
export async function callback(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), code = url.searchParams.get("code"), state = url.searchParams.get("state"), given = readCookie(request, STATE), clear = cookie(STATE, "", 0);
  const failed = () => go("/?problem=signin", clear);
  if (!code || !state || !given || state !== given) return failed();
  try {
    const r = await fetch(`${API}/oauth2/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.DISCORD_APP_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: `${url.origin}/callback` }).toString() });
    if (!r.ok) return failed();
    const { access_token } = await r.json<{ access_token: string }>();
    const me = await fetch(`${API}/users/@me`, { headers: { authorization: `Bearer ${access_token}` } });
    if (!me.ok) return failed();
    const u = await me.json<{ id: string; username: string; global_name?: string | null }>();
    const body = encode(text.encode(JSON.stringify({ id: u.id, name: (u.global_name ?? u.username).slice(0, 80), until: Date.now() + DAYS * 86_400_000 })));
    const mark = encode(new Uint8Array(await crypto.subtle.sign("HMAC", await key(env), text.encode(body))));
    return go("/", clear, cookie(SESSION, `${body}.${mark}`, DAYS * 86_400));
  } catch { return failed(); }
}
export const logout = () => go("/", cookie(SESSION, "", 0));

/** Who is signed in, if their session is genuine and hasn't run out. */
export async function signedIn(request: Request, env: Env): Promise<User | null> {
  const [body, mark, more] = (readCookie(request, SESSION) ?? "").split("."), signature = mark && decode(mark);
  if (!body || !signature || more !== undefined || !env.DISCORD_CLIENT_SECRET) return null;
  if (!(await crypto.subtle.verify("HMAC", await key(env), signature, text.encode(body)))) return null;
  const s = JSON.parse(new TextDecoder().decode(decode(body)!)) as User & { until: number };
  return s.until > Date.now() ? { id: s.id, name: s.name } : null;
}

/** Asks Discord something with the bot's token. null means there is no such thing, or the bot can't see it. */
export async function look<T>(env: Env, path: string): Promise<T | null> {
  let r: Response;
  try { r = await fetch(API + path, { headers: { authorization: `Bot ${env.DISCORD_TOKEN}` } }); } catch { throw new DiscordDown(); }
  if (r.status === 404 || r.status === 403) return null;
  if (!r.ok) throw new DiscordDown();
  return r.json<T>();
}
export type Member = { user: { id: string; username: string; global_name?: string | null }; nick?: string | null; roles: string[] };
type Server = { id: string; name: string; icon: string | null; owner_id: string; roles: { id: string; permissions: string }[] };
const at = encodeURIComponent;
export const memberOf = (env: Env, guild: string, user: string) => look<Member>(env, `/guilds/${at(guild)}/members/${at(user)}`);
export const serverOf = (env: Env, guild: string) => look<Server>(env, `/guilds/${at(guild)}`);

/** Checks with Discord, every time, that someone may run tournaments in a server. null if they may not. */
export async function admit(env: Env, user: User, id: string): Promise<{ guild: Guild; actor: Actor } | null> {
  if (!(await env.DB.prepare("SELECT 1 FROM guilds WHERE id = ?").bind(id).first())) return null;
  const [guild, member] = await Promise.all([guildOf(env.DB, id), memberOf(env, id, user.id)]);
  if (!member) return null;
  let permissions = "0";
  if (!isOrganizer({ permissions, roles: member.roles }, guild)) {
    const s = await serverOf(env, id);
    if (!s) return null;
    // The role with the server's own id is the one everybody has.
    const all = s.roles.filter(r => r.id === id || member.roles.includes(r.id)).reduce((n, r) => n | BigInt(r.permissions), 0n);
    permissions = String(s.owner_id === user.id ? all | 0x8n : all);
  }
  const actor = actorOf({ ...member, permissions }, guild);
  return actor.organizer ? { guild, actor } : null;
}
