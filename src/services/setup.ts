import { grounds } from "../core/conditions.ts";
import { RuleError, type Format, type Structure } from "../core/model.ts";
import { changedLocks, defaultSettings, validate, type Settings } from "../core/settings.ts";
import { change, history, load, mustOrganize, started, type Actor, type State } from "./store.ts";

export type Team = { id: number; name: string };
export type NewTournament = { name: string; format: Format; structure: Structure; settings?: Partial<Settings>; teamCount?: number };
export type Image = { type: string; bytes: Uint8Array };

export const tidy = (name: string) => name.trim().replace(/\s+/g, " ");
export const keyOf = (name: string) => tidy(name).normalize("NFKC").toLocaleLowerCase("en");
export function named(text: string, what: string, max = 40): string {
  const name = tidy(text);
  if (!name) throw new RuleError(`The ${what} needs a name.`);
  if (name.length > max) throw new RuleError(`Keep the ${what} name to ${max} characters or fewer.`);
  return name;
}
/** How many teams the tournament is for, or null while that is still open or if nobody knows. */
const size = (s: State) => s.past?.champion ? null : s.teamCount ?? (s.seeds.length || null);

function checkGrounds(s: Pick<State, "options">, settings: Settings): void {
  if (settings.conditions && !grounds(s.options, settings).length)
    throw new RuleError("No grounds match that filter. Choose another region or allow smaller grounds.");
}

export async function createTournament(db: D1Database, t: NewTournament, actor: Actor): Promise<number> {
  mustOrganize(actor);
  const name = named(t.name, "tournament", 60), settings = { ...defaultSettings(t.format), ...t.settings };
  validate(settings, t.structure, t.format, t.teamCount ?? null);
  const { id } = (await db.prepare("INSERT INTO tournaments (guild, name, format, structure, settings, team_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(actor.guild, name, t.format, t.structure, JSON.stringify(settings), t.teamCount ?? null, Date.now()).first<{ id: number }>())!;
  await history(db, actor, "tournament created", { tournament: id, after: name }).run();
  return id;
}

export async function copyTournament(db: D1Database, id: number, name: string, actor: Actor): Promise<number> {
  mustOrganize(actor);
  const s = await load(db, actor.guild, id);
  if (s.past?.champion) throw new RuleError(`${s.name} has only its champion, so there are no settings to copy.`);
  return createTournament(db, { name, format: s.format, structure: s.structure, settings: { ...s.settings, conditionsLocked: false, season: null, ...(s.past ? { conditions: true } : {}) } }, actor);
}

export async function cancelTournament(db: D1Database, id: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  await change(db, id, actor, s => {
    if (s.status === "finished") throw new RuleError("That tournament is finished, so it can't be cancelled. You can archive it.");
    return { value: undefined, statements: [db.prepare("UPDATE tournaments SET status = 'cancelled' WHERE id = ?").bind(id), history(db, actor, "tournament cancelled", { tournament: id })] };
  });
}

export async function archiveTournament(db: D1Database, id: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  const s = await load(db, actor.guild, id);
  if (s.status !== "finished" && s.status !== "cancelled") throw new RuleError("Only a finished or cancelled tournament can be archived.");
  await db.batch([db.prepare("UPDATE tournaments SET archived = 1 WHERE id = ?").bind(id), history(db, actor, "tournament archived", { tournament: id })]);
}

/** Whether a change needs new fixtures, and can still have them. */
export const needsRemake = (s: State, patch: Partial<Settings>) => s.matches.length > 0 && !started(s) && changedLocks(s.settings, { ...s.settings, ...patch }).has("fixtures");
/** Checks a change of settings against what is locked, and returns the new settings. */
export function applySettings(s: State, patch: Partial<Settings>): Settings {
  const next = { ...s.settings, ...patch }, locks = changedLocks(s.settings, next);
  if (locks.has("fixtures") && s.matches.length) throw new RuleError(started(s) ? "That setting is locked because a score has been entered." : "That setting is locked because fixtures exist. Remake the fixtures to change it.");
  if (locks.has("points") && started(s)) throw new RuleError("Points are locked because a score has been entered.");
  validate(next, s.structure, s.format, size(s));
  if ((["conditions", "regions", "noSmall"] as const).some(k => k in patch)) checkGrounds(s, next);
  return next;
}

export async function updateSettings(db: D1Database, id: number, patch: Partial<Settings>, actor: Actor): Promise<Settings> {
  mustOrganize(actor);
  return change(db, id, actor, s => {
    const next = applySettings(s, patch), changed = (Object.keys(next) as (keyof Settings)[]).filter(k => JSON.stringify(next[k]) !== JSON.stringify(s.settings[k]));
    const pickKeys = (from: Settings) => JSON.stringify(Object.fromEntries(changed.map(k => [k, from[k]])));
    return { value: next, statements: !changed.length ? [] : [
      db.prepare("UPDATE tournaments SET settings = ? WHERE id = ?").bind(JSON.stringify(next), id),
      history(db, actor, "settings changed", { tournament: id, before: pickKeys(s.settings), after: pickKeys(next) })] };
  });
}

export async function addTeams(db: D1Database, id: number, names: string, actor: Actor): Promise<Team[]> {
  mustOrganize(actor);
  const wanted = new Map<string, string>();
  for (const n of names.split(",")) if (tidy(n)) { const name = named(n, "team"); if (!wanted.has(keyOf(name))) wanted.set(keyOf(name), name); }
  if (!wanted.size) throw new RuleError("Give at least one team name.");
  const keys = JSON.stringify([...wanted.keys()]);
  await change(db, id, actor, async s => {
    const known = (await db.prepare("SELECT key, id FROM teams WHERE guild = ?1 AND key IN (SELECT value FROM json_each(?2)) UNION SELECT key, team_id FROM team_aliases WHERE guild = ?1 AND key IN (SELECT value FROM json_each(?2))")
      .bind(actor.guild, keys).all<{ key: string; id: number }>()).results;
    const here = new Map(s.entries.map(e => [e.team, e.name]));
    for (const k of known) if (here.has(k.id)) throw new RuleError(`${here.get(k.id)} is already in this tournament.`);
    if (new Set(known.map(k => k.id)).size < known.length) throw new RuleError("Two of those names are the same team.");
    const limit = s.teamCount ?? (s.matches.length ? s.seeds.length : 16), total = s.entries.length + wanted.size;
    if (total > limit) throw new RuleError(s.teamCount || s.matches.length ? `This tournament has places for ${limit} teams, and that would make ${total}.` : `A tournament can have at most 16 teams, and that would make ${total}.`);
    const found = new Set(known.map(k => k.key)), fresh = [...wanted].filter(([k]) => !found.has(k)).map(([key, name]) => ({ key, name }));
    return { value: undefined, statements: [
      db.prepare("INSERT OR IGNORE INTO teams (guild, name, key) SELECT ?1, value->>'name', value->>'key' FROM json_each(?2)").bind(actor.guild, JSON.stringify(fresh)),
      db.prepare(`INSERT INTO pool (tournament_id, team_id) SELECT ?1, id FROM teams WHERE guild = ?2 AND key IN (SELECT value FROM json_each(?3))
        UNION SELECT ?1, team_id FROM team_aliases WHERE guild = ?2 AND key IN (SELECT value FROM json_each(?3))`).bind(id, actor.guild, keys),
      fillOwners(db, id),
      history(db, actor, "teams added", { tournament: id, after: [...wanted.values()].join(", ") })] };
  });
  const teams = (await db.prepare("SELECT t.id, t.name, t.key AS k FROM teams t WHERE t.guild = ?1 UNION ALL SELECT t.id, t.name, a.key FROM team_aliases a JOIN teams t ON t.id = a.team_id WHERE a.guild = ?1")
    .bind(actor.guild).all<Team & { k: string }>()).results;
  const byKey = new Map(teams.map(t => [t.k, { id: t.id, name: t.name }]));
  return [...wanted.keys()].map(k => byKey.get(k)!);
}

export async function removeTeam(db: D1Database, id: number, team: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  await change(db, id, actor, s => {
    const e = s.entries.find(x => x.team === team);
    if (!e) throw new RuleError("That team isn't in this tournament.");
    if (s.seeds.some(x => x.team === team)) throw new RuleError(`${e.name} has been drawn. Reset the draw, or withdraw the team instead.`);
    return { value: undefined, statements: [db.prepare("DELETE FROM pool WHERE tournament_id = ? AND team_id = ?").bind(id, team), history(db, actor, "team removed", { tournament: id, before: e.name })] };
  });
}

/** Gives a team to a participant, or takes it back when who is null. The team's results stay with the team. */
type Person = { id: string; name: string };
/** An owner who may be known only by name, because they have no Discord account here. */
type Owner = { id: string | null; name: string };
/** Gives teams that have nobody in a tournament their owners. Someone who already has a team there isn't given a second. */
export const fillOwners = (db: D1Database, tid: number) => db.prepare(`UPDATE OR IGNORE pool SET (player_id, player_name) = (SELECT owner_id, owner_name FROM teams WHERE id = pool.team_id)
  WHERE tournament_id = ? AND player_id IS NULL AND EXISTS (SELECT 1 FROM teams WHERE id = pool.team_id AND owner_name IS NOT NULL)`).bind(tid);
/** Remembers a team's owner, here and in every tournament still going. Finished ones keep who played, but past ones where the owner was only a name are linked to the member. */
const ownerStatements = (db: D1Database, team: number, who: Owner | null) => [
  db.prepare("UPDATE teams SET owner_id = ?, owner_name = ? WHERE id = ?").bind(who?.id ?? null, who?.name ?? null, team),
  db.prepare("UPDATE OR IGNORE pool SET player_id = ?, player_name = ? WHERE team_id = ? AND tournament_id IN (SELECT id FROM tournaments WHERE status IN ('setup', 'active'))").bind(who?.id ?? null, who?.name ?? null, team),
  ...(who?.id ? [db.prepare("UPDATE OR IGNORE pool SET player_id = ?, player_name = ? WHERE team_id = ? AND player_id IS NULL AND tournament_id IN (SELECT id FROM tournaments WHERE past IS NOT NULL)").bind(who.id, who.name, team)] : [])];

/** Refuses if someone already has another team in a tournament still going that one of these teams is in. */
async function mustBeFree(db: D1Database, teams: number[], who: Person): Promise<void> {
  const held = await db.prepare(`SELECT t.name, c.name AS cup FROM pool mine JOIN pool p ON p.tournament_id = mine.tournament_id AND p.team_id != mine.team_id JOIN teams t ON t.id = p.team_id
    JOIN tournaments c ON c.id = p.tournament_id WHERE mine.team_id IN (SELECT value FROM json_each(?)) AND p.player_id = ? AND c.status IN ('setup', 'active') LIMIT 1`).bind(JSON.stringify(teams), who.id).first<{ name: string; cup: string }>();
  if (held) throw new RuleError(`${who.name} already has ${held.name} in ${held.cup}.`);
}

/** Sets who a team belongs to. They have it in every tournament from now on. */
export async function setOwner(db: D1Database, team: number, who: Person | null, actor: Actor): Promise<void> {
  mustOrganize(actor);
  const t = await ownTeam(db, team, actor);
  if (who) await mustBeFree(db, [team], who);
  const before = await db.prepare("SELECT owner_name FROM teams WHERE id = ?").bind(team).first<string>("owner_name");
  await db.batch([...ownerStatements(db, team, who), history(db, actor, "owner changed", { label: t.name, before, after: who?.name ?? null })]);
}
export async function assign(db: D1Database, id: number, team: number, who: Person | null, actor: Actor): Promise<void> {
  mustOrganize(actor);
  await change(db, id, actor, async s => {
    const e = s.entries.find(x => x.team === team), held = who && s.entries.find(x => x.playerId === who.id && x.team !== team);
    if (!e) throw new RuleError("That team isn't in this tournament.");
    if (held) throw new RuleError(`${who!.name} already has ${held.name} in this tournament.`);
    if (who) await mustBeFree(db, [team], who);
    return { value: undefined, statements: [
      db.prepare("UPDATE pool SET player_id = ?, player_name = ? WHERE tournament_id = ? AND team_id = ?").bind(who?.id ?? null, who?.name ?? null, id, team),
      ...ownerStatements(db, team, who),
      history(db, actor, "participant changed", { tournament: id, label: e.name, before: e.playerName, after: who?.name ?? null })] };
  });
}

async function ownTeam(db: D1Database, team: number, actor: Actor): Promise<Team & { key: string }> {
  const t = await db.prepare("SELECT id, name, key FROM teams WHERE id = ? AND guild = ?").bind(team, actor.guild).first<Team & { key: string }>();
  if (!t) throw new RuleError("I couldn't find that team in this server.");
  return t;
}

export async function renameTeam(db: D1Database, team: number, to: string, actor: Actor): Promise<void> {
  mustOrganize(actor);
  const t = await ownTeam(db, team, actor), name = named(to, "team"), key = keyOf(name);
  const taken = await db.prepare("SELECT id FROM teams WHERE guild = ?1 AND key = ?2 UNION SELECT team_id FROM team_aliases WHERE guild = ?1 AND key = ?2").bind(actor.guild, key).all<{ id: number }>();
  if (taken.results.some(x => x.id !== team)) throw new RuleError(`There is already a team called ${name}. Merge them if they are the same team.`);
  await db.batch([
    db.prepare("DELETE FROM team_aliases WHERE guild = ? AND key = ?").bind(actor.guild, key),
    db.prepare("UPDATE teams SET name = ?, key = ? WHERE id = ?").bind(name, key, team),
    ...(key === t.key ? [] : [db.prepare("INSERT OR REPLACE INTO team_aliases (guild, key, team_id) VALUES (?, ?, ?)").bind(actor.guild, t.key, team)]),
    history(db, actor, "team renamed", { before: t.name, after: name })]);
}

/** Folds one team into another, which keeps its name and image. */
export async function mergeTeams(db: D1Database, from: number, into: number, actor: Actor): Promise<void> {
  mustOrganize(actor);
  if (from === into) throw new RuleError("Choose two different teams.");
  const a = await ownTeam(db, from, actor), b = await ownTeam(db, into, actor);
  const refuse = () => new RuleError(`${a.name} and ${b.name} are in the same tournament, so they can't be merged.`);
  if (await db.prepare("SELECT 1 FROM pool x JOIN pool y ON y.tournament_id = x.tournament_id WHERE x.team_id = ? AND y.team_id = ?").bind(from, into).first()) throw refuse();
  const owner = await db.prepare("SELECT owner_id AS id, owner_name AS name FROM teams WHERE id IN (?1, ?2) AND owner_name IS NOT NULL ORDER BY owner_id IS NULL, id = ?1 DESC LIMIT 1").bind(into, from).first<Owner>();
  if (owner?.id) await mustBeFree(db, [from, into], { id: owner.id, name: owner.name });
  try {
    await db.batch([
      ...["pool", "seeds", "trophies", "team_aliases"].map(t => db.prepare(`UPDATE ${t} SET team_id = ? WHERE team_id = ?`).bind(into, from)),
      db.prepare("UPDATE trophies SET runner_up_id = ? WHERE runner_up_id = ?").bind(into, from),
      db.prepare("UPDATE teams SET image = coalesce(image, (SELECT image FROM teams WHERE id = ?)) WHERE id = ?").bind(from, into),
      ...(owner ? ownerStatements(db, into, owner) : []),
      db.prepare("DELETE FROM teams WHERE id = ?").bind(from),
      db.prepare("INSERT OR REPLACE INTO team_aliases (guild, key, team_id) VALUES (?, ?, ?)").bind(actor.guild, a.key, into),
      history(db, actor, "teams merged", { before: a.name, after: b.name })]);
  } catch (e) {
    if (/UNIQUE constraint failed: (pool|seeds)/.test(String(e))) throw refuse();
    throw e;
  }
}

const SIGNATURES: [string, (b: Uint8Array) => boolean][] = [
  ["image/png", b => b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71],
  ["image/jpeg", b => b[0] === 255 && b[1] === 216 && b[2] === 255],
  ["image/gif", b => b[0] === 71 && b[1] === 73 && b[2] === 70 && b[3] === 56],
  ["image/webp", b => b[0] === 82 && b[1] === 73 && b[2] === 70 && b[3] === 70 && b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80],
];
export const MAX_IMAGE_BYTES = 1024 * 1024;

/** 52 random bits. */
function imageId(): number {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return (a! & 0xfffff) * 2 ** 32 + b!;
}

/** Sets, replaces or (with null) removes an image. The type is read from the file itself, never taken on trust. */
export async function setImage(db: D1Database, target: { team: number } | { tournament: number }, image: Image | null, actor: Actor): Promise<void> {
  mustOrganize(actor);
  const isTeam = "team" in target, id = isTeam ? target.team : target.tournament;
  const name = isTeam ? (await ownTeam(db, id, actor)).name : (await load(db, actor.guild, id)).name;
  const type = image && SIGNATURES.find(([, test]) => test(image.bytes))?.[0];
  if (image && image.bytes.byteLength > MAX_IMAGE_BYTES) throw new RuleError("That image is over 1 MB. Use a smaller one, or upload it in the control panel, which shrinks it.");
  if (image && !type) throw new RuleError("That file isn't a PNG, JPG, GIF or WebP image.");
  const table = isTeam ? "teams" : "tournaments";
  await db.batch([
    db.prepare(`DELETE FROM images WHERE id = (SELECT image FROM ${table} WHERE id = ?)`).bind(id),
    ...(image ? [
      db.prepare("INSERT INTO images (id, guild, type, bytes) VALUES (?, ?, ?, ?)").bind(imageId(), actor.guild, type!, image.bytes),
      db.prepare(`UPDATE ${table} SET image = last_insert_rowid() WHERE id = ?`).bind(id),
    ] : [db.prepare(`UPDATE ${table} SET image = NULL WHERE id = ?`).bind(id)]),
    history(db, actor, image ? "image changed" : "image removed", { ...(isTeam ? {} : { tournament: id }), label: name })]);
}
