import { runCardJobs, type Clock } from "../cards/jobs.ts";
import { FORMAT_NAMES, STRUCTURE_NAMES, TROPHY_CHOICES, conditionsView, finishedText, rankingView, statsView, structureText } from "../cards/views.ts";
import type { Conditions } from "../core/conditions.ts";
import { RuleError, type Format, type Rng, type Structure } from "../core/model.ts";
import { validate, type Settings } from "../core/settings.ts";
import { after, announceDraw, findMatch, makeFixtures, newConditions, oneOffConditions, post, readScore, record, redrawAll, sideOf, type Act } from "../discord/actions.ts";
import { TOPICS, TOPIC_KEYS, channelOf, postAnnouncement, setChannels } from "../discord/channels.ts";
import { noteProblem } from "../discord/announce.ts";
import { readChoice, readPoints, readSeason } from "../discord/settings.ts";
import { cryptoRng } from "../rng.ts";
import { ranking } from "../services/cabinet.ts";
import { drawNext, fillSeed, plan, plusLater, resetDraw } from "../services/draw.ts";
import { addOption, optionsOf, removeOption } from "../services/options.ts";
import { addPast, checkPast } from "../services/past.ts";
import { runningRanking } from "../services/ranking.ts";
import { confirm, decide, rejectSubmission, settleOrder, voidResult, withdrawTeam } from "../services/results.ts";
import { MAX_IMAGE_BYTES, addTeams, archiveTournament, cancelTournament, copyTournament, createTournament, mergeTeams, removeTeam, renameTeam, setImage, setOwner, updateSettings } from "../services/setup.ts";
import { statistics } from "../services/stats.ts";
import { linkStumps, stumpsTournaments } from "../services/stumps-links.ts";
import { load } from "../services/store.ts";
import { importTournament, type Members } from "../services/transfer.ts";
import { DiscordDown, admit, callback, login, logout, look, memberOf, ownerLogin, serverOf, signedIn, type Member, type User } from "./auth.ts";
import { tournamentView } from "./view.ts";

const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
const problem = (error: string, status: number) => json({ error }, status);

/** What the page sent, read strictly: a missing or odd value is an explained refusal. */
class Input {
  constructor(private readonly raw: Record<string, unknown>) {}
  private get(k: string) { return Object.hasOwn(this.raw, k) ? this.raw[k] : undefined; }
  text = (k: string): string => { const v = this.get(k); return typeof v === "string" ? v.trim() : ""; };
  need = (k: string): string => { const v = this.text(k); if (!v) throw new RuleError(`Fill in the ${k}.`); return v; };
  id = (k: string): number => { const v = this.get(k); if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1) throw new RuleError(`Choose the ${k}.`); return v; };
  yes = (k: string): boolean => this.get(k) === true;
  list = <T extends string | number>(k: string, type: "string" | "number"): T[] => { const v = this.get(k); if (!Array.isArray(v) || !v.length || v.length > 100 || v.some(x => typeof x !== type)) throw new RuleError(`Choose the ${k}.`); return v as T[]; };
  pairs = (k: string): [string, string][] => { const v = this.get(k); return v && typeof v === "object" ? Object.entries(v).filter((p): p is [string, string] => typeof p[1] === "string" && p[1] !== "").slice(0, 16) : []; };
  oneOf = <T extends string>(k: string, names: Record<T, string>): T => { const v = this.text(k); if (!Object.hasOwn(names, v)) throw new RuleError(`Choose the ${k}.`); return v as T; };
}
const nameOf = (m: Member) => (m.nick ?? m.user.global_name ?? m.user.username).slice(0, 80);
async function person(c: Act, id: string) { const m = await memberOf(c.env, c.guild.id, id); if (!m) throw new RuleError("That person isn't a member of this server."); return { id: m.user.id, name: nameOf(m) }; }
const mine = async (c: Act, tid: number) => load(c.db, c.guild.id, tid);

/** owner is true for the bot's owner, who can do a little more than an organizer. */
type PanelAct = Act & { owner: boolean };
type Channel = { id: string; name: string };
/** The channels of this server that can be posted in, in Discord's order. Only these are ever posted to from the panel. */
async function channelsOf(c: Act): Promise<Channel[]> {
  const all = (await look<(Channel & { type: number; position: number })[]>(c.env, `/guilds/${encodeURIComponent(c.guild.id)}/channels`)) ?? [];
  return all.filter(x => x.type === 0 || x.type === 5).sort((a, b) => a.position - b.position).map(({ id, name }) => ({ id, name }));
}
const channelIn = (all: Channel[], id: string): Channel => { const x = all.find(q => q.id === id); if (!x) throw new RuleError("Choose a text channel in this server."); return x; };

type Done = string | { message: string; [k: string]: unknown };
/** Everything the panel can change. Each uses the same code as the matching Discord command. */
export const ACTIONS: Record<string, (c: PanelAct, i: Input) => Promise<Done>> = {
  "tournament.create": async (c, i) => ({ message: "Tournament created.", id: await createTournament(c.db, { name: i.need("name"), format: i.oneOf<Format>("format", FORMAT_NAMES), structure: i.oneOf<Structure>("structure", STRUCTURE_NAMES),
    settings: { trophy: i.text("trophy") ? i.oneOf<Settings["trophy"]>("trophy", TROPHY_CHOICES) : "format", ...readSeason(i.text("season")), ranked: i.text("ranked") !== "false" } }, c.actor) }),
  "tournament.copy": async (c, i) => ({ message: "Created with the same settings.", id: await copyTournament(c.db, i.id("tournament"), i.need("name"), c.actor) }),
  "tournament.import": async (c, i) => {
    const text = i.need("text"), members: Members = {};
    for (const [key, id] of i.pairs("members")) members[key] = await person(c, id);
    return { message: "Tournament imported, with its results and history.", id: await importTournament(c.db, text, members, c.actor, c.rng) };
  },
  "past.check": async (c, i) => ({ message: "", check: await checkPast(c.db, i.need("text"), c.actor) }),
  "past.add": async (c, i) => ({ message: "Added, with its trophy.", id: await addPast(c.db, i.need("text"), c.actor) }),
  "tournament.cancel": async (c, i) => { await cancelTournament(c.db, i.id("tournament"), c.actor); return "Tournament cancelled."; },
  "tournament.archive": async (c, i) => { await archiveTournament(c.db, i.id("tournament"), c.actor); return "Archived. Its trophies and ranking stay."; },
  settings: async (c, i) => {
    const s = await mine(c, i.id("tournament")), key = i.need("key");
    const patch = key === "points" ? readPoints(i.text) : key === "season" ? readSeason(i.text("season")) : readChoice(s, key, i.list<string>("values", "string"));
    if (i.yes("remake")) return makeFixtures(c, s.id, patch);
    await updateSettings(c.db, s.id, patch, c.actor);
    return "Saved.";
  },
  lock: async (c, i) => { const on = i.yes("on"); await updateSettings(c.db, i.id("tournament"), { conditionsLocked: on }, c.actor); return on ? "Venues and conditions are locked." : "Unlocked."; },

  "team.add": async (c, i) => { const added = await addTeams(c.db, i.id("tournament"), i.need("names"), c.actor); return `Added ${added.map(t => t.name).join(", ")}.`; },
  "team.owner": async (c, i) => { const team = i.id("team"), id = i.text("player"), who = id ? await person(c, id) : null; await setOwner(c.db, team, who, c.actor); return who ? `${who.name} owns the team, in every tournament.` : "That team has no owner now."; },
  "team.remove": async (c, i) => { await removeTeam(c.db, i.id("tournament"), i.id("team"), c.actor); return "Team taken out."; },
  "team.withdraw": (c, i) => { const t = i.id("tournament"); return after(c, t, withdrawTeam(c.db, t, i.id("team"), c.actor, c.rng), "Team withdrawn."); },
  "team.rename": async (c, i) => { await renameTeam(c.db, i.id("team"), i.need("name"), c.actor); return "Renamed."; },
  "team.merge": async (c, i) => { await mergeTeams(c.db, i.id("team"), i.id("into"), c.actor); return "Merged."; },
  "image.remove": async (c, i) => { await setImage(c.db, i.text("of") === "tournament" ? { tournament: i.id("tournament") } : { team: i.id("team") }, null, c.actor); return "Image removed."; },

  "fixtures.preview": async (c, i) => {
    const s = await mine(c, i.id("tournament")), teams = s.teamCount ?? s.entries.length;
    validate(s.settings, s.structure, s.format, teams);
    const list = plan(s, teams, c.rng).matches.filter(m => m.away !== null), rounds = new Set(list.map(m => m.round)).size;
    return `${teams} seeds, ${list.length} matches over ${rounds} round${rounds === 1 ? "" : "s"}${plusLater(s)}.${s.matches.length ? " This replaces the current fixtures and empties the draw." : ""}`;
  },
  "fixtures.generate": (c, i) => makeFixtures(c, i.id("tournament")),
  "draw.next": async (c, i) => { const t = i.id("tournament"), d = await drawNext(c.db, t, c.actor, c.rng), { name, left } = await announceDraw(c, t, d.seed); return { message: `Seed ${d.seed} is ${name}.`, seed: d.seed, name, left }; },
  "draw.fill": async (c, i) => { const t = i.id("tournament"), seed = i.id("seed"); await fillSeed(c.db, t, seed, i.id("team"), c.actor); return `Seed ${seed} is ${(await announceDraw(c, t, seed)).name}.`; },
  "draw.reset": async (c, i) => { await resetDraw(c.db, i.id("tournament"), c.actor); return "Every seed is empty again."; },

  result: async (c, i) => {
    const { s, m } = await findMatch(c, i.id("match")), kind = i.oneOf("kind", { played: "", told: "", shortened: "", walkover: "", none: "", unplayed: "", unfinished: "" }), winner = sideOf(i.text("winner")), through = sideOf(i.text("through"));
    if (kind === "walkover" && !winner) throw new RuleError("Choose who gets the win.");
    return record(c, m.id, s.id, kind === "walkover" ? { kind, winner: winner! } : kind === "unplayed" || kind === "unfinished" ? { kind } : kind === "none" ? { kind, ...(through ? { through } : {}) } : readScore(s, kind, i.text), i.yes("override"));
  },
  "result.accept": async (c, i) => { const id = i.id("submission"), tid = await submissionIn(c, id); return after(c, tid, confirm(c.db, id, c.actor, c.rng), "Score accepted."); },
  "result.reject": async (c, i) => { const id = i.id("submission"); await submissionIn(c, id); await rejectSubmission(c.db, id, c.actor); return "Score thrown out."; },
  "result.void": async (c, i) => { const { s, m } = await findMatch(c, i.id("match")); return after(c, s.id, voidResult(c.db, m.id, c.actor, c.rng), "Result removed. The history keeps it."); },
  "result.decide": async (c, i) => { const { s, m } = await findMatch(c, i.id("match")), w = sideOf(i.text("winner")); if (!w) throw new RuleError("Choose who goes through."); return after(c, s.id, decide(c.db, m.id, w, c.actor, c.rng), "Decided."); },
  "table.settle": async (c, i) => { const t = i.id("tournament"); return after(c, t, settleOrder(c.db, t, i.list<number>("teams", "number"), c.actor, c.rng), "Order saved."); },

  "conditions.redraw": (c, i) => newConditions(c, i.id("match"), null),
  "conditions.redrawAll": (c, i) => redrawAll(c, i.id("tournament")),
  "conditions.set": async (c, i) => {
    const id = i.id("match"), patch: Partial<Conditions> = {};
    for (const k of ["venue", "pitch", "age", "cracks", "hardness"] as const) if (i.text(k)) patch[k] = i.text(k).slice(0, 80);
    if (!Object.keys(patch).length) throw new RuleError("Choose at least one thing to change.");
    return newConditions(c, id, patch);
  },
  "conditions.oneOff": async (c, i) => {
    const conditions = await oneOffConditions(c, i.text("region"), i.yes("noSmall"), i.text("venue") || undefined);
    if (i.yes("post")) await post(c, conditionsView(conditions, "One-off game"));
    return { message: i.yes("post") ? "Drawn and posted to Discord." : "Drawn.", conditions };
  },
  "option.add": async (c, i) => { await addOption(c.db, i.need("kind"), i.need("value"), { region: i.text("region"), small: i.yes("small") }, c.actor); return "Saved. New draws can use it."; },
  "option.remove": async (c, i) => { await removeOption(c.db, i.need("kind"), i.need("value"), c.actor); return "Removed. Existing fixtures keep it."; },
  channels: async (c, i) => {
    const all = await channelsOf(c), want = Object.fromEntries(TOPIC_KEYS.flatMap(t => (i.text(t) ? [[t, i.text(t)]] : [])));
    if (!Object.keys(want).length) throw new RuleError("Choose the channels.");
    // One already in use may have been deleted since, so only a new choice is checked.
    for (const t of TOPIC_KEYS) if (want[t] && want[t] !== channelOf(c.guild, t)) channelIn(all, want[t]);
    await setChannels(c, want, id => `#${channelIn(all, id).name}`);
    return "Channels saved.";
  },
  announce: async (c, i) => {
    if (!c.owner) throw new RuleError("Only the bot's owner can post announcements.");
    const text = i.need("text"), to = channelIn(await channelsOf(c), i.need("channel"));
    await postAnnouncement(c, to, text, i.yes("everyone"));
    return `Posted in #${to.name}.`;
  },
  "stumps.link": async (c, i) => {
    if (!c.owner) throw new RuleError("Only the bot's owner can choose what is ranked.");
    await linkStumps(c.db, i.need("name"), i.yes("ranked") ? i.id("tournament") : null, c.actor);
    return "Saved.";
  },
  "problem.dismiss": async c => { await noteProblem(c.db, c.guild.id, null); return "Dismissed."; },
};
async function submissionIn(c: Act, id: number): Promise<number> {
  const tid = await c.db.prepare("SELECT x.tournament_id AS id FROM submissions x JOIN tournaments t ON t.id = x.tournament_id WHERE x.id = ? AND t.guild = ?").bind(id, c.guild.id).first<number>("id");
  if (!tid) throw new RuleError("That score has already been dealt with.");
  return tid;
}

async function read(c: PanelAct, path: string, q: URLSearchParams): Promise<Response> {
  const one = path.match(/^\/t\/(\d{1,15})$/);
  if (one) return json(tournamentView(await mine(c, Number(one[1])), c.actor.id));
  if (path === "") {
    const [list, teams] = await c.db.batch<any>([
      c.db.prepare(`SELECT t.id, t.name, t.format, t.structure, t.status, t.archived, t.image, (SELECT count(*) FROM pool p WHERE p.tournament_id = t.id) AS teams,
        (SELECT count(*) FROM matches m WHERE m.tournament_id = t.id AND m.away IS NOT NULL) AS matches, (SELECT count(*) FROM matches m WHERE m.tournament_id = t.id AND m.away IS NOT NULL AND m.result IS NOT NULL) AS played,
        (SELECT count(*) FROM submissions x WHERE x.tournament_id = t.id AND x.status IN ('pending', 'disputed')) AS waiting, w.name AS champion, t.finished_at, t.past
        FROM tournaments t LEFT JOIN trophies r ON r.tournament_id = t.id LEFT JOIN teams w ON w.id = r.team_id WHERE t.guild = ? ORDER BY t.status IN ('setup', 'active') DESC, coalesce(t.finished_at, t.created_at) DESC, t.id DESC LIMIT 100`).bind(c.guild.id),
      c.db.prepare("SELECT id, name, image, owner_name AS owner FROM teams WHERE guild = ? ORDER BY name LIMIT 500").bind(c.guild.id)]);
    return json({ tournaments: list!.results.map(t => ({ ...t, past: t.past && JSON.parse(t.past) })).map(({ past, ...t }) => ({ ...t, archived: !!t.archived, finished: finishedText(t.finished_at, past), formatName: FORMAT_NAMES[t.format as Format], scoreless: !!past?.champion, structureName: structureText({ structure: t.structure, past }) })),
      teams: teams!.results, options: await optionsOf(c.db, c.guild.id), formats: FORMAT_NAMES, structures: STRUCTURE_NAMES, trophies: TROPHY_CHOICES, channel: !!c.guild.channel, problem: !!c.guild.post_problem, owner: c.owner });
  }
  if (path === "/channels") return json({ channels: await channelsOf(c), main: c.guild.channel, topics: TOPIC_KEYS.map(key => ({ key, ...TOPICS[key], channel: channelOf(c.guild, key) })) });
  if (path === "/history") {
    const t = Number(q.get("tournament")), m = Number(q.get("match")), before = Number(q.get("before")) || Number.MAX_SAFE_INTEGER;
    const by = m ? "match_id = ?2" : t ? "tournament_id = ?2" : "?2 = 0";
    const { results } = await c.db.prepare(`SELECT id, at, by_name AS by, what, label, before, after FROM history WHERE guild = ?1 AND ${by} AND id < ?3 ORDER BY id DESC LIMIT 50`).bind(c.guild.id, m || t || 0, before).all();
    return json({ rows: results, more: results.length === 50 });
  }
  if (path === "/cabinets") {
    const formats = Object.keys(FORMAT_NAMES) as Format[], [cabinets, all, ...own] = await Promise.all([ranking(c.db, c.guild.id), runningRanking(c.db, c.guild.id), ...formats.map(f => runningRanking(c.db, c.guild.id, f))]);
    const played = own.filter(r => r.length).length;
    return json({ cabinets, rankings: [rankingView(all), ...(played > 1 ? own.flatMap((r, i) => (r.length ? [rankingView(r, formats[i])] : [])) : [])].map(v => ({ title: v.head.title, note: v.note, rows: v.rows })) });
  }
  if (path === "/stats") {
    const t = q.get("tournament"), f = q.get("format");
    if ((t && !/^\d{1,15}$/.test(t)) || (f && !Object.hasOwn(FORMAT_NAMES, f))) throw new RuleError("Choose a tournament or a match format.");
    const name = t ? (await c.db.prepare("SELECT name FROM tournaments WHERE id = ? AND guild = ?").bind(Number(t), c.guild.id).first<string>("name")) ?? (() => { throw new RuleError("I couldn't find that tournament in this server."); })() : null;
    const stumps = c.env.STUMPS_GUILD === c.guild.id;
    return json({ ...statsView(await statistics(c.db, c.guild.id, t ? { tournament: Number(t) } : { ...(f ? { format: f as Format } : {}), ...(q.get("games") === "overall" ? { overall: true, stumps } : {}) }), name),
      ...(c.owner && stumps && !t ? { stumps: await stumpsTournaments(c.db, c.guild.id) } : {}) });
  }
  if (path === "/members") {
    const query = (q.get("q") ?? "").trim().slice(0, 80);
    const found = query ? await look<Member[]>(c.env, `/guilds/${encodeURIComponent(c.guild.id)}/members/search?${new URLSearchParams({ query, limit: "10" })}`) : [];
    return json({ members: (found ?? []).map(m => ({ id: m.user.id, name: nameOf(m) })) });
  }
  return problem("Not found", 404);
}

async function change(c: PanelAct, path: string, q: URLSearchParams, request: Request): Promise<Response> {
  if (Number(request.headers.get("content-length")) > 2_000_000) return problem("That is too big to send.", 413);
  if (path === "/image") {
    const bytes = new Uint8Array(await request.arrayBuffer()), team = Number(q.get("team")), tournament = Number(q.get("tournament"));
    if (!Number.isSafeInteger(team || tournament) || !(team || tournament)) return problem("Choose what the image is for.", 400);
    if (bytes.length > MAX_IMAGE_BYTES) return problem("That image is over 1 MB. Use a smaller one.", 400);
    await setImage(c.db, team ? { team } : { tournament }, { type: "", bytes }, c.actor);
    return json({ message: "Image saved. New cards will use it." });
  }
  if (path !== "/do") return problem("Not found", 404);
  let body: unknown;
  try { body = await request.json(); } catch { body = null; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return problem("I couldn't read that request.", 400);
  const name = (body as { action?: unknown }).action;
  if (typeof name !== "string" || !Object.hasOwn(ACTIONS, name)) return problem("I don't know that action. Reload the page.", 400);
  const done = await ACTIONS[name]!(c, new Input(body as Record<string, unknown>));
  return json(typeof done === "string" ? { message: done } : done);
}

/** Answers the control panel's requests, or null if the address isn't one of its own. */
export async function panel(request: Request, env: Env, ctx: Pick<ExecutionContext, "waitUntil">, deps: { rng: Rng; clock?: Clock } = { rng: cryptoRng }): Promise<Response | null> {
  const url = new URL(request.url), { pathname } = url, reading = request.method === "GET";
  if (reading && pathname === "/login") return login(request, env);
  if (reading && pathname === "/callback") return callback(request, env);
  if (pathname !== "/logout" && pathname !== "/owner" && !pathname.startsWith("/api/")) return null;
  // A change must come from the panel itself. Browsers always say which site a request came from.
  if (!reading && (request.method !== "POST" || request.headers.get("origin") !== url.origin)) return problem("That request didn't come from the control panel.", 403);
  if (pathname === "/logout") return reading ? problem("Not found", 404) : logout();
  if (pathname === "/owner") {
    if (reading) return problem("Not found", 404);
    if (Number(request.headers.get("content-length")) > 2_000) return problem("That is too long.", 413);
    const body = await request.json<{ passcode?: unknown } | null>().catch(() => null);
    return ownerLogin(env, body?.passcode);
  }
  const user: User | null = await signedIn(request, env);
  if (!user) return problem("Sign in to continue.", 401);
  try {
    if (pathname === "/api/me" && reading) {
      const { results } = await env.DB.prepare("SELECT id FROM guilds WHERE channel IS NOT NULL LIMIT 15").all<{ id: string }>();
      const servers = await Promise.all(results.map(async g => { if (!(await admit(env, user, g.id))) return []; const s = await serverOf(env, g.id); return s ? [{ id: g.id, name: s.name, icon: s.icon }] : []; }));
      return json({ user: { id: user.id, name: user.name }, servers: servers.flat() });
    }
    const at = pathname.match(/^\/api\/guilds\/([\w-]{1,80})(\/.*)?$/);
    if (!at) return problem("Not found", 404);
    const path = at[2] ?? "";
    if (!reading && path === "/do" && !request.headers.get("content-type")?.startsWith("application/json")) return problem("That request didn't come from the control panel.", 403);
    const allowed = await admit(env, user, at[1]!);
    if (!allowed) return problem("You need the tournament organizer role in that server.", 403);
    const c: PanelAct = { env, db: env.DB, rng: deps.rng, ...allowed };
    if (reading) return await read(c, path, url.searchParams);
    const answer = await change(c, path, url.searchParams, request);
    // Cards are drawn after the answer. A refused one is remembered and shown on the next visit.
    ctx.waitUntil(runCardJobs(env, deps.clock, undefined, 2).then(async refused => { for (const r of refused) await noteProblem(env.DB, r.guild, r.channel); }).catch(e => console.error(e)));
    return answer;
  } catch (e) {
    if (e instanceof RuleError) return problem(e.message, 400);
    if (e instanceof DiscordDown) return problem("Discord didn't answer, so I couldn't check who you are. Nothing was changed. Try again in a minute.", 502);
    console.error(e);
    return problem("Something went wrong on the server. Reload to see what was saved.", 500);
  }
}
