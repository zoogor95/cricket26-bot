import type { Options } from "../core/conditions.ts";
import { RuleError } from "../core/model.ts";
import { tidy } from "./setup.ts";
import { history, mustOrganize, starterOptions, type Actor } from "./store.ts";

export const KINDS = { venue: "venues", pitch: "pitches", age: "ages", cracks: "cracks", hardness: "hardness" } as const;
export type Kind = keyof typeof KINDS;

export async function optionsOf(db: D1Database, guild: string): Promise<Options> {
  const text = await db.prepare("SELECT options FROM guilds WHERE id = ?").bind(guild).first<string>("options");
  return text ? JSON.parse(text) : starterOptions;
}
const save = (db: D1Database, actor: Actor, o: Options, what: string, value: string) => db.batch([
  db.prepare("INSERT INTO guilds (id, options) VALUES (?1, ?2) ON CONFLICT (id) DO UPDATE SET options = ?2").bind(actor.guild, JSON.stringify(o)), history(db, actor, what, { after: value })]);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const kindOf = (k: string): Kind => { if (!(k in KINDS)) throw new RuleError("Choose which list to change."); return k as Kind; };

/** Adds an option. Adding a ground that is already listed changes its country and size. */
export async function addOption(db: D1Database, kind: string, value: string, more: { region?: string; small?: boolean }, actor: Actor): Promise<void> {
  mustOrganize(actor);
  const k = kindOf(kind), name = tidy(value), o = structuredClone(await optionsOf(db, actor.guild));
  if (!name || name.length > 60) throw new RuleError("Give a name of up to 60 characters.");
  if (k === "venue") {
    const old = o.venues.find(v => same(v.n, name)), region = tidy(more.region ?? "") || old?.c;
    if (!region || region.length > 40) throw new RuleError("Say which country the ground is in.");
    const next = { n: old?.n ?? name, c: o.venues.find(v => same(v.c, region))?.c ?? region, ...(more.small ?? old?.small ? { small: true } : {}) };
    if (old) o.venues[o.venues.indexOf(old)] = next; else o.venues.push(next);
  } else {
    const list = o[KINDS[k]] as string[];
    if (list.some(x => same(x, name))) throw new RuleError(`${name} is already on that list.`);
    list.push(name);
  }
  if (o.venues.length > 300 || (k !== "venue" && o[KINDS[k]].length > 25)) throw new RuleError("That list is full. Remove something first.");
  await save(db, actor, o, "option added", name);
}

export async function removeOption(db: D1Database, kind: string, value: string, actor: Actor): Promise<void> {
  mustOrganize(actor);
  const k = kindOf(kind), o = structuredClone(await optionsOf(db, actor.guild)), list = o[KINDS[k]] as (string | { n: string })[];
  const at = list.findIndex(x => same(typeof x === "string" ? x : x.n, tidy(value)));
  if (at < 0) throw new RuleError("That isn't on the list.");
  if (list.length === 1) throw new RuleError("That is the last one on the list. Add another first.");
  list.splice(at, 1);
  await save(db, actor, o, "option removed", tidy(value));
}
