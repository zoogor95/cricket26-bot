import { oversOf, type Format } from "../core/model.ts";
import { formatInnings } from "../core/score.ts";
import { stumpsTournaments } from "./stumps-links.ts";

/** What to look at: one tournament, one match format, or everything when both are left out. Only ranked tournaments count, unless overall is set. stumps adds games that are only in Stumps to that. */
export type Scope = { tournament?: number; format?: Format; overall?: boolean; stumps?: boolean };
type Side = { id: number | null; name: string; image: number | null };
export type HighLow = { team: Side; against: string; runs: number; score: string; tournament: string; format: Format };
export type Average = { innings: number; average: number | null };
/** Matches won out of those played. */
export type Won = { won: number; of: number };
export type Stats = { scope: Scope; highest: HighLow[]; lowest: HighLow[]; averages: { team: Side; first: Average; second: Average }[]; chases: { team: Side; chasing: Won; defending: Won }[] };

const TOP = 5;
/** Every innings that counts. nth is 0 for a side's first innings, and started says whether the side batted first. The database does the sums, so they stay quick as results pile up. */
const INNINGS = `WITH sides AS (
    SELECT t.id AS tid, t.name AS tournament, t.format, m.id AS mid, m.result, x.side, iif(x.side = 'home', m.home, m.away) AS mine, iif(x.side = 'home', m.away, m.home) AS theirs
    FROM tournaments t JOIN matches m ON m.tournament_id = t.id JOIN (SELECT 'home' AS side UNION ALL SELECT 'away') x
    WHERE t.guild = ?1 AND t.status != 'cancelled' AND (?2 IS NULL OR t.id = ?2) AND (?3 IS NULL OR t.format = ?3) AND (?2 IS NOT NULL OR ?4 OR coalesce(t.settings->>'ranked', 1)) AND m.result->'score' IS NOT NULL
      AND (m.stage IN ('knockout', 'third') OR NOT EXISTS (SELECT 1 FROM seeds v WHERE v.tournament_id = t.id AND v.withdrawn = 'void' AND v.seed IN (m.home, m.away)))),
  here AS (
    SELECT s.tid, s.tournament, s.format, s.mid, a.id, a.name, a.image, b.name AS against, i.key AS nth, s.result->>'$.score.battedFirst' = s.side AS started, s.result->>'outcome' = s.side AS won, s.result->>'outcome' IN ('home', 'away') AS decided, coalesce(s.result->>'shortened', 0) AS short,
      i.value->>'runs' AS runs, i.value->>'wickets' AS wickets, i.value->>'balls' AS balls, i.value->>'declared' AS declared
    FROM sides s JOIN json_each(s.result, '$.score.' || s.side) i JOIN seeds p ON p.tournament_id = s.tid AND p.seed = s.mine JOIN teams a ON a.id = p.team_id
      JOIN seeds q ON q.tournament_id = s.tid AND q.seed = s.theirs JOIN teams b ON b.id = q.team_id)`;
const HERE = ", innings AS (SELECT * FROM here)";
/** The same for finished games in Stumps, leaving out the tournaments in ?5, which are counted from here. Stumps names the winner in words, and calls most games T20, whatever their length. */
const team = (name: string, what: string) => `(SELECT ${what} FROM teams t WHERE t.guild = ?1 AND t.id = coalesce((SELECT id FROM teams WHERE guild = ?1 AND key = lower(${name})), (SELECT team_id FROM team_aliases WHERE guild = ?1 AND key = lower(${name}))))`;
const WITH_STUMPS = `, games AS (
    SELECT id, card, coalesce(tournament, 'Friendly') AS tournament, upper(coalesce(card->>'matchResult', '')) AS said,
      CASE WHEN card->>'matchFormat' IN ('test', 'l4i') THEN 'TEST' WHEN card->>'matchFormat' = 't10' OR tournament LIKE '%T10%' THEN 'T10'
        WHEN tournament LIKE '%40%' OR EXISTS (SELECT 1 FROM json_each(card, '$.innings') WHERE value->>'totalBalls' > 120) THEN 'FORTY' ELSE 'T20' END AS format
    FROM stumps_games WHERE status = 'completed' AND card IS NOT NULL AND card->>'matchFormat' IS NOT 'hundred_ball' AND (tournament IS NULL OR tournament NOT IN (SELECT value FROM json_each(?5)))),
  played AS (
    SELECT g.*, i.value->>'battingTeamName' AS bat, i.value->>'bowlingTeamName' AS bowl, i.key AS n, i.value->>'teamScore' AS runs, i.value->>'wickets' AS wickets, i.value->>'totalBalls' AS balls
    FROM games g JOIN json_each(g.card, '$.innings') i WHERE (?3 IS NULL OR g.format = ?3) AND i.key < iif(g.format = 'TEST', 4, 2) AND (i.value->>'totalBalls' > 0 OR i.value->>'wickets' > 0)),
  innings AS (
    SELECT * FROM here UNION ALL
    SELECT NULL, tournament, format, id, ${team("bat", "t.id")}, coalesce(${team("bat", "t.name")}, bat), ${team("bat", "t.image")}, coalesce(${team("bowl", "t.name")}, bowl),
      row_number() OVER (PARTITION BY id, bat ORDER BY n) - 1, bat = card->>'$.innings[0].battingTeamName', substr(said, 1, length(bat) + 5) = upper(bat) || ' WON ',
      said NOT LIKE '%SUPER OVER%' AND (substr(said, 1, length(bat) + 5) = upper(bat) || ' WON ' OR substr(said, 1, length(bowl) + 5) = upper(bowl) || ' WON '),
      said = '' OR said LIKE '%DLS%' OR said LIKE '%ABANDON%', runs, wickets, balls, NULL FROM played)`;
const FULL = `CASE format ${(["T10", "T20", "FORTY"] as const).map(f => `WHEN '${f}' THEN ${oversOf(f)! * 6}`).join(" ")} END`;

/** The highest and lowest innings, what each team makes on average batting first and second, and how often it wins each way. */
export async function statistics(db: D1Database, guild: string, scope: Scope): Promise<Stats> {
  const more = !!scope.overall && !!scope.stumps && !scope.tournament, known = more ? (await stumpsTournaments(db, guild)).filter(t => t.tournament !== null).map(t => t.name) : [];
  const ask = (rest: string) => db.prepare(`${INNINGS}${more ? WITH_STUMPS : HERE} ${rest}`).bind(guild, scope.tournament ?? null, scope.format ?? null, scope.overall ? 1 : 0, ...(more ? [JSON.stringify(known)] : []));
  const [high, low, mean, chase] = await db.batch<any>([
    ask(`SELECT * FROM innings ORDER BY runs DESC, wickets, mid LIMIT ${TOP}`),
    // An innings that was cut off, or ended because the target was reached, isn't a low score.
    ask(`SELECT * FROM innings WHERE NOT short AND (wickets = 10 OR balls >= ${FULL}) ORDER BY runs, wickets DESC, mid LIMIT ${TOP}`),
    ask(`SELECT id, name, image, sum(started) AS n1, avg(iif(started, runs, NULL)) AS a1, sum(NOT started) AS n2, avg(iif(started, NULL, runs)) AS a2
      FROM innings WHERE nth = 0 AND NOT short GROUP BY coalesce(id, name) ORDER BY a1 IS NULL, a1 DESC, a2 DESC, name`),
    // A Test has no single target, and a tie is neither a chase made nor a total defended.
    ask(`SELECT id, name, image, sum(NOT started) AS n1, sum(NOT started AND won) AS w1, sum(started) AS n2, sum(started AND won) AS w2
      FROM innings WHERE nth = 0 AND NOT short AND decided AND format != 'TEST' GROUP BY coalesce(id, name) ORDER BY n1 = 0, w1 * 1.0 / n1 DESC, n1 DESC, w2 * 1.0 / n2 DESC, name`),
  ]);
  const side = (r: any): Side => ({ id: r.id, name: r.name, image: r.image }), average = (innings: number, a: number | null): Average => ({ innings, average: a === null ? null : Math.round(a * 10) / 10 });
  const line = (r: any): HighLow => ({ team: side(r), against: r.against, runs: r.runs, score: formatInnings({ runs: r.runs, wickets: r.wickets, balls: r.balls, ...(r.declared ? { declared: true } : {}) }), tournament: r.tournament, format: r.format });
  return { scope, highest: high!.results.map(line), lowest: low!.results.map(line), averages: mean!.results.map(r => ({ team: side(r), first: average(r.n1, r.a1), second: average(r.n2, r.a2) })),
    chases: chase!.results.map(r => ({ team: side(r), chasing: { won: r.w1, of: r.n1 }, defending: { won: r.w2, of: r.n2 } })) };
}
