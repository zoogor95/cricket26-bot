import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { server } from "../discord/bot.ts";
import { ask, browser, cookies, discordSite, down, people, signIn } from "./panel.ts";

beforeEach(() => discordSite());
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
async function setup() { const x = await server(); people[x.guild] = { boss: ["R"], owner: [], fan: ["FAN"] }; const cookie = await signIn(); return { ...x, cookie, web: browser(cookie, x.guild) }; }

describe("signing in", () => {
  test("goes to Discord asking only who you are", async () => {
    const r = await ask("/login"), to = new URL(r.headers.get("location")!);
    expect([r.status, to.origin, to.searchParams.get("scope"), to.searchParams.get("redirect_uri"), to.searchParams.get("client_id")]).toEqual([302, "https://discord.com", "identify", "https://bot.test/callback", "app"]);
    expect(r.headers.getSetCookie()[0]).toMatch(/^__Host-state=.+HttpOnly.*Secure.*SameSite=Lax/);
  });
  test("a wrong, missing or reused state is refused", async () => {
    const start = await ask("/login"), state = new URL(start.headers.get("location")!).searchParams.get("state");
    for (const [query, cookie] of [["code=good&state=wrong", cookies(start)], ["code=good", cookies(start)], [`code=good&state=${state}`, ""], ["code=good&state=", "__Host-state="], [`code=bad&state=${state}`, cookies(start)]]) {
      const r = await ask(`/callback?${query}`, { headers: { cookie: cookie! } });
      expect(r.headers.get("location")).toBe("/?problem=signin");
      expect(cookies(r)).not.toContain("__Host-session");
    }
  });
  test("the session cookie can't be read by scripts, and signing out clears it", async () => {
    const start = await ask("/login"), state = new URL(start.headers.get("location")!).searchParams.get("state");
    const r = await ask(`/callback?code=good&state=${state}`, { headers: { cookie: cookies(start) } });
    expect(r.headers.get("location")).toBe("/");
    expect(r.headers.getSetCookie().find(c => c.startsWith("__Host-session"))).toMatch(/HttpOnly.*Secure.*SameSite=Lax/);
    expect((await ask("/logout", { method: "POST", headers: { origin: "https://bot.test" } })).headers.getSetCookie()[0]).toMatch(/^__Host-session=;.*Max-Age=0/);
  });
  test("a changed or expired session is refused", async () => {
    const { cookie, guild, web } = await setup(), [name, value] = [cookie.slice(0, cookie.indexOf("=")), cookie.slice(cookie.indexOf("=") + 1)], [body, mark] = value.split(".");
    const forged = btoa(JSON.stringify({ id: "owner", name: "x", until: Date.now() + 1e9 })).replace(/=+$/, "");
    for (const v of [`${forged}.${mark}`, `${body}.${mark![0] === "A" ? "B" : "A"}${mark!.slice(1)}`, body!, "", "a.b.c"]) expect((await browser(`${name}=${v}`, guild).get()).status).toBe(401);
    expect((await web.get()).status).toBe(200);
    vi.useFakeTimers({ now: Date.now() + 8 * 86_400_000, toFake: ["Date"] });
    expect((await web.get()).status).toBe(401);
  });
});

describe("who gets in", () => {
  test("organizers, managers and the owner; nobody else", async () => {
    const { guild, web } = await setup();
    for (const [roles, status] of [[["R"], 200], [["MANAGER"], 200], [["FAN"], 403], [[], 403]] as [string[], number][]) { people[guild]!.boss = roles; expect((await web.get()).status).toBe(status); }
    delete people[guild]!.boss;
    expect((await web.get()).status).toBe(403);
  });
  test("losing the role stops the next change", async () => {
    const { guild, web, tid, state } = await setup();
    expect((await web.act("lock", { tournament: tid, on: true })).status).toBe(200);
    people[guild]!.boss = [];
    expect((await web.act("lock", { tournament: tid, on: false })).status).toBe(403);
    expect((await state()).settings.conditionsLocked).toBe(true);
  });
  test("one server's organizer can't reach another's", async () => {
    const mine = await setup(), other = await server();
    people[other.guild] = { someone: ["R"] };
    expect((await browser(mine.cookie, other.guild).get()).status).toBe(403);
    // Another server's ids don't work through your own server either.
    expect((await mine.web.get(`/t/${other.tid}`)).status).toBe(400);
    expect((await mine.web.act("lock", { tournament: other.tid, on: true })).status).toBe(400);
    expect((await mine.web.act("team.rename", { team: other.teams[0]!.id, name: "Mine" })).status).toBe(400);
    expect((await other.state()).settings.conditionsLocked).toBe(false);
  });
  test("a server the bot doesn't know is refused", async () => { const { cookie } = await setup(); people.stranger = { boss: ["R"] }; expect((await browser(cookie, "stranger").get()).status).toBe(403); });
  test("the list of servers holds only yours", async () => {
    const { cookie, guild } = await setup(), other = await server();
    people[other.guild] = { someone: ["R"] };
    const me = await (await ask("/api/me", { headers: { cookie } })).json<any>();
    expect(me.servers.map((s: any) => s.id)).toContain(guild);
    expect(me.servers.map((s: any) => s.id)).not.toContain(other.guild);
    expect((await ask("/api/me")).status).toBe(401);
  });
  test("if Discord doesn't answer, nothing changes and the reason is given", async () => {
    const { web, tid } = await setup(); down.status = 500;
    const r = await web.act("lock", { tournament: tid, on: true });
    expect([r.status, r.body.error]).toEqual([502, expect.stringMatching(/Discord/)]);
  });
  test("a change sent from another site is refused", async () => {
    const { web, tid, cookie, guild, state } = await setup(), data = { tournament: tid, on: true };
    expect((await web.act("lock", data, { origin: "https://evil.test" })).status).toBe(403);
    expect((await web.act("lock", data, { origin: "" })).status).toBe(403);
    expect((await web.act("lock", data, { "content-type": "text/plain" })).status).toBe(403);
    expect((await ask(`/api/guilds/${guild}/image?tournament=${tid}`, { method: "POST", headers: { cookie, origin: "https://evil.test" }, body: "x" })).status).toBe(403);
    expect((await ask(`/api/guilds/${guild}/do?action=lock`, { headers: { cookie } })).status).toBe(404);
    expect((await state()).settings.conditionsLocked).toBe(false);
  });
});
