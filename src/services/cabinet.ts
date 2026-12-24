import type { TrophyKind } from "../../public/trophy.js";
import { RuleError, type Format } from "../core/model.ts";
import { finished, standing } from "./progress.ts";
import { entryOf, history, type Actor, type State } from "./store.ts";

/** kind is the trophy's design, and season the number on its plate. when is what to show in place of at, if the date isn't known. */
export type Trophy = { tournament: string; image: number | null; format: Format; kind: TrophyKind; season: number | null; player: string | null; at: number; when: string | null };
export type Cabinet = {
  id: number; name: string; image: number | null; trophies: Trophy[]; runnerUps: Trophy[];
  tournaments: number; won: number; lost: number; tied: number; drawn: number;
};

/** Awards, moves or takes back the trophy, given a tournament before and after a change. */
export function trophyStatements(db: D1Database, old: State, s: State, actor: Actor, now: number): D1PreparedStatement[] {
  const place = (x: State) => {
    const { champion, runnerUp } = finished(x) ? standing(x) : { champion: null, runnerUp: null };
    return { first: champion === null ? null : entryOf(x, champion), second: runnerUp === null ? null : entryOf(x, runnerUp) };
  };
  const a = place(old), b = place(s);
  if (a.first?.team === b.first?.team && a.second?.team === b.second?.team) return [];
  if (!b.first) return [db.prepare("DELETE FROM trophies WHERE tournament_id = ?").bind(s.id), history(db, actor, "trophy taken back", { tournament: s.id, before: a.first?.name })];
  const who = [b.first.team, b.first.playerName, b.second?.team ?? null, b.second?.playerName ?? null];
  return [
    db.prepare(`INSERT INTO trophies (tournament_id, guild, team_id, player_name, runner_up_id, runner_up_player, won_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
      ON CONFLICT (tournament_id) DO UPDATE SET
        player_name = CASE WHEN team_id = ?3 THEN player_name ELSE ?4 END, team_id = ?3,
        runner_up_player = CASE WHEN runner_up_id = ?5 THEN runner_up_player ELSE ?6 END, runner_up_id = ?5`).bind(s.id, s.guild, ...who, now),
    ...(a.first?.team === b.first.team ? [] : [history(db, actor, a.first ? "trophy moved" : "trophy awarded", { tournament: s.id, before: a.first?.name, after: b.first.name })]),
  ];
}

async function cabinets(db: D1Database, guild: string, team: number | null): Promise<Cabinet[]> {
  const [teams, trophies, record] = await db.batch<any>([
    db.prepare(`SELECT t.id, t.name, t.image, count(CASE WHEN x.status != 'cancelled' THEN 1 END) AS n FROM teams t JOIN seeds s ON s.team_id = t.id JOIN tournaments x ON x.id = s.tournament_id
      WHERE t.guild = ?1 AND (?2 IS NULL OR t.id = ?2) AND coalesce(x.settings->>'ranked', 1) GROUP BY t.id`).bind(guild, team),
    db.prepare(`SELECT r.*, t.name, t.image, t.format, coalesce(nullif(t.settings->>'trophy', 'format'), t.format) AS kind, t.settings->>'season' AS season, t.past->>'when' AS "when" FROM trophies r JOIN tournaments t ON t.id = r.tournament_id
      WHERE r.guild = ?1 AND coalesce(t.settings->>'ranked', 1) AND (?2 IS NULL OR ?2 IN (r.team_id, r.runner_up_id)) ORDER BY r.won_at DESC, r.tournament_id DESC`).bind(guild, team),
    db.prepare(`SELECT s.team_id AS id, CASE WHEN m.stage IN ('knockout', 'third') THEN m.result->>'outcome' ELSE coalesce(m.result->>'superOver', m.result->>'outcome') END AS outcome, m.home = s.seed AS home, count(*) AS n
      FROM tournaments t JOIN matches m ON m.tournament_id = t.id JOIN seeds s ON s.tournament_id = t.id AND s.seed IN (m.home, m.away)
      WHERE t.guild = ?1 AND t.status != 'cancelled' AND coalesce(t.settings->>'ranked', 1) AND m.result IS NOT NULL AND (?2 IS NULL OR s.team_id = ?2)
        AND (m.stage IN ('knockout', 'third') OR NOT EXISTS (SELECT 1 FROM seeds v WHERE v.tournament_id = t.id AND v.withdrawn = 'void' AND v.seed IN (m.home, m.away)))
      GROUP BY 1, 2, 3`).bind(guild, team),
  ]);
  return teams!.results.map(t => {
    const mine = record!.results.filter(r => r.id === t.id), sum = (test: (r: any) => boolean) => mine.filter(test).reduce((n, r) => n + r.n, 0);
    const list = (id: string, player: string): Trophy[] => trophies!.results.filter(r => r[id] === t.id).map(r => ({ tournament: r.name, image: r.image, format: r.format, kind: r.kind, season: r.season, player: r[player], at: r.won_at, when: r.when }));
    const side = (r: any) => (r.home ? "home" : "away"), decided = (r: any) => r.outcome === "home" || r.outcome === "away";
    return { id: t.id, name: t.name, image: t.image, trophies: list("team_id", "player_name"), runnerUps: list("runner_up_id", "runner_up_player"), tournaments: t.n,
      won: sum(r => r.outcome === side(r)), lost: sum(r => decided(r) && r.outcome !== side(r)), tied: sum(r => r.outcome === "tie"), drawn: sum(r => r.outcome === "draw") };
  });
}

export async function cabinet(db: D1Database, guild: string, team: number): Promise<Cabinet> {
  const known = await db.prepare("SELECT name FROM teams WHERE id = ? AND guild = ?").bind(team, guild).first<{ name: string }>();
  if (!known) throw new RuleError("I couldn't find that team in this server.");
  const [found] = await cabinets(db, guild, team);
  if (!found) throw new RuleError(`${known.name} hasn't played in a ranked tournament yet.`);
  return found;
}

const letters = (t: string) => t.normalize("NFKC").toLocaleLowerCase("en").replace(/[^\p{L}\p{N}]/gu, "");
/** Whether a name is the owner's, alone or with more after it, like "Bewda Sammy(CC)FC". */
function isCalled(name: string, owner: string): boolean {
  const want = letters(owner);
  if (!want) return false;
  let seen = "";
  for (const [i, ch] of [...name].entries()) { seen += letters(ch); if (seen === want) return !/^[\p{L}\p{N}]/u.test([...name].slice(i + 1).join("")); }
  return false;
}
/** The team someone has. Owners from past tournaments may be known only by name, so those are matched on the longest name that fits. */
export async function teamOf(db: D1Database, guild: string, id: string, names: string[]): Promise<number | null> {
  const { results } = await db.prepare("SELECT id, owner_id, owner_name FROM teams WHERE guild = ? AND owner_name IS NOT NULL ORDER BY id").bind(guild).all<{ id: number; owner_id: string | null; owner_name: string }>();
  const linked = results.find(t => t.owner_id === id);
  if (linked) return linked.id;
  const fits = results.filter(t => !t.owner_id && names.some(n => isCalled(n, t.owner_name))).sort((a, b) => letters(b.owner_name).length - letters(a.owner_name).length);
  return fits[0]?.id ?? null;
}

/** Every team that has played a ranked tournament, by titles and then runner-up finishes. */
export const ranking = async (db: D1Database, guild: string): Promise<Cabinet[]> =>
  (await cabinets(db, guild, null)).sort((a, b) => b.trophies.length - a.trophies.length || b.runnerUps.length - a.runnerUps.length || a.name.localeCompare(b.name));
