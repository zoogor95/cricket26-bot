import type { Clock } from "../cards/jobs.ts";
import { realClock } from "../cards/jobs.ts";
import { call, wire } from "../discord/api.ts";
import { say } from "../discord/interaction.ts";
import { ask, askText, DAY, isCount, isText, statusOf } from "./stumps-api.ts";

type Ball = { ballNo: number; runs: number; ballType: string | null; wicket: { playerName: string | null; dismissal: string | null } | null };
type Batter = { playerName: string | null; isOnStrike: boolean; runs: number; balls: number };
type Live = {
  matchStatus: string; matchResult: string | null; innings: { inningsNo: number; battingTeamName: string; runs: number; wickets: number; overs: string }[];
  current: { inningsNo: number; superOver: { battingTeamName: string; runs: number; wickets: number } | null; target: number | null; batters: Batter[];
    bowler: { profileId: string | null; playerName: string | null; overs: string; runsConceded: number; wickets: number } | null; currentOver: { overNo: number; balls: Ball[] } | null } | null;
};
type Row = { id: string; summary: string; status: string; played_at: number; channel: string | null; message: string | null; shown: string | null };
const isLive = (l: any): l is Live => isText(l?.matchStatus) && Array.isArray(l.innings) && l.innings.every((i: any) => isCount(i?.inningsNo) && isText(i.battingTeamName) && isCount(i.runs) && isCount(i.wickets) && isText(i.overs))
  && (l.current === null || (isCount(l.current?.inningsNo) && Array.isArray(l.current.batters) && (!l.current.currentOver || (isCount(l.current.currentOver.overNo) && Array.isArray(l.current.currentOver.balls) && l.current.currentOver.balls.every((b: any) => Number.isInteger(b?.runs))))));

/** Kinds of ball that use up one of the over's six. */
const LEGAL = new Set([null, "bye", "leg_bye"]);
const SHORT: Record<string, string> = { wide: "wd", no_ball: "nb", bye: "b", leg_bye: "lb", no_ball_bye: "nb", no_ball_leg_bye: "nb", bonus: " bonus" };
const ballText = (b: Ball) => { const extra = b.ballType ? SHORT[b.ballType] ?? "" : "", runs = b.runs || !b.wicket ? `${b.runs}${extra}` : ""; return `${runs}${b.wicket ? "W" : ""}`; };

/** The score as it stands, in Discord's built-in style so it can keep changing. stale is a game nobody finished. */
export function liveEmbed(l: Live, stale = false): { title: string; description: string; color: number } {
  const c = l.current, on = l.matchStatus === "in_progress" && !stale, now = l.innings.find(i => i.inningsNo === c?.inningsNo), lines: string[] = [];
  for (const i of l.innings) lines.push(`${on && i === now ? "🏏 " : ""}**${say(i.battingTeamName)}** ${i.runs}/${i.wickets} (${say(i.overs)})`);
  if (c?.superOver) lines.push(`Super Over: **${say(c.superOver.battingTeamName)}** ${c.superOver.runs}/${c.superOver.wickets}`);
  if (!lines.length) lines.push("Waiting for the first ball.");
  if (on && c) {
    const need = c.target && now ? c.target - (c.superOver?.runs ?? now.runs) : 0;
    if (need > 0) lines.push(`Target ${c.target}, ${need} more to win`);
    const bat = c.batters.filter(b => b?.playerName).map(b => `${say(b.playerName!)} ${b.runs}${b.isOnStrike ? "\\*" : ""} (${b.balls})`);
    if (bat.length) lines.push("", `Batting: ${bat.join(", ")}`);
    if (c.bowler?.playerName) lines.push(`Bowling: ${say(c.bowler.playerName)} ${c.bowler.wickets}/${c.bowler.runsConceded} (${say(c.bowler.overs)})`);
    if (c.currentOver?.balls.length) lines.push(`Over ${c.currentOver.overNo}: ${c.currentOver.balls.map(ballText).join(" ")}`);
  } else if (l.matchResult) lines.push("", `**${say(l.matchResult)}**`);
  else if (stale) lines.push("", "This game was never finished in Stumps, so I've stopped updating.");
  return { title: on ? "🔴 Live score" : stale ? "Score so far" : "Final score", description: lines.join("\n").slice(0, 4000), color: on ? 0xe5484d : 0x8b8d98 };
}

/** Keeps the over being bowled. Everything after it goes, because the scorer went back. */
async function keepBalls(db: D1Database, id: string, l: Live): Promise<void> {
  const no = l.current?.inningsNo ?? 0, over = l.current?.currentOver, ended = (over?.balls.filter(b => LEGAL.has(b.ballType)).length ?? 0) >= 6;
  // Once an over ends, Stumps may already name the next one's bowler.
  const bowler = ended ? null : l.current?.bowler?.playerName ?? null;
  await db.batch([db.prepare("DELETE FROM stumps_overs WHERE game = ?1 AND (innings > ?2 OR (innings = ?2 AND over > ?3))").bind(id, no, over?.overNo ?? 0),
    ...(over ? [db.prepare("INSERT INTO stumps_overs (game, innings, over, bowler, balls) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO UPDATE SET balls = ?5, bowler = coalesce(?4, bowler)").bind(id, no, over.overNo, bowler, JSON.stringify(over.balls))] : [])]);
}
const ballsIn = (overs: string) => { const [o, b = "0"] = overs.split("."); return Number(o) * 6 + Number(b); };
/** Marks each innings that has every ball. A correction to an over already left, or one missed between looks, shows here. */
async function checkBalls(db: D1Database, row: Row, l: Live): Promise<void> {
  const { results } = await db.prepare("SELECT innings, balls FROM stumps_overs WHERE game = ?").bind(row.id).all<{ innings: number; balls: string }>();
  const all = l.innings.map(i => { const balls = results.filter(o => o.innings === i.inningsNo).flatMap(o => JSON.parse(o.balls) as Ball[]);
    return balls.reduce((n, b) => n + b.runs, 0) === i.runs && balls.filter(b => LEGAL.has(b.ballType)).length === ballsIn(i.overs); });
  await db.prepare("UPDATE stumps_games SET settled = ?2, balls = ?3 WHERE id = ?1").bind(row.id, row.summary, results.length ? JSON.stringify(all) : null).run();
}

/** Looks in one run, shared between the games. A scorer may enter a whole over at once, so few games get looked at often. */
const LOOKS = 12;
/** Follows live games for a minute: keeps each ball and edits the post in Discord. More games get fewer looks each, to stay inside the free plan's 50 database queries. */
export async function followGames(env: Env, clock: Clock = realClock, now = clock.now()): Promise<void> {
  if (!env.STUMPS_KEY) return;
  const db = env.DB, { results: games } = await db.prepare(`SELECT id, summary, status, played_at, channel, message, shown FROM stumps_games g WHERE settled IS NOT summary
    AND ((status = 'in_progress' AND played_at > ?1) OR (status != 'scheduled' AND message IS NOT NULL) OR (status = 'completed' AND EXISTS (SELECT 1 FROM stumps_overs o WHERE o.game = g.id)))
    ORDER BY status = 'in_progress' DESC, played_at DESC LIMIT 8`).bind(now - DAY).all<Row>();
  const looks = Math.floor(LOOKS / Math.max(1, games.length)), left = new Set(games), last = new Map<string, string>(), start = clock.now();
  for (let n = 0; n < looks && left.size; n++) {
    if (n) await clock.sleep(Math.max(0, start + (n * 56_000) / looks - clock.now()));
    for (const g of [...left]) {
      try {
        const l = await ask(env, `/matches/${encodeURIComponent(g.id)}/live`);
        if (!isLive(l)) throw new Error(`Stumps sent a live score for ${g.id} that can't be read`);
        const stale = l.matchStatus === "in_progress" && g.played_at <= now - DAY, over = l.matchStatus === "completed" || stale, text = JSON.stringify(l.current);
        if (last.get(g.id) !== text && !stale) { await keepBalls(db, g.id, l); last.set(g.id, text); }
        const posted = await show(env, g, liveEmbed(l, stale));
        if (!over) continue;
        left.delete(g);
        if (posted) await checkBalls(db, g, l);
      } catch (e) {
        console.error(e);
        if (statusOf(e) === 429) return;
        left.delete(g);
        if (statusOf(e) === 404) await db.prepare("UPDATE stumps_games SET settled = summary WHERE id = ?").bind(g.id).run();
      }
    }
  }
}
/** Edits the post if it says something else now. Returns false if trying again later could work. */
async function show(env: Env, g: Row, embed: object): Promise<boolean> {
  const text = JSON.stringify(embed);
  if (!g.message || g.shown === text) return true;
  const r = await call("PATCH", `/channels/${g.channel}/messages/${g.message}`, wire({ embeds: [embed] }), env.DISCORD_TOKEN);
  if (r?.ok) { g.shown = text; await env.DB.prepare("UPDATE stumps_games SET shown = ? WHERE id = ?").bind(text, g.id).run(); return true; }
  if (!r || r.status === 429 || r.status >= 500) return false;
  g.message = null;
  await env.DB.prepare("UPDATE stumps_games SET message = NULL WHERE id = ?").bind(g.id).run();
  return true;
}

/** Scorecards fetched in one run, so half of Stumps' 100 requests a minute are always left for games being played. */
const CARDS = 50, TOGETHER = 5;
/** Saves the scorecards that are new or have changed, in full, replacing the old ones. A finished game's is fetched once more after a day. */
export async function saveScorecards(env: Env, now: number): Promise<void> {
  if (!env.STUMPS_KEY) return;
  const db = env.DB, { results: due } = await db.prepare(`SELECT id, summary FROM stumps_games WHERE status IS NOT 'scheduled' AND (due = 1 OR (status = 'completed' AND fetched_at < played_at + ?1 AND ?2 >= played_at + ?1))
    ORDER BY tries, played_at DESC LIMIT ?3`).bind(DAY, now, CARDS).all<{ id: string; summary: string | null }>();
  for (let i = 0, going = true; going && i < due.length; i += TOGETHER) {
    const got = await Promise.all(due.slice(i, i + TOGETHER).map(async g => {
      try { return { ...g, body: await askText(env, `/matches/${encodeURIComponent(g.id)}/scorecard`) }; }
      catch (e) { if (statusOf(e) === 404) return { ...g, body: null }; console.error(e); if (statusOf(e) === 429) going = false; return { ...g, body: "" }; }
    }));
    // The database reads the scorecards, because a free plan's run has little time to. One it can't read leaves the old one alone.
    await db.prepare(`WITH v (id, was, body) AS (VALUES ${got.map(() => "(?, ?, ?)").join(", ")}), r AS (SELECT id, was, body, CASE WHEN json_valid(body) THEN json_type(body, '$.data.innings') END IS 'array' AS good FROM v)
      UPDATE stumps_games SET card = iif(good, json_extract(body, '$.data'), card), fetched_at = iif(good OR body IS NULL, ?, fetched_at), due = iif(good OR body IS NULL, summary IS NOT was, 1), tries = iif(good, 0, tries + 1) FROM r WHERE stumps_games.id = r.id`)
      .bind(...got.flatMap(g => [g.id, g.summary, g.body]), now).run();
  }
}
