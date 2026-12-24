import { knockoutWinner } from "../core/score.ts";
import { rankAcrossGroups, table } from "../core/standings.ts";
import { counts, finished, levelAt, loserOf, needsWinner, standing, tables, winnerOf } from "./progress.ts";
import type { Format } from "../core/model.ts";
import type { State } from "./store.ts";

/** of counts the tournaments held since the team's first one. out means it has missed the last few in a row. */
export type Ranked = { id: number; name: string; image: number | null; rating: number; tournaments: number; of: number; latest: number; out: boolean };

const DECAY = 0.9, PLACE = 60, WINS = 30, RATE = 10;
/** Missing this many tournaments in a row lists a team apart from the numbered ones until it plays again. */
export const SITTING_OUT = 3;

/** Ratings latest first. The latest counts in full and each earlier one 0.9 times the next, over the total weight. */
export function weighted(ratings: number[]): number {
  let sum = 0, weights = 0, w = 1;
  for (const r of ratings) { sum += r * w; weights += w; w *= DECAY; }
  return weights ? sum / weights : 0;
}

/** Gives each item its place, counting from 1. Items that share places get the average of them. */
function spread(tiers: number[][]): Map<number, number> {
  const out = new Map<number, number>();
  let taken = 0;
  for (const t of tiers) { for (const x of t) out.set(x, taken + (t.length + 1) / 2); taken += t.length; }
  return out;
}

/** Where every seed finished. Teams knocked out in the same round share their places, and withdrawn teams come last. */
export function finalPlaces(s: State): Map<number, number> {
  const tiers: number[][] = [], placed = new Set<number>();
  const add = (seeds: number[]) => { const t = [...new Set(seeds)].filter(x => !placed.has(x)); for (const x of t) placed.add(x); if (t.length) tiers.push(t); };
  const quit = s.seeds.filter(x => x.withdrawn === "void" || x.withdrawn === "walkovers" || x.withdrawn === "second").map(x => x.seed);
  for (const x of quit) placed.add(x);

  const { champion, runnerUp } = standing(s);
  if (champion !== null) add([champion]);
  if (runnerUp !== null) add([runnerUp]);
  const third = s.matches.find(m => m.stage === "third");
  if (third?.result) { if (winnerOf(third) === null) add([third.home, third.away!]); else { add([winnerOf(third)!]); add([loserOf(third)]); } }
  const knockouts = s.matches.filter(m => m.stage === "knockout" && m.away !== null);
  for (let round = Math.max(0, ...knockouts.map(m => m.round)); round > 0; round--) add(knockouts.filter(m => m.round === round).map(loserOf));

  const all = tables(s), groups = all.map(t => t.rows);
  // Teams that reached the second stage finish above those that didn't.
  if (s.structure !== "GROUPS_KO") for (const rows of groups.reverse()) rows.forEach((r, i) => add(levelAt(rows, i) ?? [r.team]));
  else for (let i = 0; i < Math.max(0, ...groups.map(g => g.length)); i++) for (const r of rankAcrossGroups(groups.flatMap(g => g[i] ?? []), s.format)) add([r.team]);
  if (quit.length) tiers.push(quit);
  return spread(tiers);
}

/** Each seed's rating out of 100, leaving out teams whose results are void: up to 60 for its final place, 30 for the share of matches won, 10 for run rate against the others. */
export function rateTournament(s: State): Map<number, number> {
  const places = finalPlaces(s), n = places.size, seeds = [...places.keys()], share = (place: number) => (n > 1 ? (n - place) / (n - 1) : 1);
  const played = s.matches.filter(m => m.result && counts(s, m)).map(m => {
    const through = needsWinner(m) ? knockoutWinner(m.result!) : null;
    return { home: m.home, away: m.away!, result: through ? { ...m.result!, outcome: through } : m.result! };
  });
  const rows = table(seeds, played, s.format, s.settings.points), rate = (r: (typeof rows)[number]) => r.rate[0] / r.rate[1];
  const byRate = [...rows].sort((a, b) => rate(b) - rate(a)), tiers: number[][] = [];
  byRate.forEach((r, i) => { if (i && rate(byRate[i - 1]!) === rate(r)) tiers.at(-1)!.push(r.team); else tiers.push([r.team]); });
  const rates = spread(tiers);
  return new Map(rows.filter(r => s.seeds.find(x => x.seed === r.team)!.withdrawn !== "void").map(r => {
    const games = r.played - r.noResult, wins = games ? (r.won + (r.tied + r.drawn) / 2) / games : 0;
    return [r.team, Math.round((PLACE * share(places.get(r.team)!) + WINS * wins + RATE * share(rates.get(r.team)!)) * 100) / 100];
  }));
}

/** Saves, updates or removes a tournament's ratings after a change. One with only its champion known has none. */
export function ratingStatements(db: D1Database, s: State, id = s.id): D1PreparedStatement[] {
  const clear = db.prepare("DELETE FROM ratings WHERE tournament_id = ?").bind(id);
  if (!finished(s) || s.past?.champion) return [clear];
  return [clear, db.prepare("INSERT INTO ratings (tournament_id, seed, rating) SELECT ?1, value->>0, value->>1 FROM json_each(?2)").bind(id, JSON.stringify([...rateTournament(s)]))];
}

/**
 * Every team's rating across the ranked tournaments it finished, in one format or in all of them, best first.
 * Sitting out never changes a rating. Teams that have been away for a while come after the rest.
 */
export async function runningRanking(db: D1Database, guild: string, format?: Format): Promise<Ranked[]> {
  const { results } = await db.prepare(`SELECT t.id AS tid, m.id, m.name, m.image, r.rating FROM ratings r JOIN tournaments t ON t.id = r.tournament_id
    JOIN seeds s ON s.tournament_id = r.tournament_id AND s.seed = r.seed JOIN teams m ON m.id = s.team_id
    WHERE t.guild = ?1 AND t.status = 'finished' AND coalesce(t.settings->>'ranked', 1) AND (?2 IS NULL OR t.format = ?2) ORDER BY t.finished_at DESC, t.id DESC`).bind(guild, format ?? null).all<{ tid: number; id: number; name: string; image: number | null; rating: number }>();
  const teams = new Map<number, { name: string; image: number | null; ratings: number[]; missed: number; of: number }>(), held = new Set<number>();
  for (const r of results) {
    held.add(r.tid);
    const t = teams.get(r.id) ?? { name: r.name, image: r.image, ratings: [], missed: held.size - 1, of: 0 };
    t.ratings.push(r.rating); t.of = held.size; teams.set(r.id, t);
  }
  return [...teams].map(([id, t]) => ({ id, name: t.name, image: t.image, rating: weighted(t.ratings), tournaments: t.ratings.length, of: t.of, latest: t.ratings[0]!, out: t.missed >= SITTING_OUT }))
    .sort((a, b) => Number(a.out) - Number(b.out) || b.rating - a.rating || b.tournaments - a.tournaments || a.name.localeCompare(b.name));
}
