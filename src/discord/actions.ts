import { queueCard } from "../cards/jobs.ts";
import { announcement, conditionsView, drawView, fixturesView, type View } from "../cards/views.ts";
import { generate, type Conditions } from "../core/conditions.ts";
import { RuleError, type Format, type Side } from "../core/model.ts";
import { parseInnings } from "../core/score.ts";
import type { Settings } from "../core/settings.ts";
import { generateFixtures } from "../services/draw.ts";
import { optionsOf } from "../services/options.ts";
import { matchLabel, sideName } from "../services/progress.ts";
import { reroll, rerollAll, setConditions, submit, type Event, type Input } from "../services/results.ts";
import { entryOf, load, type Match, type State } from "../services/store.ts";
import type { Message } from "./api.ts";
import { announce, askToConfirm } from "./announce.ts";
import { channelFor } from "./channels.ts";
import { say, type Call } from "./interaction.ts";

/** What an organizer does, whether from Discord or the panel: make the change, then post what follows from it. Each returns a line for whoever did it. */
export type Act = Pick<Call, "env" | "db" | "actor" | "guild" | "rng">;

export async function post(c: Act, view: View, message?: Pick<Message, "content" | "users" | "components">): Promise<void> {
  const channel = channelFor(c.guild, view);
  if (channel) await queueCard(c.db, { guild: c.guild.id, channel, view, style: "night", message });
}

export async function findMatch(c: Pick<Act, "db" | "guild">, id: number): Promise<{ s: State; m: Match }> {
  const tid = await c.db.prepare("SELECT m.tournament_id AS id FROM matches m JOIN tournaments t ON t.id = m.tournament_id WHERE m.id = ? AND t.guild = ?").bind(id, c.guild.id).first<number>("id");
  if (!tid) throw new RuleError("I couldn't find that match. Pick it from the list.");
  const s = await load(c.db, c.guild.id, tid);
  return { s, m: s.matches.find(m => m.id === id)! };
}

export const sideOf = (v: unknown): Side | undefined => (v === "home" || v === "away" ? v : undefined);

/** Reads a score form: first, s1, s2, and winner, by, super or outcome where they apply. */
export function readScore({ format: f, past }: Pick<State, "format" | "past">, how: string, text: (n: string) => string): Input {
  const first = sideOf(text("first")), winner = sideOf(text("winner")), superOver = sideOf(text("super")), outcome = text("outcome");
  if (!first) throw new RuleError("Choose who batted first.");
  const read = (t: string) => (f === "TEST" ? t.split(",").filter(x => x.trim()) : [t]).map(x => parseInnings(x, f, !!past)), a = read(text("s1")), b = read(text("s2"));
  const score = first === "home" ? { battedFirst: first, home: a, away: b } : { battedFirst: first, home: b, away: a };
  if (how === "shortened") { if (!winner) throw new RuleError("Choose who won."); return { kind: "shortened", score, winner, ...(text("by") ? { by: text("by").toLowerCase() } : {}) }; }
  if (how === "told") return { kind: "told", score, ...(superOver ? { superOver } : {}) };
  const claimed = outcome === "home" || outcome === "away" || outcome === "draw" || outcome === "tie" ? outcome : undefined;
  return { kind: "played", score, ...(superOver ? { superOver } : {}), ...(claimed ? { claimed } : {}) };
}

export async function record(c: Act, matchId: number, tid: number, input: Input, override: boolean): Promise<string> {
  const r = await submit(c.db, matchId, input, c.actor, c.rng, { override });
  if (r.status === "pending") { await askToConfirm(c.env, c.guild, tid, r.submission!); return "Saved. Your opponent has been asked to confirm it."; }
  await announce(c.env, c.guild, tid, r.events);
  return "Saved.";
}
export async function after(c: Act, tid: number, done: Promise<{ events: Event[] }>, text: string): Promise<string> { await announce(c.env, c.guild, tid, (await done).events); return text; }

/** Makes or remakes the fixtures, with a change of settings if there is one. */
export async function makeFixtures(c: Act, tid: number, patch: Partial<Settings> = {}): Promise<string> {
  await generateFixtures(c.db, tid, c.actor, c.rng, patch);
  const s = await load(c.db, c.guild.id, tid);
  await post(c, announcement(s)); await post(c, fixturesView(s));
  return "Fixtures made. Now draw the seeds one at a time.";
}
export async function announceDraw(c: Act, tid: number, seed: number): Promise<{ text: string; name: string; left: number }> {
  const s = await load(c.db, c.guild.id, tid), e = entryOf(s, seed)!, left = s.seeds.filter(x => x.team === null).length;
  await post(c, drawView(s, seed), e.playerId ? { content: `<@${e.playerId}>, you're Seed ${seed}.`, users: [e.playerId] } : undefined);
  if (!left) await post(c, fixturesView(s));
  return { text: `Seed ${seed} is ${say(e.name)}. ${left ? `${left} still to draw.` : "The draw is complete."}`, name: e.name, left };
}
export async function redrawAll(c: Act, tid: number): Promise<string> {
  const n = await rerollAll(c.db, tid, c.actor, c.rng), s = await load(c.db, c.guild.id, tid);
  await post(c, fixturesView(s, m => !m.result, "New venues and conditions"));
  return `Redrew ${n} match${n === 1 ? "" : "es"}.`;
}
/** Changes one match's conditions, or draws new ones when patch is null. */
export async function newConditions(c: Act, matchId: number, patch: Partial<Conditions> | null): Promise<string> {
  const { s, m } = await findMatch(c, matchId), x = patch ? await setConditions(c.db, m.id, patch, c.actor) : await reroll(c.db, m.id, c.actor, c.rng);
  await post(c, conditionsView(x, matchLabel(s, m), `${sideName(s, m, "home")} v ${sideName(s, m, "away")}`));
  return patch ? "Saved." : "Redrawn.";
}
export async function oneOffConditions(c: Pick<Act, "db" | "guild" | "rng">, region: string, noSmall: boolean, venue?: string): Promise<Conditions> {
  const o = await optionsOf(c.db, c.guild.id);
  if (venue && !o.venues.some(v => v.n === venue)) throw new RuleError("Pick the ground from the list.");
  return generate(o, c.rng, { regions: region ? [region] : [], noSmall }, [], venue);
}
