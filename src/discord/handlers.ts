import { queueCard, runCardJobs, type Refused } from "../cards/jobs.ts";
import { STATS, onlyStat, FORMAT_NAMES, announcement, bracketView, cabinetView, conditionsView, fixturesView, rankingView, statsView, tableView, type View } from "../cards/views.ts";
import type { Conditions } from "../core/conditions.ts";
import { RuleError, type Format, type Side, type Structure } from "../core/model.ts";
import { formatInnings } from "../core/score.ts";
import { validate, type Settings } from "../core/settings.ts";
import { toEmbeds } from "../cards/embed.ts";
import { cryptoRng } from "../rng.ts";
import { cabinet, ranking, teamOf } from "../services/cabinet.ts";
import { drawNext, fillSeed, plan, plusLater, resetDraw } from "../services/draw.ts";
import { addOption, removeOption } from "../services/options.ts";
import { matchLabel, needsWinner, sideName } from "../services/progress.ts";
import { addPast, checkPast } from "../services/past.ts";
import { runningRanking } from "../services/ranking.ts";
import { confirm, decide, dispute, rejectSubmission, resultText, settleOrder, voidResult, withdrawTeam, type Event, type Input } from "../services/results.ts";
import { MAX_IMAGE_BYTES, addTeams, archiveTournament, assign, cancelTournament, copyTournament, createTournament, keyOf, mergeTeams, needsRemake, removeTeam, renameTeam, setImage, tidy, updateSettings, type Image } from "../services/setup.ts";
import { conditionsText, entryOf, load, type State } from "../services/store.ts";
import { statistics } from "../services/stats.ts";
import { importTournament } from "../services/transfer.ts";
import { addStarterTeams } from "../starter/teams.ts";
import { after, announceDraw, findMatch, makeFixtures, newConditions, oneOffConditions, readScore, record, redrawAll } from "./actions.ts";
import { announce, guildOf, noteProblem } from "./announce.ts";
import { call, download, postMessage, wire, type Message } from "./api.ts";
import { TOPICS, TOPIC_KEYS, cannotPost, channelOf, setChannels } from "./channels.ts";
import { Opts, actorOf, ask, field, form, formFields, isManager, menu, say, button, row, type Call, type Deps, type File, type Interaction, type Reply } from "./interaction.ts";
import { choices, running } from "./pickers.ts";
import { FORMS, panel, readChoice, readPoints, readSeason } from "./settings.ts";

type Handler = { who: "all" | "organizer" | "manager"; run: (c: Call) => Promise<Reply | string> } | { who: "all" | "organizer"; form: (c: Call) => Promise<object> };
const PRIVATE = 64, ON_ITS_WAY = "On its way.";

// Finding what a command is about

async function tournament(c: Call, reading = false): Promise<State> {
  if (c.opts.text("tournament")) return load(c.db, c.guild.id, c.opts.id("tournament"));
  const ids = await running(c.db, c.guild.id);
  if (ids.length > 1) throw new RuleError("Several tournaments are running. Choose one in the tournament option.");
  const last = !ids.length && reading ? await c.db.prepare("SELECT id FROM tournaments WHERE guild = ? AND status = 'finished' ORDER BY finished_at DESC LIMIT 1").bind(c.guild.id).first<number>("id") : null;
  const id = ids[0] ?? last;
  if (!id) throw new RuleError(reading ? "There is no tournament here yet." : "No tournament is running. Start one with /tournament create.");
  return load(c.db, c.guild.id, id);
}
const matchOf = (c: Call, id = c.opts.id("match")) => findMatch(c, id);
const side = (c: Call, name: string): Side => { const v = c.opts.need(name); if (v !== "home" && v !== "away") throw new RuleError("Pick the team from the list."); return v; };
const teamIn = (s: State, id: number) => { const e = s.entries.find(x => x.team === id); if (!e) throw new RuleError("That team isn't in this tournament."); return e; };
const teamName = async (c: Call, id: number) => { const n = await c.db.prepare("SELECT name FROM teams WHERE id = ? AND guild = ?").bind(id, c.guild.id).first<string>("name"); if (!n) throw new RuleError("I couldn't find that team in this server."); return n; };

/** Posts a card where the person asked for it. */
const show = (c: Call, view: View, components?: object[]) => queueCard(c.db, { guild: c.guild.id, channel: c.here, view, style: "night", ...(components ? { message: { components } } : {}) });

async function image(file: File | undefined): Promise<Image | null> {
  if (!file) return null;
  if (file.size > MAX_IMAGE_BYTES) throw new RuleError("That image is over 1 MB. Use a smaller one, or upload it in the control panel, which shrinks it.");
  const b = await download(file, MAX_IMAGE_BYTES);
  if (!b) throw new RuleError("I couldn't download that image from Discord. Try attaching it again.");
  return { type: "", bytes: new Uint8Array(b) };
}

/** Why a tournament has nothing to show: nobody knows its scores, or it isn't there yet. */
const missing = (s: State, yet: string) => new RuleError(s.past?.champion ? `The bot only has its champion for ${say(s.name)}, so there are no matches to show.` : yet);

// Scores

const HOW = { played: "Enter score", shortened: "Shortened match" } as const;
async function scoreForm(c: Call, how: keyof typeof HOW): Promise<object> {
  const { s, m } = await matchOf(c), home = sideName(s, m, "home"), away = sideName(s, m, "away"), test = s.format === "TEST";
  if (!c.actor.organizer && ![m.home, m.away].some(x => x !== null && entryOf(s, x)?.playerId === c.actor.id)) throw new RuleError("Only an organizer or the two participants can enter this score.");
  if (m.away === null) throw new RuleError("That team has a bye, so there is no match to score.");
  if (!entryOf(s, m.home) || !entryOf(s, m.away)) throw new RuleError("Both teams need to be drawn before this match can be scored.");
  const old = m.result?.score, first = old?.battedFirst, was = (x: Side | undefined) => (old && x ? old[x].map(formatInnings).join(", ") : undefined), second = first && (first === "home" ? "away" : "home");
  const who = [{ label: home, value: "home" }, { label: away, value: "away" }];
  const example = test ? "Both innings, like 412, 240/6d" : "Like 180/5 (20) or 150 all out (18.3)";
  return form(`res:${m.id}:${how}${c.opts.yes("override") ? ":o" : ""}`, `${HOW[how]}: ${home} v ${away}`, [
    field.menu("Who batted first?", menu("first", who.map(o => ({ ...o, default: o.value === first })))),
    field.text("Batted first", "s1", example, was(first)), field.text("Batted second", "s2", example, was(second)),
    ...(how === "shortened" ? [field.menu("Who won?", menu("winner", who))]
      : test ? [field.menu("Result", menu("outcome", [{ label: `${home} won`, value: "home" }, { label: `${away} won`, value: "away" }, { label: "Draw", value: "draw" }, { label: "Tie", value: "tie" }]))]
      : needsWinner(m) || s.settings.leagueSuperOver ? [field.menu("Super Over winner", menu("super", who, { required: false, min_values: 0 }), "Only if the scores were level")] : []),
    field.upload("Screenshot", "file", "Optional")]);
}

async function scoreSent(c: Call, i: Interaction, id: number, how: string, override: boolean): Promise<string> {
  const { text, file } = formFields(i), { s, m } = await matchOf(c, id), a = text("s1"), b = text("s2");
  let reply: string;
  try {
    reply = await record(c, id, s.id, readScore(s, how, text), override);
  } catch (e) {
    if (!(e instanceof RuleError)) throw e;
    throw new RuleError(`${e.message}\nYou entered: \`${a.replace(/`/g, "")}\` and \`${b.replace(/`/g, "")}\`. Nothing was saved.`);
  }
  if (file && c.guild.channel) {
    const bytes = await download(file, 8_000_000), type = (file.filename?.split(".").at(-1) ?? "png").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "png", name = `${sideName(s, m, "home")} v ${sideName(s, m, "away")}`;
    if (!bytes) reply += " I couldn't copy the screenshot, so post it in the channel yourself.";
    else await postMessage(c.env, channelOf(c.guild, "results")!, { content: `Screenshot for ${say(name)}, from ${say(c.actor.name)}` }, { file: { name: `screenshot.${type}`, type: "application/octet-stream", bytes, description: `Screenshot of ${name}` } });
  }
  return reply;
}
const organizerResult = async (c: Call, input: Input) => { const { s, m } = await matchOf(c); return record(c, m.id, s.id, input, !!c.opts.yes("override")); };

// Commands

export const HANDLERS: Record<string, Handler> = {
  setup: { who: "manager", run: async c => {
    const channel = c.opts.need("channel"), role = c.opts.need("organizer_role");
    const fresh = !(await c.db.prepare("SELECT 1 FROM guilds WHERE id = ? AND channel IS NOT NULL").bind(c.guild.id).first());
    await c.db.prepare("INSERT INTO guilds (id, organizer_role, channel) VALUES (?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET organizer_role = ?2, channel = ?3, post_problem = NULL").bind(c.guild.id, role, channel).run();
    const added = fresh ? await addStarterTeams(c.db, { ...c.actor, organizer: true }) : 0;
    const r = await postMessage(c.env, channel, { content: "Tournament cards will be posted here." });
    if (!r.ok) return `Saved, but ${cannotPost(`<#${channel}>`)}`;
    return `Ready. Cards go to <#${channel}>, and <@&${role}> can run tournaments.${added ? ` ${added} teams are ready with their logos.` : ""} Next: \`/tournament create\`.\nSo I can call the organizers when something needs them, open Server Settings, Roles, <@&${role}>, and turn on **Allow anyone to @mention this role**.`;
  } },
  channels: { who: "organizer", run: async c => {
    await setChannels(c, Object.fromEntries(TOPIC_KEYS.flatMap(t => { const to = c.opts.text(t === "hall" ? "hall_of_fame" : t); return to ? [[t, to]] : []; })), id => `<#${id}>`);
    return ["**Where cards go**", ...TOPIC_KEYS.map(t => `${TOPICS[t].name}: <#${channelOf(c.guild, t)}>`), `Everything else, and calls for an organizer, go to <#${c.guild.channel}>.`].join("\n");
  } },
  help: { who: "all", run: async c => [
    "**Anyone**", "`/fixtures view`, `/table show`, `/bracket`, `/tournament show`, `/team list`, `/ranking`, `/stats`, `/cabinet player`, `/cabinet team`, `/cabinet all`, `/result history`", "`/conditions generate` draws a ground and pitch for any game.",
    "**If you have a team**", "`/matches mine` shows your matches. `/result submit` enters a score and `/result edit` corrects one. Your opponent confirms.",
    ...(c.actor.organizer ? ["**Organizers**", "1. `/tournament create`, then `/tournament settings`", "2. `/team add`, `/team assign`, `/team image`", "3. `/fixtures generate`, then `/draw next` for each seed", "`/channels` sends fixtures, results, tables and the hall of fame to channels of their own", "Old tournaments: `/tournament past` adds one with its real dates", "Also: `/result walkover`, `noresult`, `shortened`, `decide`, `void`; `/table settle`; `/team withdraw`; `/conditions reroll`, `reroll-all`, `lock`, `set`"] : [])].join("\n") },

  "tournament create": { who: "organizer", run: async c => {
    const file = await image(c.opts.file("image")), id = await createTournament(c.db, { name: c.opts.need("name"), format: c.opts.need("format") as Format, structure: c.opts.need("structure") as Structure,
      settings: { trophy: (c.opts.text("trophy") ?? "format") as Settings["trophy"], season: c.opts.whole("season") ?? null, ranked: c.opts.yes("ranked") ?? true }, ...(c.opts.whole("teams") ? { teamCount: c.opts.whole("teams") } : {}) }, c.actor);
    if (file) await setImage(c.db, { tournament: id }, file, c.actor);
    return "Created. Change the rules with `/tournament settings`, add teams with `/team add`, then run `/fixtures generate`.";
  } },
  "tournament show": { who: "all", run: async c => { await show(c, announcement(await tournament(c, true))); return ON_ITS_WAY; } },
  "tournament settings": { who: "organizer", run: async c => panel(await tournament(c)) },
  "tournament image": { who: "organizer", run: async c => { const s = await tournament(c, true), file = await image(c.opts.file("image")); await setImage(c.db, { tournament: s.id }, file, c.actor); return file ? "Banner saved. New cards will use it." : "Banner removed."; } },
  "tournament copy": { who: "organizer", run: async c => { await copyTournament(c.db, c.opts.id("from"), c.opts.need("name"), c.actor); return "Created with the same settings. Add teams with `/team add`."; } },
  "tournament import": { who: "organizer", run: async c => {
    const file = c.opts.file("file"), b = file && (await download(file, 500_000));
    if (!b) throw new RuleError("I couldn't read that file. Attach the text from \"Copy everything for the bot\", under 500 KB.");
    const s = await load(c.db, c.guild.id, await importTournament(c.db, new TextDecoder().decode(b), {}, c.actor, c.rng));
    const left = s.entries.filter(e => !e.playerId);
    return `${say(s.name)} is in, with ${s.matches.filter(m => m.result).length} results and its history.${left.length ? ` Now set the owners of ${left.map(e => say(e.name)).join(", ")} with \`/team assign\`. They keep their team in every tournament.` : ""}`;
  } },
  "tournament past": { who: "organizer", run: async c => {
    const file = c.opts.file("file"), b = file && (await download(file, 100_000));
    if (!b) throw new RuleError("I couldn't read that file. Attach a text file under 100 KB.");
    const text = new TextDecoder().decode(b), p = await checkPast(c.db, text, c.actor), save = c.opts.yes("save"), odd = [...p.warnings, ...p.notes].map(n => `- ${say(n)}`);
    if (save) await addPast(c.db, text, c.actor);
    const content = clip([save ? `${say(p.name)} is in, with its trophy${p.results ? " and ratings" : ""}.` : `**${say(p.name)}**: ${p.results ? `${p.teams} teams, ${p.results} results` : p.structure.toLowerCase()}, ${p.dates}. Trophy: ${p.trophy}`, `Champions: ${say(p.champion)}. ${say(p.how)}.${p.runnerUp ? ` Runner-up: ${say(p.runnerUp)}.` : ""}`,
      ...(save ? [] : ["Nothing is saved yet. If this is right, run it again with `save` set to True."]), ...odd]);
    return { content, ...(p.table && !save ? { embeds: toEmbeds(p.table) } : {}) };
  } },
  "tournament cancel": { who: "organizer", run: async c => { const s = await tournament(c); return ask(`Cancel ${say(s.name)}? It can't be restarted, and it awards nothing.`, "Cancel the tournament", `cancel:${s.id}`); } },
  "tournament archive": { who: "organizer", run: async c => { await archiveTournament(c.db, c.opts.id("tournament"), c.actor); return "Archived. Its trophies and ranking stay."; } },

  "team add": { who: "organizer", run: async c => { const s = await tournament(c), added = await addTeams(c.db, s.id, c.opts.need("names"), c.actor); return `Added ${added.map(t => say(t.name)).join(", ")}. ${s.entries.length + added.length} teams so far.`; } },
  "team assign": { who: "organizer", run: async c => { const s = await tournament(c), e = teamIn(s, c.opts.id("team")), who = c.opts.user("player"); await assign(c.db, s.id, e.team, who, c.actor); return who ? `${say(who.name)} now has ${say(e.name)}, in this tournament and later ones.` : `Nobody has ${say(e.name)} now.`; } },
  "team image": { who: "organizer", run: async c => { const id = c.opts.id("team"), file = await image(c.opts.file("image")); await setImage(c.db, { team: id }, file, c.actor); return file ? "Logo saved. New cards will use it." : "Logo removed."; } },
  "team list": { who: "all", run: async c => {
    const { results } = await c.db.prepare("SELECT name, owner_id, owner_name FROM teams WHERE guild = ? ORDER BY name").bind(c.guild.id).all<{ name: string; owner_id: string | null; owner_name: string | null }>();
    if (!results.length) return "There are no teams yet.";
    return clip(["**Teams and their players**", ...results.map(t => `${say(t.name)}: ${t.owner_id ? `<@${t.owner_id}>` : t.owner_name ? `${say(t.owner_name)} (Discord not linked)` : "no player"}`)]);
  } },
  "team rename": { who: "organizer", run: async c => { await renameTeam(c.db, c.opts.id("team"), c.opts.need("name"), c.actor); return `Renamed to ${say(tidy(c.opts.need("name")))}.`; } },
  "team merge": { who: "organizer", run: async c => { const a = c.opts.id("from"), b = c.opts.id("into"); return ask(`Merge ${say(await teamName(c, a))} into ${say(await teamName(c, b))}? This can't be undone.`, "Merge them", `merge:${a}:${b}`); } },
  "team remove": { who: "organizer", run: async c => { const s = await tournament(c), e = teamIn(s, c.opts.id("team")); await removeTeam(c.db, s.id, e.team, c.actor); return `${say(e.name)} is out of ${say(s.name)}.`; } },
  "team withdraw": { who: "organizer", run: async c => { const s = await tournament(c), e = teamIn(s, c.opts.id("team"));
    return ask(`Withdraw ${say(e.name)} from ${say(s.name)}? This can't be undone. If it has played fewer than half its matches, its results stop counting. Otherwise its other opponents get walkovers.`, "Withdraw the team", `withdraw:${s.id}:${e.team}`); } },

  "fixtures generate": { who: "organizer", run: async c => {
    const s = await tournament(c), teams = s.teamCount ?? s.entries.length;
    validate(s.settings, s.structure, s.format, teams);
    const list = plan(s, teams, c.rng).matches.filter(m => m.away !== null), rounds = new Set(list.map(m => m.round)).size;
    return ask(`${say(s.name)}: ${teams} seeds, ${list.length} matches over ${rounds} round${rounds === 1 ? "" : "s"}${plusLater(s)}.${s.matches.length ? " This replaces the current fixtures and empties the draw." : ""}`, "Make the fixtures", `generate:${s.id}`, !!s.matches.length);
  } },
  "fixtures view": { who: "all", run: async c => {
    const s = await tournament(c, true), round = c.opts.whole("round"), v = fixturesView(s, m => round === undefined || m.round === round);
    if (!v.sections.length) throw missing(s, s.matches.length ? "There is no such round yet." : "There are no fixtures yet.");
    await show(c, v); return ON_ITS_WAY;
  } },
  "draw next": { who: "organizer", run: async c => { const s = await tournament(c), d = await drawNext(c.db, s.id, c.actor, c.rng); return (await announceDraw(c, s.id, d.seed)).text; } },
  "draw fill": { who: "organizer", run: async c => { const s = await tournament(c), seed = c.opts.whole("seed")!; await fillSeed(c.db, s.id, seed, c.opts.id("team"), c.actor); return (await announceDraw(c, s.id, seed)).text; } },
  "draw reset": { who: "organizer", run: async c => { const s = await tournament(c); return ask(`Empty every seed in ${say(s.name)}?`, "Reset the draw", `reset:${s.id}`); } },

  "table show": { who: "all", run: async c => {
    const s = await tournament(c, true);
    if (s.structure === "KO") throw missing(s, "A knockout has no table. Try /bracket.");
    if (!s.matches.length) throw new RuleError("There are no fixtures yet.");
    await show(c, tableView(s)); return ON_ITS_WAY;
  } },
  "table settle": { who: "organizer", run: async c => {
    const s = await tournament(c), order = c.opts.need("order").split(",").filter(x => tidy(x)).map(n => { const e = s.entries.find(x => keyOf(x.name) === keyOf(n)); if (!e) throw new RuleError(`${tidy(n).slice(0, 40)} isn't in this tournament.`); return e.team; });
    return after(c, s.id, settleOrder(c.db, s.id, order, c.actor, c.rng), "Order saved.");
  } },
  bracket: { who: "all", run: async c => { const s = await tournament(c, true), v = bracketView(s); if (!v) throw missing(s, "There are no knockout matches yet."); await show(c, v); return ON_ITS_WAY; } },
  "matches mine": { who: "all", run: async c => {
    const all = await Promise.all((await running(c.db, c.guild.id)).map(id => load(c.db, c.guild.id, id)));
    const lines = all.flatMap(s => s.matches.filter(m => m.away !== null && [m.home, m.away].some(x => entryOf(s, x!)?.playerId === c.actor.id))
      .map(m => ({ done: !!m.result, line: `${all.length > 1 ? `${say(s.name)}, ` : ""}${matchLabel(s, m)}: **${say(sideName(s, m, "home"))} v ${say(sideName(s, m, "away"))}**\n${say(m.result ? resultText(s, m, m.result)! : m.conditions ? conditionsText(m.conditions) : "Not played yet")}` })));
    if (!lines.length) return "You have no matches in a running tournament.";
    return clip([`${lines.filter(l => !l.done).length} still to play`, ...lines.sort((a, b) => Number(a.done) - Number(b.done)).map(l => l.line)]);
  } },

  "result submit": { who: "all", form: c => scoreForm(c, "played") },
  "result edit": { who: "all", form: c => scoreForm(c, "played") },
  "result shortened": { who: "organizer", form: c => scoreForm(c, "shortened") },
  "result walkover": { who: "organizer", run: c => organizerResult(c, { kind: "walkover", winner: side(c, "winner") }) },
  "result noresult": { who: "organizer", run: c => organizerResult(c, { kind: "none", ...(c.opts.text("through") ? { through: side(c, "through") } : {}) }) },
  "result decide": { who: "organizer", run: async c => { const { s, m } = await matchOf(c); return after(c, s.id, decide(c.db, m.id, side(c, "winner"), c.actor, c.rng), "Decided."); } },
  "result void": { who: "organizer", run: async c => { const { s, m } = await matchOf(c); return after(c, s.id, voidResult(c.db, m.id, c.actor, c.rng), "Result removed. The history keeps it."); } },
  "result history": { who: "all", run: async c => {
    const one = c.opts.text("match") ? (await matchOf(c)).m.id : null, s = one ? null : await tournament(c, true);
    const { results } = await c.db.prepare(`SELECT at, by_name, what, label, before, after FROM history WHERE guild = ?1 AND ${one ? "match_id" : "tournament_id"} = ?2 ORDER BY id DESC LIMIT 20`).bind(c.guild.id, one ?? s!.id).all<any>();
    if (!results.length) return "Nothing has changed yet.";
    const short = (t: string | null) => (t ? say(t.length > 150 ? `${t.slice(0, 149)}…` : t) : "");
    return clip(["Newest first", ...results.map(h => `<t:${Math.floor(h.at / 1000)}:f> **${say(h.what)}** by ${say(h.by_name)}${h.label ? `, ${say(h.label)}` : ""}${h.before || h.after ? `\n${[short(h.before), short(h.after)].filter(Boolean).join(" → ")}` : ""}`)]);
  } },

  "conditions generate": { who: "all", run: async c => { await oneOff(c, c.opts.text("region") ?? "", !!c.opts.yes("no_small"), c.opts.text("venue")); return ON_ITS_WAY; } },
  "conditions reroll": { who: "organizer", run: c => newConditions(c, c.opts.id("match"), null) },
  "conditions reroll-all": { who: "organizer", run: async c => { const s = await tournament(c); return ask(`Redraw the venue and conditions of every match not played yet in ${say(s.name)}?`, "Redraw them all", `rerollall:${s.id}`); } },
  "conditions lock": { who: "organizer", run: async c => { const s = await tournament(c), on = c.opts.yes("on") ?? true; await updateSettings(c.db, s.id, { conditionsLocked: on }, c.actor); return on ? "Locked. No venue or conditions can change until you unlock them." : "Unlocked."; } },
  "conditions set": { who: "organizer", run: async c => {
    const patch: Partial<Conditions> = {};
    for (const k of ["venue", "pitch", "age", "cracks", "hardness"] as const) { const v = c.opts.text(k); if (v) patch[k] = v; }
    if (!Object.keys(patch).length) throw new RuleError("Choose at least one thing to change.");
    return newConditions(c, c.opts.id("match"), patch);
  } },
  "conditions add": { who: "organizer", run: async c => { await addOption(c.db, c.opts.need("kind"), c.opts.need("value"), { region: c.opts.text("region"), small: c.opts.yes("small") }, c.actor); return "Saved. New draws can use it."; } },
  "conditions remove": { who: "organizer", run: async c => { await removeOption(c.db, c.opts.need("kind"), c.opts.need("value"), c.actor); return "Removed. Existing fixtures keep it."; } },

  "cabinet team": { who: "all", run: async c => { await show(c, cabinetView(await cabinet(c.db, c.guild.id, c.opts.id("team")))); return ON_ITS_WAY; } },
  "cabinet player": { who: "all", run: async c => {
    const who = c.opts.user("player") ?? c.actor, team = await teamOf(c.db, c.guild.id, who.id, c.opts.names("player"));
    if (!team) throw new RuleError(`I don't know which team ${who.id === c.actor.id ? "you have" : `${who.name} has`}. Try \`/cabinet team\`. An organizer can link a player to a team in the control panel, under Teams.`);
    await show(c, cabinetView(await cabinet(c.db, c.guild.id, team))); return ON_ITS_WAY;
  } },
  "cabinet all": { who: "all", run: async c => {
    const all = await ranking(c.db, c.guild.id);
    if (!all.length) return "No team has played in a tournament yet.";
    return clip(["**Teams by trophies**", ...all.map((t, i) => `${i + 1}. ${say(t.name)}: ${t.trophies.length} title${t.trophies.length === 1 ? "" : "s"}, ${t.runnerUps.length} runner-up, ${t.won} won, ${t.lost} lost`)]);
  } },
  stats: { who: "all", run: async c => {
    const f = c.opts.text("format") as Format | undefined, t = c.opts.text("tournament") ? await tournament(c, true) : null;
    if (f && t) throw new RuleError("Choose a tournament or a match format, one or the other.");
    const s = await statistics(c.db, c.guild.id, t ? { tournament: t.id } : { ...(f ? { format: f } : {}), ...(c.opts.text("games") === "overall" ? { overall: true, stumps: c.env.STUMPS_GUILD === c.guild.id } : {}) });
    if (!s.highest.length) return "There are no scores there yet.";
    const type = c.opts.need("type");
    if (!Object.hasOwn(STATS, type)) throw new RuleError("Pick the type from the list.");
    const v = onlyStat(statsView(s, t?.name ?? null), type as keyof typeof STATS);
    if (!v) return "There's nothing for that one yet. Chasing and defending needs a finished match that isn't a Test, and lowest scores need an innings that ran its course.";
    await show(c, v); return ON_ITS_WAY;
  } },
  ranking: { who: "all", run: async c => { const f = c.opts.text("format") as Format | undefined, all = await runningRanking(c.db, c.guild.id, f); if (!all.length) return `The ranking starts when the first ${f ? `${FORMAT_NAMES[f]} ` : ""}tournament finishes.`; await show(c, rankingView(all, f)); return ON_ITS_WAY; } },
};

/** Keeps a reply inside Discord's 2000 characters, dropping whole entries. */
function clip(lines: string[]): string {
  let out = "";
  for (const l of lines) { if (out.length + l.length > 1900) return `${out}\n…`; out += (out ? "\n" : "") + l; }
  return out;
}
async function oneOff(c: Call, region: string, noSmall: boolean, venue?: string): Promise<void> {
  await show(c, conditionsView(await oneOffConditions(c, region, noSmall, venue), "One-off game"), [row(button("Draw again", `roll:${noSmall ? 1 : 0}:${region}`.slice(0, 100)))]);
}

// Things that are confirmed with a button first

const DO: Record<string, (c: Call, id: number, extra: number) => Promise<string>> = {
  generate: (c, id) => makeFixtures(c, id),
  cancel: async (c, id) => { await cancelTournament(c.db, id, c.actor); return "Cancelled."; },
  withdraw: (c, id, team) => after(c, id, withdrawTeam(c.db, id, team, c.actor, c.rng), "Withdrawn."),
  reset: async (c, id) => { await resetDraw(c.db, id, c.actor); return "Every seed is empty again."; },
  rerollall: redrawAll,
  merge: async (c, from, into) => { await mergeTeams(c.db, from, into, c.actor); return "Merged."; },
};

const mustRun = (c: Call) => { if (!c.actor.organizer) throw new RuleError("Only a tournament organizer can do that."); };

/** Answers anything Discord sends. Slow work carries on after the reply, through ctx. */
export async function handle(i: Interaction, env: Env, ctx: Pick<ExecutionContext, "waitUntil">, deps: Deps = { rng: cryptoRng }): Promise<Response> {
  if (i.type === 1) return Response.json({ type: 1 });
  const quiet = (content: string) => Response.json({ type: 4, data: wire({ content }, { flags: PRIVATE }) });
  if (!i.guild_id || !i.member || !i.data) return i.type === 4 ? Response.json({ type: 8, data: { choices: [] } }) : quiet("Use me inside a server.");
  const db = env.DB, guild = await guildOf(db, i.guild_id), opts = new Opts(i);
  const c: Call = { env, db, guild, actor: actorOf(i.member, guild), here: i.channel_id ?? "", rng: deps.rng, now: Date.now(), opts };
  const hook = `/webhooks/${i.application_id}/${i.token}`, id = i.data.custom_id ?? "";
  const edit = (m: Message) => call("PATCH", `${hook}/messages/@original`, wire(m)), whisper = (content: string) => call("POST", hook, wire({ content }, { flags: PRIVATE }));
  const explain = (e: unknown) => { if (e instanceof RuleError) return e.message; console.error(e); return "Something went wrong on my side. Nothing was lost; try again in a minute."; };

  /** Posts waiting cards, and says so if Discord refuses one. */
  const flush = async () => {
    const refused: Refused[] = await runCardJobs(env, deps.clock, undefined, 2);
    for (const r of refused) if (r.guild !== guild.id || !c.actor.organizer) await noteProblem(db, r.guild, r.channel);
    const mine = refused.find(r => r.guild === guild.id);
    if (mine) await whisper(cannotPost(`<#${mine.channel}>`));
    else if (c.actor.organizer) { const g = await guildOf(db, guild.id); if (g.post_problem) { await noteProblem(db, guild.id, null); await whisper(cannotPost(`<#${g.post_problem}>`)); } }
  };
  /** Shows "thinking", then the answer. */
  const later = (work: () => Promise<Reply | string>, type: 5 | 6 = 5): Response => {
    ctx.waitUntil((async () => {
      try { const r = await work(); await edit({ components: [], ...(typeof r === "string" ? { content: r } : r) }); }
      catch (e) { if (type === 5) await edit({ content: explain(e) }); else await edit({ content: explain(e), components: [] }); }
      await flush();
    })().catch(e => console.error(e)));
    return Response.json(type === 5 ? { type, data: { flags: PRIVATE } } : { type });
  };

  if (i.type === 4) return Response.json({ type: 8, data: { choices: await choices(c).catch(() => []) } });

  if (i.type === 2) {
    const h = HANDLERS[opts.name];
    if (!h) return quiet("I don't know that command. It may have just changed, so try again in a minute.");
    if (h.who === "manager" && !isManager(i.member)) return quiet("Only someone with the Manage Server permission can do that.");
    if (h.who === "organizer" && !c.actor.organizer) return quiet("Only a tournament organizer can do that.");
    if (!guild.channel && !["setup", "help", "conditions generate"].includes(opts.name)) return quiet("I'm not set up here yet. Someone with the Manage Server permission needs to run `/setup`.");
    if ("form" in h) try { return Response.json(await h.form(c)); } catch (e) { return quiet(explain(e)); }
    return later(() => h.run(c));
  }

  const [what, a = "", b = "", d = ""] = id.split(":"), n = Number(a);
  if (i.type === 5) {
    if (what === "res") return later(() => scoreSent(c, i, n, b, d === "o"));
    if (what === "points" || what === "season") return later(async () => { mustRun(c); const { text } = formFields(i); await updateSettings(db, n, what === "points" ? readPoints(text) : readSeason(text("season")), c.actor); return panel(await load(db, guild.id, n)); });
    return quiet("That form is out of date. Open it again.");
  }

  if (what === "x") return Response.json({ type: 7, data: wire({ content: "Nothing was changed.", components: [], embeds: [] }) });
  if (what === "do" && DO[a]) return later(async () => { mustRun(c); return DO[a]!(c, Number(b), Number(d)); }, 6);
  if (what === "remake") return later(async () => { mustRun(c); const s = await load(db, guild.id, n); return makeFixtures(c, n, readChoice(s, b, [d])); }, 6);
  if (what === "set" && b === "keep") return later(async () => { mustRun(c); return panel(await load(db, guild.id, n)); }, 6);
  if (what === "set") try {
    mustRun(c);
    const s = await load(db, guild.id, n), values = i.data.values ?? [];
    if (!b) return Response.json(FORMS[values[0]!] ? FORMS[values[0]!]!(s) : { type: 7, data: wire(panel(s, values[0])) });
    const patch = readChoice(s, b, values);
    if (needsRemake(s, patch)) return Response.json({ type: 7, data: wire({ ...panel(s, b), content: "This remakes the fixtures with new venues and empties the draw. Go ahead?", components: [row(button("Remake the fixtures", `remake:${n}:${b}:${values[0]}`, 4), button("Keep them", `set:${n}:keep`))] }) });
    await updateSettings(db, n, patch, c.actor);
    return Response.json({ type: 7, data: wire(panel(await load(db, guild.id, n), b, ["regions", "noSmall"].includes(b) && s.matches.some(m => !m.result && m.away !== null))) });
  } catch (e) { return quiet(explain(e)); }
  if (what === "roll") { ctx.waitUntil((async () => { try { await oneOff(c, id.split(":").slice(2).join(":"), a === "1"); } catch (e) { await whisper(explain(e)); } await flush(); })()); return Response.json({ type: 6 }); }
  if (what === "ok" || what === "no" || what === "rej") {
    ctx.waitUntil((async () => {
      const line = (i.message?.content ?? "").replace(/, is this right\?.*$/s, "");
      try {
        const tid = await db.prepare("SELECT x.tournament_id AS id FROM submissions x JOIN tournaments t ON t.id = x.tournament_id WHERE x.id = ? AND t.guild = ?").bind(n, guild.id).first<number>("id");
        if (!tid) throw new RuleError("That score has already been dealt with.");
        let events: Event[] = [], done: string;
        if (what === "rej") { await rejectSubmission(db, n, c.actor); done = "Thrown out"; }
        else if (what === "ok") { ({ events } = await confirm(db, n, c.actor, c.rng)); done = "Confirmed"; }
        else { ({ events } = await dispute(db, n, c.actor)); done = "Disputed"; }
        await edit({ content: `${line ? `${line}\n` : ""}${done} by ${say(c.actor.name)}.`.slice(0, 2000), components: [] });
        await announce(env, guild, tid, events);
      } catch (e) {
        const text = explain(e);
        await whisper(text);
        if (/already been dealt with/.test(text)) await edit({ content: line, components: [] });
      }
      await flush();
    })().catch(e => console.error(e)));
    return Response.json({ type: 6 });
  }
  return quiet("That button is out of date.");
}
