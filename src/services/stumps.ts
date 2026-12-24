import { announce, callOrganizers, gameOn, guildOf } from "../discord/announce.ts";
import { say } from "../discord/interaction.ts";
import { RuleError, type Innings, type Rng, type Score, type Side } from "../core/model.ts";
import { confirm, judge, submit, type Event } from "./results.ts";
import { keyOf } from "./setup.ts";
import { load, type Actor, type Match, type State } from "./store.ts";

const API = "https://api.stumpsapp.com/v2";
/** Games dealt with in one run, so it stays inside the free plan's 50 database queries. The rest wait for the next. */
const MOST = 1, MOST_STARTED = 3, TRIES = 3, HOUR = 3_600_000, DAY = 24 * HOUR;
type Game = { matchId: string; tournamentName: string | null; matchStatus: string; matchDateTime: string; matchResult: string | null; teams: { teamName: string; teamScore: string | null }[] };
type Card = { innings: { battingTeamName: string; teamScore: number; wickets: number; totalBalls: number }[] };

const isText = (x: unknown) => typeof x === "string", isCount = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;
const isGame = (g: any): g is Game => isText(g?.matchId) && isText(g.matchStatus) && isText(g.matchDateTime) && Array.isArray(g.teams) && g.teams.length === 2 && g.teams.every((t: any) => isText(t?.teamName));
const isCard = (c: any): c is Card => Array.isArray(c?.innings) && c.innings.every((i: any) => isText(i?.battingTeamName) && isCount(i.teamScore) && isCount(i.wickets) && isCount(i.totalBalls));

/** Asks Stumps for something, giving up after a while. Throws if it can't answer. The next run asks again. */
async function ask(env: Env, path: string): Promise<unknown> {
  const r = await fetch(API + path, { headers: { apiKey: env.STUMPS_KEY! }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw Object.assign(new Error(`Stumps answered ${r.status}`), { status: r.status });
  return (await r.json<{ data?: unknown } | null>())?.data;
}
async function latest(env: Env): Promise<Game[]> {
  const list = await ask(env, `/clubs/${encodeURIComponent(env.STUMPS_CLUB)}/matches`);
  if (!Array.isArray(list)) throw new Error("Stumps sent something that isn't a list of matches");
  return list.filter(isGame);
}
/** A finished game's scorecard, a reason for the organizers when there won't be one, or null to try again next time. */
async function cardOf(env: Env, game: Game, now: number): Promise<Card | string | null> {
  try {
    const card = await ask(env, `/matches/${encodeURIComponent(game.matchId)}/scorecard`);
    if (isCard(card)) return card;
    console.error(`Stumps sent a scorecard for ${game.matchId} that can't be read`);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return "Stumps has no scorecard for it.";
    console.error(e);
  }
  return now - Date.parse(game.matchDateTime) > DAY ? "I couldn't read its scorecard for a day." : null;
}
/** Tells the organizers, once, when Stumps hasn't answered for an hour. */
async function noteOutage(env: Env, guild: string, now: number): Promise<void> {
  const since = await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('stumps-down', ?) ON CONFLICT (key) DO UPDATE SET value = value RETURNING value").bind(String(now)).first<string>("value");
  if (since === "told" || now - Number(since) < HOUR) return;
  if (await callOrganizers(env, await guildOf(env.DB, guild), { content: "I haven't been able to get scores from Stumps for an hour. Nothing is lost, and I'll catch up when it's back. Until then, enter scores with `/result submit`." }, `down-${since}`))
    await env.DB.prepare("UPDATE meta SET value = 'told' WHERE key = 'stumps-down'").run();
}
const letters = (t: string) => t.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const firstWord = (t: string) => letters(t.trim().split(/\s+/)[0] ?? "");

/** The seed a team in Stumps has here: by its name or a former one, or by a first word no other team here has, like Karachi. */
function seedOf(s: State, aliases: Map<string, number>, name: string): number | null {
  const at = (team: number | undefined) => s.seeds.find(x => x.team === team)?.seed ?? null, exact = s.entries.find(e => letters(e.name) === letters(name));
  if (exact) return at(exact.team);
  const old = aliases.get(keyOf(name));
  if (old && s.entries.some(e => e.team === old)) return at(old);
  const like = s.entries.filter(e => firstWord(e.name) === firstWord(name));
  return like.length === 1 ? at(like[0]!.team) : null;
}
const sameScore = (a: Score, b: Score) => a.battedFirst === b.battedFirst && (["home", "away"] as const).every(x => a[x].length === b[x].length && a[x].every((i, n) => { const j = b[x][n]!; return i.runs === j.runs && i.wickets === j.wickets && i.balls === j.balls; }));

/** What to do with a finished game. Throws a RuleError, worded for the organizers, when it isn't clear. */
function decide(s: State, seeds: (number | null)[], game: Game, card: Card, known: Set<number>): { m: Match; score: Score; same?: true; submission?: number } {
  const [one, two] = seeds;
  if (one == null || two == null || one === two) throw new RuleError("I can't tell which teams these are.");
  if (s.format === "TEST") throw new RuleError("I don't add Tests by myself.");
  const [a, b] = card.innings, names = game.teams.map(t => letters(t.teamName));
  if (card.innings.length !== 2 || !a || !b) throw new RuleError(`It has ${card.innings.length} innings instead of 2.`);
  const bats = [a, b].map(i => names.indexOf(letters(i.battingTeamName)));
  if (bats[0] === bats[1] || bats.includes(-1)) throw new RuleError("I can't tell who batted first.");
  const first = seeds[bats[0]!]!, read = (i: Card["innings"][number]): Innings[] => [{ runs: i.teamScore, wickets: i.wickets, balls: i.totalBalls }];
  const scoreIn = (m: Match): Score => (m.home === first ? { battedFirst: "home", home: read(a), away: read(b) } : { battedFirst: "away", home: read(b), away: read(a) });
  const pair = between(s, one, two);
  const entered = pair.filter(m => m.result && !known.has(m.id)), same = entered.find(m => m.result!.score && sameScore(m.result!.score, scoreIn(m)));
  if (same) return { m: same, score: scoreIn(same), same: true };
  // One typed in by hand could be this very game, so it is never added beside it.
  if (entered.length) throw new RuleError("A match between them already has a different score here, so I left it.");
  const m = pair.find(x => !x.result);
  if (!m) throw new RuleError("There is no match between them left to play here.");
  const score = scoreIn(m), result = judge(s, m, { kind: "played", score }), said = letters(game.matchResult ?? "");
  const winner = game.teams.findIndex((_, i) => said.startsWith(`${names[i]}won`)), ours = result.outcome === "tie" ? null : m[result.outcome as Side];
  if ((winner < 0 ? null : seeds[winner]) !== ours || (ours === null && !said.includes("tie"))) throw new RuleError(`The scores don't lead to the result in Stumps, which is "${say(game.matchResult ?? "nothing yet")}".`);
  const waiting = s.submissions.find(x => x.matchId === m.id);
  if (waiting && !(waiting.result.score && sameScore(waiting.result.score, score))) throw new RuleError("A different score for it is waiting to be confirmed.");
  return { m, score, ...(waiting ? { submission: waiting.id } : {}) };
}

const between = (s: State, one: number | null, two: number | null) => s.matches.filter(m => one !== null && two !== null && ((m.home === one && m.away === two) || (m.home === two && m.away === one)));

/** Records the scores of finished games from Stumps in the running tournament of the same name, and posts the fixtures of games that have started. */
export async function collectScores(env: Env, rng: Rng, now: number): Promise<void> {
  const db = env.DB, guild = env.STUMPS_GUILD;
  if (!env.STUMPS_KEY || !env.STUMPS_CLUB || !guild) return;
  const { results: running } = await db.prepare("SELECT id, name FROM tournaments t WHERE guild = ? AND status = 'active' AND EXISTS (SELECT 1 FROM matches m WHERE m.tournament_id = t.id AND m.away IS NOT NULL AND m.result IS NULL)").bind(guild).all<{ id: number; name: string }>();
  if (!running.length) return;
  const of = (g: Game) => running.filter(t => letters(t.name) === letters(g.tournamentName ?? ""));
  let list: Game[];
  try { list = await latest(env); } catch (e) { await noteOutage(env, guild, now); throw e; }
  await db.prepare("DELETE FROM meta WHERE key = 'stumps-down'").run();
  const games = list.filter(g => of(g).length === 1);
  if (!games.length) return;
  // Each game dealt with is kept, with the match it became. 0 means none.
  const kept = new Map((await db.prepare("SELECT key, value FROM meta WHERE key LIKE 'stumps %' OR key LIKE 'started %'").all<{ key: string; value: string }>()).results.map(r => [r.key, Number(r.value)]));
  const finished = games.filter(g => g.matchStatus === "completed" && !kept.has(`stumps ${g.matchId}`)).sort((a, b) => a.matchDateTime.localeCompare(b.matchDateTime)).slice(0, TRIES);
  // A game nobody finished stays in progress for good, so old ones aren't news.
  const started = games.filter(g => g.matchStatus === "in_progress" && !kept.has(`started ${g.matchId}`) && now - Date.parse(g.matchDateTime) < DAY).slice(0, MOST_STARTED);
  if (!finished.length && !started.length) return;
  const g = await guildOf(db, guild), actor: Actor = { id: "stumps", name: "Stumps", organizer: true, guild };
  const valuesOf = (kind: string) => new Set([...kept].filter(([k]) => k.startsWith(`${kind} `)).map(([, v]) => v)), known = valuesOf("stumps"), begun = valuesOf("started");
  const aliases = new Map((await db.prepare("SELECT key, team_id FROM team_aliases WHERE guild = ?").bind(guild).all<{ key: string; team_id: number }>()).results.map(r => [r.key, r.team_id]));
  const keep = (kind: "stumps" | "started", game: Game, match: number) => db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?) RETURNING 1").bind(`${kind} ${game.matchId}`, String(match)).first();
  const seeds = (s: State, game: Game) => game.teams.map(t => seedOf(s, aliases, t.teamName));
  try {
    let done = 0;
    for (const game of finished) {
      if (done === MOST) break;
      const tid = of(game)[0]!.id, card = await cardOf(env, game, now);
      if (!card) continue;
      done++;
      const s = await load(db, guild, tid);
      try {
        if (typeof card === "string") throw new RuleError(card);
        const x = decide(s, seeds(s, game), game, card, known);
        let events: Event[] = [];
        if (x.submission) ({ events } = await confirm(db, x.submission, actor, rng));
        else if (!x.same) ({ events } = await submit(db, x.m.id, { kind: "played", score: x.score }, actor, rng));
        await keep("stumps", game, x.m.id);
        await announce(env, g, tid, events);
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        if (await callOrganizers(env, g, { content: `Stumps has a finished game in ${say(s.name)} that I didn't add: **${game.teams.map(t => `${say(t.teamName)}${t.teamScore ? ` ${say(t.teamScore)}` : ""}`).join(" v ")}**. ${e.message} If it needs a score, enter it with \`/result submit\`.` }, `st-${game.matchId}`.slice(0, 25))) await keep("stumps", game, 0);
      }
    }
  } finally {
    // Loaded after the scores, which can decide who plays next.
    const states = new Map<number, State>();
    for (const game of started) {
      const tid = of(game)[0]!.id, s = states.get(tid) ?? await load(db, guild, tid), [one, two] = seeds(s, game), m = between(s, one!, two!).find(x => !x.result);
      states.set(tid, s);
      // One that fits no fixture yet is looked at again next time. Starting a game over doesn't post it twice.
      if (m && await keep("started", game, m.id) && !begun.has(m.id)) { begun.add(m.id); await gameOn(env, g, s, m); }
    }
  }
}
