import { postMessage, type Message } from "../discord/api.ts";
import { toEmbeds } from "./embed.ts";
import { toHtml, type Style } from "./html.ts";
import { renderPng } from "./render.ts";
import { pages, type View } from "./views.ts";

export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export type Card = { guild: string; channel: string; view: View; style: Style; message?: Pick<Message, "content" | "components" | "users">; /** The Stumps game whose score the post will show. */ live?: string };
export type Refused = { guild: string; channel: string; status: number };
type Job = { id: number; guild: string; channel: string; view: string; style: Style; message: string; errors: number; waits: number; posts: number; tries: number };

export const realClock: Clock = { now: () => Date.now(), sleep: ms => new Promise(done => setTimeout(done, ms)) };
const GAP = 10_500, ABANDONED = 120_000, MAX_ERRORS = 2, MAX_WAITS = 5, MAX_POSTS = 5, MAX_CRASHES = 2;

/** Puts a card in line to be drawn and posted. Text goes above the first picture and buttons go under the last. */
export async function queueCard(db: D1Database, c: Card): Promise<void> {
  const all = pages(c.view), { content, components, users } = c.message ?? {};
  const rows = all.map((view, i) => ({ view, message: { ...(i === 0 && content ? { content, users } : {}), ...(i === 0 && c.live ? { live: c.live } : {}), ...(i === all.length - 1 && components ? { components } : {}) } }));
  await db.prepare("INSERT INTO card_jobs (guild, channel, view, style, message) SELECT ?1, ?2, j.value->>'view', ?3, j.value->>'message' FROM json_each(?4) j ORDER BY j.key")
    .bind(c.guild, c.channel, c.style, JSON.stringify(rows)).run();
}

/** Takes the oldest card and counts the try, which only a run that ends properly takes back, unless another run is busy with one. Cards are posted one at a time, in order. */
const take = (db: D1Database, now: number) => db.prepare(`UPDATE card_jobs SET status = 'working', claimed_at = ?1, tries = tries + 1
  WHERE id = (SELECT min(id) FROM card_jobs) AND NOT EXISTS (SELECT 1 FROM card_jobs WHERE status = 'working' AND claimed_at > ?2) RETURNING *`).bind(now, now - ABANDONED).first<Job>();

/** Asks for a turn with the hosted browser: 0 if it's ours, milliseconds to wait if not, or null if today's allowance is used up. */
async function turn(db: D1Database, now: number): Promise<number | null> {
  if (await db.prepare("UPDATE browser SET last_at = ?1 WHERE last_at <= ?2 AND out_until <= ?1 RETURNING 1").bind(now, now - GAP).first()) return 0;
  const b = (await db.prepare("SELECT last_at, out_until FROM browser").first<{ last_at: number; out_until: number }>())!;
  return b.out_until > now ? null : Math.max(1, b.last_at + GAP - now);
}
const midnightAfter = (now: number) => (Math.floor(now / 86_400_000) + 1) * 86_400_000;

/**
 * Draws and posts waiting cards until none are left, the time budget is spent or the most allowed are done. A card that can't be drawn is
 * posted in Discord's built-in style. Returns the posts Discord refused for good, so the organizer can be told.
 */
export async function runCardJobs(env: Env, clock: Clock = realClock, budget = 20_000, most = Infinity): Promise<Refused[]> {
  const db = env.DB, until = clock.now() + budget, refused: Refused[] = [];
  const remove = (id: number) => db.prepare("DELETE FROM card_jobs WHERE id = ?").bind(id).run();
  for (let job, done = 0; done < most && (job = await take(db, clock.now()));) {
    // The picture gets the blame for the first crashes, then the card itself. It must not hold up the others for good.
    if (job.tries > MAX_CRASHES * 2) { console.error(`Card ${job.id} was dropped after crashing every run`); await remove(job.id); continue; }
    const j = job, plain = j.tries > MAX_CRASHES, view: View = JSON.parse(j.view), { live, ...message }: Message & { live?: string } = JSON.parse(j.message), card = plain ? null : toHtml(view, j.style, env.SITE_URL);
    const save = (status: "waiting" | "working") => db.prepare("UPDATE card_jobs SET status = ?, tries = ?, errors = ?, waits = ?, posts = ?, claimed_at = ? WHERE id = ?").bind(status, status === "waiting" ? 0 : j.tries, j.errors, j.waits, j.posts, clock.now(), j.id).run();
    let png: ArrayBuffer | null = null;
    while (card && !png && j.errors < MAX_ERRORS && j.waits < MAX_WAITS) {
      const wait = await turn(db, clock.now());
      if (wait === null) break;
      if (wait) {
        if (clock.now() + wait > until) { await save("waiting"); return refused; }
        await clock.sleep(wait);
        continue;
      }
      await save("working");
      const r = await renderPng(env, card.html, card.width, card.height);
      if (r.ok) png = r.png;
      else if (r.reason === "rate") j.waits++;
      else if (r.reason === "error") j.errors++;
      else await db.prepare("UPDATE browser SET out_until = ?").bind(midnightAfter(clock.now())).run();
    }
    // The nonce makes Discord ignore a second post of the same card.
    const nonce = `card-${j.id}`, sent = png && card
      ? await postMessage(env, j.channel, message, { nonce, file: { name: "card.png", type: "image/png", bytes: png, description: card.alt } })
      : await postMessage(env, j.channel, { ...message, embeds: toEmbeds(view, env.SITE_URL) }, { nonce });
    if (!sent.ok && (sent.status === 0 || sent.status === 429 || sent.status >= 500) && ++j.posts < MAX_POSTS) { await save("waiting"); return refused; }
    if (sent.ok && live) await db.prepare("UPDATE stumps_games SET channel = ?, message = ? WHERE id = ?").bind(j.channel, sent.id, live).run();
    if (!sent.ok) refused.push({ guild: j.guild, channel: j.channel, status: sent.status });
    await remove(j.id);
    done++;
    if (clock.now() >= until) break;
  }
  return refused;
}
