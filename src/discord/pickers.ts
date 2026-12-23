import { grounds } from "../core/conditions.ts";
import { counts, matchLabel, sideName } from "../services/progress.ts";
import { KINDS, optionsOf } from "../services/options.ts";
import { load, type State } from "../services/store.ts";
import type { Call } from "./interaction.ts";

type Choice = { name: string; value: string };
const STATUS = { setup: "being set up", active: "running", finished: "finished", cancelled: "cancelled" } as const;

/** The server's tournaments people can still act on: running first, then newest. */
export const running = async (db: D1Database, guild: string): Promise<number[]> =>
  (await db.prepare("SELECT id FROM tournaments WHERE guild = ? AND archived = 0 AND status IN ('active', 'setup') ORDER BY status, id DESC LIMIT 4").bind(guild).all<{ id: number }>()).results.map(r => r.id);

const REPLAYABLE = new Set(["result edit", "result void", "result decide", "result history", "result submit", "result shortened", "result walkover", "result noresult"]);

async function matches(c: Call): Promise<Choice[]> {
  const ids = await running(c.db, c.guild.id);
  // A finished tournament's results can still be corrected.
  if (REPLAYABLE.has(c.opts.name)) { const last = await c.db.prepare("SELECT id FROM tournaments WHERE guild = ? AND archived = 0 AND status = 'finished' ORDER BY finished_at DESC LIMIT 1").bind(c.guild.id).first<number>("id"); if (last) ids.push(last); }
  const all = await Promise.all(ids.map(id => load(c.db, c.guild.id, id))), several = all.length > 1, name = c.opts.name;
  const own = (s: State, seed: number | null) => { const team = s.seeds.find(x => x.seed === seed)?.team; return team != null && s.entries.some(e => e.team === team && e.playerId === c.actor.id); };
  const open = (s: State, m: State["matches"][number]) => {
    if (name === "result void" || name === "result decide") return !!m.result;
    return name.startsWith("conditions") ? !m.result : true;
  };
  const list = all.flatMap(s => s.matches.filter(m => m.away !== null && counts(s, m) && open(s, m)).map(m => ({ s, m, mine: own(s, m.home) || own(s, m.away) })));
  const mineOnly = !c.actor.organizer && name !== "result history";
  return list.filter(x => !mineOnly || x.mine)
    // Unplayed first when entering a score, and your own first.
    .sort((a, b) => Number(!!a.m.result) - Number(!!b.m.result) || Number(b.mine) - Number(a.mine))
    .map(({ s, m }) => ({ name: `${several ? `${s.name}: ` : ""}${matchLabel(s, m)}: ${sideName(s, m, "home")} v ${sideName(s, m, "away")}`, value: String(m.id) }));
}

async function sides(c: Call): Promise<Choice[]> {
  const id = Number(c.opts.text("match"));
  if (!Number.isSafeInteger(id)) return [];
  const tid = await c.db.prepare("SELECT m.tournament_id AS id FROM matches m JOIN tournaments t ON t.id = m.tournament_id WHERE m.id = ? AND t.guild = ?").bind(id, c.guild.id).first<number>("id");
  if (!tid) return [];
  const s = await load(c.db, c.guild.id, tid), m = s.matches.find(x => x.id === id)!;
  return (["home", "away"] as const).map(x => ({ name: sideName(s, m, x), value: x }));
}

async function teams(c: Call): Promise<Choice[]> {
  const inTournament = ["team assign", "team remove", "team withdraw", "draw fill"].includes(c.opts.name);
  if (!inTournament) return (await c.db.prepare("SELECT name, id FROM teams WHERE guild = ? ORDER BY name LIMIT 500").bind(c.guild.id).all<{ name: string; id: number }>()).results.map(t => ({ name: t.name, value: String(t.id) }));
  const chosen = Number(c.opts.text("tournament")), ids = chosen ? [chosen] : (await running(c.db, c.guild.id)).slice(0, 1);
  if (!ids.length) return [];
  const s = await load(c.db, c.guild.id, ids[0]!), drawn = new Set(s.seeds.map(x => x.team));
  const list = c.opts.name === "team withdraw" ? s.entries.filter(e => drawn.has(e.team)) : c.opts.name === "team assign" ? s.entries : s.entries.filter(e => !drawn.has(e.team));
  return list.map(e => ({ name: e.name + (c.opts.name === "team assign" && e.playerName ? ` (${e.playerName})` : ""), value: String(e.team) }));
}

async function tournaments(c: Call): Promise<Choice[]> {
  const all = (await c.db.prepare("SELECT id, name, status FROM tournaments WHERE guild = ? AND archived = 0 ORDER BY status IN ('active', 'setup') DESC, id DESC LIMIT 200").bind(c.guild.id).all<{ id: number; name: string; status: keyof typeof STATUS }>()).results;
  return all.filter(t => c.opts.name !== "tournament archive" || t.status === "finished" || t.status === "cancelled").map(t => ({ name: `${t.name} (${STATUS[t.status]})`, value: String(t.id) }));
}

/** The choices for the option being typed: at most 25, matching what is typed so far. */
export async function choices(c: Call): Promise<Choice[]> {
  const f = c.opts.focused, typed = (f && c.opts.text(f)) || "", plain = (list: string[]) => list.map(x => ({ name: x, value: x }));
  const isTeam = f === "team" || (c.opts.name === "team merge" && (f === "from" || f === "into"));
  let all: Choice[] = [];
  if (f === "match") all = await matches(c);
  else if (f === "winner" || f === "through") all = await sides(c);
  else if (isTeam) all = await teams(c);
  else if (f === "tournament" || f === "from") all = await tournaments(c);
  else if (f) {
    const o = await optionsOf(c.db, c.guild.id), kind = f === "value" ? c.opts.text("kind") : f;
    if (f === "region") all = plain([...new Set(o.venues.map(v => v.c))].sort());
    else if (kind === "venue") all = plain(grounds(o, { regions: c.opts.text("region") ? [c.opts.text("region")!] : [], noSmall: false }).map(v => v.n));
    else if (kind && kind in KINDS) all = plain(o[KINDS[kind as keyof typeof KINDS]] as string[]);
  }
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter(x => words.every(w => x.name.toLowerCase().includes(w)) || x.value === typed).slice(0, 25).map(x => ({ ...x, name: x.name.length > 100 ? `${x.name.slice(0, 99)}…` : x.name }));
}
