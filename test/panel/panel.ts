import { seeded } from "../helpers.ts";
import { panel } from "../../src/panel/routes.ts";
import { clock, sent, testEnv } from "../discord/bot.ts";
import { vi } from "vitest";

export const SITE = "https://bot.test";
/** Who is in which server, with which roles. Change it to take a role away. */
export const people: Record<string, Record<string, string[]>> = {};
export const roles = [{ id: "R", permissions: "0" }, { id: "MANAGER", permissions: "32" }, { id: "FAN", permissions: "1024" }];
export const down = { status: 0 };
/** Every server's channels, and the ones the bot can't post in. */
export const channels = [{ id: "cup", name: "tournament", type: 0, position: 1 }, { id: "news", name: "news", type: 5, position: 0 }, { id: "scores", name: "scores", type: 0, position: 2 }, { id: "voice", name: "Voice", type: 2, position: 3 }];
export const closed = new Set<string>();
/** Discord, for the panel: sign-in, server and member lookups, and channels that accept posts. */
export function discordSite() {
  sent.length = 0; down.status = 0; closed.clear();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(url), path = pathname.replace("/api/v10", ""), auth = new Headers(init.headers).get("authorization");
    if (path === "/oauth2/token") return new URLSearchParams(init.body as string).get("code") === "good" ? Response.json({ access_token: "user-token" }) : Response.json({}, { status: 400 });
    if (path === "/users/@me") return auth === "Bearer user-token" ? Response.json({ id: "boss", username: "boss", global_name: "The Boss" }) : Response.json({}, { status: 401 });
    if (path.startsWith("/guilds/") && down.status) return Response.json({}, { status: down.status });
    if (/^\/guilds\/[^/]+\/channels$/.test(path)) return Response.json(channels);
    const m = path.match(/^\/guilds\/([^/]+)(?:\/members(?:\/([^/]+))?)?$/);
    if (m) {
      if (auth !== "Bot secret") return Response.json({}, { status: 401 });
      const members = people[m[1]!];
      if (!members) return Response.json({}, { status: 404 });
      const member = (id: string) => ({ user: { id, username: id, global_name: `Name ${id}` }, nick: null, roles: members[id] });
      if (m[2] === "search") return Response.json(Object.keys(members).filter(id => id.startsWith(searchParams.get("query")!)).map(member));
      if (m[2]) return members[m[2]] ? Response.json(member(m[2])) : Response.json({}, { status: 404 });
      return Response.json({ id: m[1], name: `Server ${m[1]}`, icon: null, owner_id: "owner", roles: [{ id: m[1], permissions: "1024" }, ...roles] });
    }
    const f = init.body instanceof FormData ? init.body : null;
    sent.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse((f ? f.get("payload_json") : init.body) as string) : null, file: (f?.get("files[0]") as Blob | null) ?? null });
    return closed.has(path.split("/")[2]!) ? Response.json({}, { status: 403 }) : Response.json({ id: String(sent.length) });
  });
}
export const env = Object.assign(testEnv, { DISCORD_CLIENT_SECRET: "client-secret" });
export async function ask(path: string, init: RequestInit = {}) {
  const jobs: Promise<unknown>[] = [];
  const r = await panel(new Request(SITE + path, { redirect: "manual", ...init }), env, { waitUntil: (p: Promise<unknown>) => void jobs.push(p) }, { rng: seeded(3), clock });
  await Promise.all(jobs);
  return r!;
}
export const cookies = (r: Response) => r.headers.getSetCookie().map(c => c.split(";")[0]!).join("; ");
/** Goes through sign-in and returns the session cookie. */
export async function signIn(): Promise<string> {
  const start = await ask("/login"), state = new URL(start.headers.get("location")!).searchParams.get("state");
  return cookies(await ask(`/callback?code=good&state=${state}`, { headers: { cookie: cookies(start) } })).split("; ").find(c => c.startsWith("__Host-session="))!;
}
export function browser(cookie: string, guild: string) {
  const read = async (r: Response) => ({ status: r.status, body: await r.json<any>() });
  return {
    get: async (path = "") => read(await ask(`/api/guilds/${guild}${path}`, { headers: { cookie } })),
    act: async (action: string, data: object = {}, headers: Record<string, string> = {}) => read(await ask(`/api/guilds/${guild}/do`, { method: "POST", headers: { cookie, origin: SITE, "content-type": "application/json", ...headers }, body: JSON.stringify({ action, ...data }) })),
    upload: async (query: string, bytes: Uint8Array) => read(await ask(`/api/guilds/${guild}/image?${query}`, { method: "POST", headers: { cookie, origin: SITE, "content-type": "image/png" }, body: bytes as BodyInit })),
  };
}
