import { FORMAT_NAMES, STRUCTURE_NAMES, bracketView, edition, fixturesView, tableView, winnerView } from "../cards/views.ts";
import { formatInnings } from "../core/score.ts";
import { describeSettings } from "../discord/settings.ts";
import { counts, levelNow, listed, matchLabel, needsWinner, sectionName, wonBy } from "../services/progress.ts";
import { pastDates } from "../services/past.ts";
import { headline, resultText } from "../services/results.ts";
import { entryOf, seedName, started, type Match, type State } from "../services/store.ts";

/** Everything the panel shows about a tournament, worked out here so the page holds no rules of its own. */
export function tournamentView(s: State, me: string) {
  const team = (seed: number) => { const e = entryOf(s, seed); return { seed, id: e?.team ?? null, name: seedName(s, seed), player: e?.playerName ?? null, image: e?.image ?? null }; };
  const match = (m: Match) => {
    const r = m.result, x = s.submissions.find(q => q.matchId === m.id), text = (side: "home" | "away") => r?.score?.[side].map(formatInnings).join(", ") ?? null;
    const winner = r && wonBy(m, r);
    return { id: m.id, label: matchLabel(s, m), section: sectionName(s, m), superOver: s.format !== "TEST" && (needsWinner(m) || s.settings.leagueSuperOver), knockout: needsWinner(m), stage: m.stage, group: m.group, round: m.round, slot: m.slot, home: team(m.home), away: m.away === null ? null : team(m.away), conditions: m.conditions, counts: counts(s, m), listed: listed(s, m), winner,
      result: r && { text: headline(s, m, r), uncounted: !!r.uncounted, kind: r.uncounted ?? (r.walkover ? "walkover" : r.shortened ? "shortened" : r.asTold ? "told" : r.outcome === "none" && !r.score ? "none" : "played"), home: text("home"), away: text("away"), first: r.score?.battedFirst ?? null, outcome: r.outcome, superOver: r.superOver ?? null, through: r.through ?? null, by: r.by ?? null },
      decide: !!r && needsWinner(m) && winner === null, mine: [m.home, m.away].some(q => q !== null && entryOf(s, q)?.playerId === me),
      pending: x ? { id: x.id, by: x.byName, own: x.byId === me, at: x.at, status: x.status, text: resultText(s, m, x.result) } : null };
  };
  const seedOf = new Map(s.seeds.map(x => [x.team, x]));
  return {
    id: s.id, name: s.name, image: s.image, status: s.status, archived: s.archived, format: s.format, formatName: FORMAT_NAMES[s.format], edition: edition(s) || null, structure: s.structure, structureName: STRUCTURE_NAMES[s.structure],
    teamCount: s.teamCount, started: started(s), random: s.settings.randomDraw, secondQualifier: s.structure === "TWO_RR" && s.settings.secondQualifier, locked: s.settings.conditionsLocked, past: s.past && { dates: pastDates(s.past), notes: s.past.notes },
    entries: s.entries.map(e => ({ team: e.team, name: e.name, image: e.image, playerId: e.playerId, player: e.playerName, seed: seedOf.get(e.team)?.seed ?? null, withdrawn: !!seedOf.get(e.team)?.withdrawn })),
    seeds: s.seeds.map(x => ({ ...team(x.seed), group: x.group })), settings: describeSettings(s), points: s.settings.points,
    table: s.structure === "KO" || !s.seeds.length ? null : tableView(s), bracket: bracketView(s), winner: s.status === "finished" ? winnerView(s) : null,
    resting: fixturesView(s).sections.filter(x => x.resting.length).map(x => ({ title: x.title, teams: x.resting })),
    level: (levelNow(s) ?? []).map(team), matches: s.matches.map(match),
  };
}
