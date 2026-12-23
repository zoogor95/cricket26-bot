import { RuleError, type Format, type Structure } from "./model.ts";
import { defaultPoints, type Points } from "./standings.ts";
import { suggestGroups } from "./schedule.ts";

export type Settings = {
  double: boolean; playoffTeams: number; groupCount: number | null; qualifiers: number; randomDraw: boolean; thirdPlace: boolean;
  points: Points; opponentConfirms: boolean; unconfirmedHours: number; autoConfirm: boolean; broadcastResults: boolean;
  conditions: boolean; regions: string[]; noSmall: boolean; conditionsLocked: boolean;
};

export const defaultSettings = (f: Format): Settings => ({
  double: false, playoffTeams: 4, groupCount: null, qualifiers: 2, randomDraw: true, thirdPlace: false, points: defaultPoints(f),
  opponentConfirms: true, unconfirmedHours: 24, autoConfirm: false, broadcastResults: false, conditions: true, regions: [], noSmall: false, conditionsLocked: false,
});

const MINIMUM: Record<Structure, number> = { RR: 2, RR_PLAYOFFS: 4, GROUPS_KO: 6, KO: 2 };
const need = (ok: boolean, message: string) => { if (!ok) throw new RuleError(message); };
const between = (n: number, low: number, high: number) => Number.isInteger(n) && n >= low && n <= high;

export function validate(s: Settings, structure: Structure, f: Format, teamCount: number): void {
  need(teamCount <= 16, "A tournament can have at most 16 teams.");
  need(teamCount >= MINIMUM[structure], `This structure needs at least ${MINIMUM[structure]} teams.`);

  let knockout = 0;
  if (structure === "KO") knockout = teamCount;
  if (structure === "RR_PLAYOFFS") {
    need([2, 4, 8].includes(s.playoffTeams), "Playoffs can have 2, 4 or 8 teams.");
    need(s.playoffTeams <= teamCount, `${s.playoffTeams} playoff teams won't work with ${teamCount} teams.`);
    knockout = s.playoffTeams;
  }
  if (structure === "GROUPS_KO") {
    const groups = s.groupCount ?? suggestGroups(teamCount);
    need(between(groups, 2, 5), "Choose 2 to 5 groups.");
    const smallest = Math.floor(teamCount / groups);
    need(smallest >= 3, `${groups} groups need at least ${groups * 3} teams, so each has 3 or more.`);
    need(between(s.qualifiers, 1, 4), "Choose 1 to 4 qualifiers per group.");
    need(s.qualifiers < smallest, `Only ${smallest - 1} or fewer can qualify from a group of ${smallest}.`);
    knockout = groups * s.qualifiers;
  }
  need(!s.thirdPlace || structure === "RR" || knockout >= 4, "A third-place match needs two semi-finals, so at least 4 teams in the knockouts.");

  const p = s.points;
  need(Object.values(p).every(n => between(n, 0, 100)), "Points must be whole numbers from 0 to 100.");
  need([p.tie, p.draw, p.noResult, p.loss].every(n => n < p.win), "A win must be worth the most points.");
  need(between(s.unconfirmedHours, 1, 72), "Choose 1 to 72 hours for unconfirmed results.");
}

const FIXTURE_KEYS = ["double", "playoffTeams", "groupCount", "qualifiers", "randomDraw", "thirdPlace"] as const;

/** Which locks a change runs into: fixtures lock when generated, points at the first result. */
export function changedLocks(a: Settings, b: Settings): Set<"fixtures" | "points"> {
  const locks = new Set<"fixtures" | "points">();
  if (FIXTURE_KEYS.some(k => a[k] !== b[k])) locks.add("fixtures");
  if ((Object.keys(a.points) as (keyof Points)[]).some(k => a.points[k] !== b.points[k])) locks.add("points");
  return locks;
}
