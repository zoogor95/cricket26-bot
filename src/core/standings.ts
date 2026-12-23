import { leagueWinner } from "./score.ts";
import { oversOf, type Format, type Innings, type Result } from "./model.ts";

export type Points = { win: number; tie: number; draw: number; noResult: number; loss: number };
export type Played = { home: number; away: number; result: Result };
export type Row = {
  team: number; played: number; won: number; lost: number; tied: number; drawn: number; noResult: number; points: number;
  /** Runs per over for, minus against. Limited overs only. */
  nrr: number;
  /** Runs per wicket lost, divided by runs conceded per wicket taken. Tests only. */
  ratio: number;
  /** The format's tie-break as an exact fraction: top, bottom (always above 0). */
  rate: [number, number];
  /** Still tied with a neighbour after every rule, so the organizer has to decide. */
  level: boolean;
};

export const defaultPoints = (f: Format): Points =>
  f === "TEST" ? { win: 12, tie: 6, draw: 4, noResult: 4, loss: 0 } : { win: 2, tie: 1, draw: 0, noResult: 1, loss: 0 };

type Tally = { runs: number; balls: number; wickets: number };
const compareRate = (a: Row, b: Row) => {
  const x = BigInt(a.rate[0]) * BigInt(b.rate[1]), y = BigInt(b.rate[0]) * BigInt(a.rate[1]);
  return x === y ? 0 : x > y ? -1 : 1;
};

/** played may include matches against teams that aren't listed. They count for the listed team only. */
export function table(teams: number[], played: Played[], f: Format, points: Points, manualOrder: number[] = []): Row[] {
  const full = (oversOf(f) ?? 0) * 6;
  const rows = new Map<number, Row>(teams.map(team => [team,
    { team, played: 0, won: 0, lost: 0, tied: 0, drawn: 0, noResult: 0, points: 0, nrr: 0, ratio: 0, rate: [0, 1], level: false }]));
  const made = new Map<number, Tally>(), conceded = new Map<number, Tally>();
  for (const t of teams) { made.set(t, { runs: 0, balls: 0, wickets: 0 }); conceded.set(t, { runs: 0, balls: 0, wickets: 0 }); }
  const add = (t: Tally, innings: Innings[]) => {
    for (const i of innings) { t.runs += i.runs; t.wickets += i.wickets; t.balls += i.wickets === 10 ? full : i.balls ?? 0; }
  };

  for (const { home, away, result: r } of played) {
    if (r.uncounted) continue;
    const winner = leagueWinner(r);
    for (const [team, side] of [[home, "home"], [away, "away"]] as const) {
      const row = rows.get(team);
      if (!row) continue;
      row.played++;
      if (r.outcome === "none") { row.noResult++; row.points += points.noResult; }
      else if (winner) { if (winner === side) { row.won++; row.points += points.win; } else { row.lost++; row.points += points.loss; } }
      else if (r.outcome === "tie") { row.tied++; row.points += points.tie; }
      else { row.drawn++; row.points += points.draw; }
    }
    if (!r.score || r.walkover || r.shortened || r.outcome === "none") continue;
    if (rows.has(home)) { add(made.get(home)!, r.score.home); add(conceded.get(home)!, r.score.away); }
    if (rows.has(away)) { add(made.get(away)!, r.score.away); add(conceded.get(away)!, r.score.home); }
  }

  for (const row of rows.values()) {
    const a = made.get(row.team)!, b = conceded.get(row.team)!;
    if (f === "TEST") {
      row.rate = [a.runs * Math.max(1, b.wickets), Math.max(1, a.wickets) * Math.max(1, b.runs)];
      row.ratio = row.rate[0] / row.rate[1];
    } else {
      const x = Math.max(1, a.balls), y = Math.max(1, b.balls);
      row.rate = [a.runs * y - b.runs * x, x * y];
      row.nrr = (row.rate[0] / row.rate[1]) * 6;
    }
  }

  const main = (a: Row, b: Row) => b.points - a.points
    || (f === "TEST" ? b.won - a.won || compareRate(a, b) : compareRate(a, b) || b.won - a.won);
  const sorted = [...rows.values()].sort(main), out: Row[] = [];
  for (let i = 0; i < sorted.length;) {
    let end = i + 1;
    while (end < sorted.length && main(sorted[i]!, sorted[end]!) === 0) end++;
    out.push(...settle(sorted.slice(i, end), played, manualOrder));
    i = end;
  }
  return out;
}

/** Orders rows that points, rate and wins could not separate. */
function settle(rows: Row[], played: Played[], manual: number[]): Row[] {
  if (rows.length === 1) return rows;
  if (rows.length === 2) {
    const [a, b] = [rows[0]!, rows[1]!];
    let lead = 0;
    for (const { home, away, result } of played) {
      const direction = home === a.team && away === b.team ? 1 : home === b.team && away === a.team ? -1 : 0;
      const winner = leagueWinner(result);
      if (winner) lead += winner === "home" ? direction : -direction;
    }
    if (lead) return lead > 0 ? [a, b] : [b, a];
  }
  if (rows.every(r => manual.includes(r.team))) return rows.sort((a, b) => manual.indexOf(a.team) - manual.indexOf(b.team));
  for (const r of rows) r.level = true;
  return rows;
}

/** Ranks teams that finished in the same place in different groups. Teams still level keep the order given. */
export function rankAcrossGroups(rows: Row[], f: Format): Row[] {
  const perMatch = (key: "points" | "won") => (a: Row, b: Row) => b[key] * Math.max(1, a.played) - a[key] * Math.max(1, b.played);
  const points = perMatch("points"), wins = perMatch("won");
  return [...rows].sort((a, b) => points(a, b) || (f === "TEST" ? wins(a, b) || compareRate(a, b) : compareRate(a, b) || wins(a, b)));
}
