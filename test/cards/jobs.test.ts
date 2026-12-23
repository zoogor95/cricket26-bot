import { env } from "cloudflare:test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { queueCard, runCardJobs, type Clock } from "../../src/cards/jobs.ts";
import type { View } from "../../src/cards/views.ts";
import worker from "../../src/index.ts";
import { setImage } from "../../src/services/setup.ts";
import { db, ready, rows } from "../helpers.ts";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const START = Date.UTC(2026, 11, 23, 12);
const view = (label: string): View => ({ kind: "conditions", head: { tournament: null, logo: null, title: label }, conditions: { venue: "Lord's", pitch: "Dry", age: "Day 1", cracks: "None", hardness: "Soft" } });
const refuse = (message: string) => () => Response.json({ errors: [{ code: 2001, message }] }, { status: 429 });
const drawn = () => new Response(PNG), broken = () => new Response("no", { status: 500 });

let now = START, shots: number[] = [], posts: { url: string; body: any; file: Blob | null }[] = [];
const clock: Clock = { now: () => now, sleep: async ms => { now += ms; } };
const post = (label: string, message = {}) => queueCard(db, { guild: "g", channel: "c1", view: view(label), style: "night", message });
/** Plays back browser replies in order, repeating the last one. */
function world(replies: (() => Response)[] = [drawn], discord: (n: number) => Response = () => Response.json({ id: "1" })) {
  const left = [...replies];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const f = init.body instanceof FormData ? init.body : null;
    posts.push({ url: String(url), body: JSON.parse((f ? f.get("payload_json") : init.body) as string), file: f?.get("files[0]") as Blob | null ?? null });
    return discord(posts.length);
  });
  return { ...env, DISCORD_TOKEN: "test", SITE_URL: "", BROWSER: { quickAction: async () => { shots.push(now); return (left.length > 1 ? left.shift()! : left[0]!)(); } } } as unknown as Env;
}
beforeEach(async () => { now = START; shots = []; posts = []; await db.batch([db.prepare("DELETE FROM card_jobs"), db.prepare("UPDATE browser SET last_at = 0, out_until = 0")]); });
afterEach(() => { vi.unstubAllGlobals(); });
const waiting = () => rows("SELECT id, status FROM card_jobs");

test("a picture is posted with a description, and the job is gone", async () => {
  await post("One", { content: "<@5> confirm?", users: ["5"], components: [{ type: 1 }] });
  await runCardJobs(world(), clock);
  expect(posts).toHaveLength(1);
  expect(posts[0]!.url).toBe("https://discord.com/api/v10/channels/c1/messages");
  expect(posts[0]!.file!.size).toBe(PNG.length);
  expect(posts[0]!.body).toMatchObject({ content: "<@5> confirm?", components: [{ type: 1 }], allowed_mentions: { parse: [], users: ["5"] }, enforce_nonce: true });
  expect(posts[0]!.body.attachments[0].description).toContain("Lord's");
  expect(await waiting()).toEqual([]);
});
test("pictures are at least 10 seconds apart and in order, across runs too", async () => {
  const e = world();
  await post("One"); await post("Two");
  await runCardJobs(e, clock);
  now += 1000;
  await post("Three");
  await runCardJobs(e, clock);
  expect(shots).toHaveLength(3);
  expect(shots[1]! - shots[0]!).toBeGreaterThanOrEqual(10_000);
  expect(shots[2]! - shots[1]!).toBeGreaterThanOrEqual(10_000);
  expect(posts.map(p => p.body.attachments[0].description.split("\n")[0])).toEqual(["One", "Two", "Three"]);
});
test("a run stops when its time is up and leaves the rest waiting", async () => {
  const e = world();
  for (const n of ["One", "Two", "Three"]) await post(n);
  await runCardJobs(e, clock, 5_000);
  expect(posts).toHaveLength(1);
  expect((await waiting()).map(j => j.status)).toEqual(["waiting", "waiting"]);
});
test("too fast: waits and tries again", async () => {
  await post("One");
  await runCardJobs(world([refuse("Rate limit exceeded"), drawn]), clock);
  expect(shots[1]! - shots[0]!).toBeGreaterThanOrEqual(10_000);
  expect(posts).toHaveLength(1);
  expect(posts[0]!.file).not.toBeNull();
});
test("always too fast: posts a built-in card in the end", async () => {
  await post("One");
  const e = world([refuse("Rate limit exceeded")]);
  for (let i = 0; i < 5; i++) { await runCardJobs(e, clock); now += 60_000; }
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body.embeds[0].title).toBe("One");
});
test("allowance used up: built-in cards until midnight UTC, then pictures again", async () => {
  const e = world([refuse("Browser time limit exceeded for today"), drawn]);
  await post("One"); await post("Two");
  await runCardJobs(e, clock);
  expect(posts.map(p => p.body.embeds?.[0].title)).toEqual(["One", "Two"]);
  expect(shots).toHaveLength(1);
  now = Date.UTC(2026, 11, 24, 0, 1);
  await post("Three");
  await runCardJobs(e, clock);
  expect(posts[2]!.file).not.toBeNull();
});
test("two failed drawings: a built-in card", async () => {
  await post("One");
  await runCardJobs(world([broken]), clock);
  expect(shots).toHaveLength(2);
  expect(posts.map(p => p.body.embeds[0].title)).toEqual(["One"]);
});
test("two runs at once post each card once", async () => {
  const e = world();
  await post("One"); await post("Two");
  await Promise.all([runCardJobs(e, clock), runCardJobs(e, clock), runCardJobs(e, clock)]);
  expect(posts).toHaveLength(2);
});
test("a job left behind by a run that died is picked up after two minutes", async () => {
  await post("One");
  await db.prepare("UPDATE card_jobs SET status = 'working', claimed_at = ?").bind(now).run();
  await runCardJobs(world(), clock);
  expect(posts).toHaveLength(0);
  now += 121_000;
  await runCardJobs(world(), clock);
  expect(posts).toHaveLength(1);
});
test("a channel the bot can't use is reported once and doesn't hold up the others", async () => {
  await post("One"); await post("Two");
  const e = world([drawn], n => (n === 1 ? Response.json({ message: "Missing Access" }, { status: 403 }) : Response.json({ id: "1" })));
  expect(await runCardJobs(e, clock)).toEqual([{ guild: "g", channel: "c1", status: 403 }]);
  expect(posts).toHaveLength(2);
  expect(await waiting()).toEqual([]);
});
test("Discord being down is tried again later", async () => {
  await post("One");
  const e = world([drawn], n => (n === 1 ? new Response("", { status: 503 }) : Response.json({ id: "1" })));
  expect(await runCardJobs(e, clock)).toEqual([]);
  expect(await waiting()).toHaveLength(1);
  now += 60_000;
  await runCardJobs(e, clock);
  expect(posts).toHaveLength(2);
  expect(await waiting()).toEqual([]);
});

test("logos are served by a number that can't be guessed", async () => {
  const x = await ready({ teams: 2 }), get = (path: string) => worker.fetch(new Request(`https://bot.test${path}`) as any, env, {} as any);
  await setImage(db, { team: x.teams[0]!.id }, { type: "", bytes: PNG }, x.org);
  await setImage(db, { team: x.teams[1]!.id }, { type: "", bytes: PNG }, x.org);
  const ids = (await rows("SELECT image FROM teams WHERE guild = ?", x.guild)).map(r => r.image as number);
  expect(ids.every(id => id > 1_000_000 && Number.isSafeInteger(id))).toBe(true);
  const r = await get(`/i/${ids[0]}`);
  expect([r.status, r.headers.get("content-type"), r.headers.get("access-control-allow-origin"), r.headers.get("x-content-type-options")]).toEqual([200, "image/png", "*", "nosniff"]);
  expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([...PNG]);
  expect((await get("/i/99")).status).toBe(404);
  expect((await get("/i/x")).status).toBe(404);
});

test("a card that crashes every run is dropped, and the next one is posted", async () => {
  await post("Broken"); await post("Two");
  await db.prepare("UPDATE card_jobs SET view = '{}' WHERE id = (SELECT min(id) FROM card_jobs)").run();
  for (let i = 0; i < 6; i++) { await runCardJobs(world(), clock).catch(() => {}); now += 121_000; }
  expect(posts).toHaveLength(1);
  expect(await waiting()).toEqual([]);
});
test("a picture that keeps killing the run is posted as a built-in card", async () => {
  await post("One");
  const e = world();
  (e as any).BROWSER = { quickAction: () => new Promise(() => {}) };
  for (let i = 0; i < 3; i++) { await Promise.race([runCardJobs(e, clock), new Promise(r => setTimeout(r, 150))]); now += 121_000; }
  expect(posts).toHaveLength(1);
  expect(posts[0]!.file).toBeNull();
});
test("waiting for a turn doesn't use up a card's chances", async () => {
  await post("One");
  for (let i = 0; i < 8; i++) { await db.prepare("UPDATE browser SET last_at = ?").bind(now).run(); await runCardJobs(world(), clock, 0); }
  now += 11_000;
  await runCardJobs(world(), clock);
  expect(posts[0]!.file).not.toBeNull();
});
