import type { Guild } from "../discord/interaction.ts";
import { actorOf, isOrganizer } from "../discord/interaction.ts";
import { guildOf } from "../discord/announce.ts";
import type { Actor } from "../services/store.ts";

const API = "https://discord.com/api/v10", DAYS = 7, SESSION = "__Host-session", STATE = "__Host-state";
/** owner marks a session opened with the owner's passcode. It holds a trace of that passcode, so changing it ends the session. */
export type User = { id: string; name: string; owner?: string };
export class DiscordDown extends Error {}

const text = new TextEncoder();
const encode = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const decode = (s: string): Uint8Array<ArrayBuffer> | null => { try { return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)); } catch { return null; } };
const key = (env: Env) => crypto.subtle.importKey("raw", text.encode(`panel session:${env.DISCORD_CLIENT_SECRET}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
const readCookie = (r: Request, name: string) => (r.headers.get("cookie") ?? "").split(/;\s*/).find(c => c.startsWith(`${name}=`))?.slice(name.length + 1) || null;
const go = (to: string, ...set: string[]) => { const h = new Headers({ location: to, "cache-control": "no-store" }); for (const c of set) h.append("set-cookie", c); return new Response(null, { status: 302, headers: h }); };

async function session(env: Env, user: User): Promise<string> {
  const body = encode(text.encode(JSON.stringify({ ...user, until: Date.now() + DAYS * 86_400_000 })));
  return cookie(SESSION, `${body}.${await sign(env, body)}`, DAYS * 86_400);
}
const sign = async (env: Env, what: string) => encode(new Uint8Array(await crypto.subtle.sign("HMAC", await key(env), text.encode(what))));

const TRIES = 10, WAIT = 15 * 60_000, SHORTEST = 8;
const passcode = (env: Env) => { const p = env.OWNER_PASSCODE?.trim() ?? ""; return p.length >= SHORTEST && env.DISCORD_CLIENT_SECRET ? p : null; };
/** Signs the owner in with their passcode, for every server. Guesses are counted before they are checked. */
export async function ownerLogin(env: Env, given: unknown): Promise<Response> {
  const answer = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
  const real = passcode(env), now = Date.now();
  if (!real) return answer("No owner passcode has been set up.", 403);
  const tries = await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('owner tries', json_array(?1, 1)) ON CONFLICT (key) DO UPDATE
    SET value = CASE WHEN value->>0 < ?1 - ?2 THEN json_array(?1, 1) ELSE json_array(value->>0, (value->>1) + 1) END RETURNING value->>1 AS n`).bind(now, WAIT).first<number>("n");
  if (tries! > TRIES) return answer("Too many tries. Wait 15 minutes, or sign in with Discord.", 429);
  // Comparing signatures takes the same time however close a guess is.
  const mark = decode(await sign(env, `owner:${real}`))!;
  if (typeof given !== "string" || !(await crypto.subtle.verify("HMAC", await key(env), mark, text.encode(`owner:${given.trim()}`)))) return answer("That isn't the passcode.", 403);
  await env.DB.prepare("DELETE FROM meta WHERE key = 'owner tries'").run();
  return Response.json({ message: "Signed in." }, { headers: { "cache-control": "no-store", "set-cookie": await session(env, { id: "passcode", name: "Owner", owner: await sign(env, `session:${real}`) }) } });
}
/** The first account to sign in with the owner's username is the owner from then on, because usernames can change hands. */
async function noteOwner(env: Env, u: { id: string; username: string }): Promise<void> {
  const name = (env.OWNER_USERNAME as string | undefined)?.trim().replace(/^@/, "").toLowerCase();
  if (name && u.username.toLowerCase() === name) await env.DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('owner', ?)").bind(u.id).run();
}
const isOwner = async (env: Env, user: User) => !!user.owner || (await env.DB.prepare("SELECT value FROM meta WHERE key = 'owner'").first<string>("value")) === user.id;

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
    await noteOwner(env, u);
    return go("/", clear, await session(env, { id: u.id, name: (u.global_name ?? u.username).slice(0, 80) }));
  } catch { return failed(); }
}
export const logout = () => go("/", cookie(SESSION, "", 0));

/** Who is signed in, if their session is genuine and hasn't run out. */
export async function signedIn(request: Request, env: Env): Promise<User | null> {
  const [body, mark, more] = (readCookie(request, SESSION) ?? "").split("."), signature = mark && decode(mark);
  if (!body || !signature || more !== undefined || !env.DISCORD_CLIENT_SECRET) return null;
  if (!(await crypto.subtle.verify("HMAC", await key(env), signature, text.encode(body)))) return null;
  const s = JSON.parse(new TextDecoder().decode(decode(body)!)) as User & { until: number };
  if (s.until <= Date.now()) return null;
  if (!s.owner) return { id: s.id, name: s.name };
  const real = passcode(env);
  return real && s.owner === (await sign(env, `session:${real}`)) ? { id: s.id, name: s.name, owner: s.owner } : null;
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
export async function admit(env: Env, user: User, id: string): Promise<{ guild: Guild; actor: Actor; owner: boolean } | null> {
  if (!(await env.DB.prepare("SELECT 1 FROM guilds WHERE id = ?").bind(id).first())) return null;
  if (await isOwner(env, user)) return { guild: await guildOf(env.DB, id), actor: { id: user.id, name: user.name, organizer: true, guild: id }, owner: true };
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
  return actor.organizer ? { guild, actor, owner: false } : null;
}
