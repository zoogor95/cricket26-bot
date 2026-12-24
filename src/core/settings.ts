import { RuleError, type Format, type Structure } from "./model.ts";
import { defaultPoints, type Points } from "./standings.ts";
import type { Playoffs } from "./bracket.ts";
import { suggestGroups } from "./schedule.ts";

export type Settings = {
  /** Whether it counts for trophies, rankings and ranked statistics. */
  ranked: boolean;
  double: boolean; /** For one league table: how many matches each team plays, with opponents drawn at random. null means everyone meets, once or twice as double says. */ leagueGames: number | null; playoffTeams: number; groupCount: number | null; qualifiers: number; randomDraw: boolean; thirdPlace: boolean;
  points: Points; opponentConfirms: boolean; unconfirmedHours: number; autoConfirm: boolean; broadcastResults: boolean;
  conditions: boolean; regions: string[]; noSmall: boolean; conditionsLocked: boolean;
  playoffs: Playoffs; /** 1, or 3 for a best of three. */ finalGames: number;
  /** For two round robins: how many teams play the second, whether they meet twice in it, and which results from the first count in it. secondQualifier: the last place goes to the winner of a match between the teams either side of the cut-off. */
  secondTeams: number; secondDouble: boolean; secondQualifier: boolean; carry: "none" | "all" | "between";
  /** Level scores in the league go to a Super Over instead of counting as a tie. */
  leagueSuperOver: boolean;
  /** What the champions win: the match format's own trophy, or a special edition. */
  trophy: "format" | "IPL" | "WORLD";
  /** The number on the trophy's plate. null leaves it off, because it is never guessed. */
  season: number | null;
};

export const defaultSettings = (f: Format): Settings => ({
  ranked: true, double: false, leagueGames: null, playoffTeams: 4, groupCount: null, qualifiers: 2, randomDraw: true, thirdPlace: false, points: defaultPoints(f),
  opponentConfirms: true, unconfirmedHours: 24, autoConfirm: false, broadcastResults: false, conditions: true, regions: [], noSmall: false, conditionsLocked: false,
  playoffs: "semis", finalGames: 1, secondTeams: 6, secondDouble: false, secondQualifier: false, carry: "none", leagueSuperOver: false, trophy: "format", season: null,
});

/** The chosen number of matches per team, or null where everyone meets. */
export const gamesEach = (s: { structure: Structure; settings: Settings }): number | null => (["RR", "RR_PLAYOFFS", "TWO_RR"].includes(s.structure) ? s.settings.leagueGames : null);

const MINIMUM: Record<Structure, number> = { RR: 2, RR_PLAYOFFS: 4, TWO_RR: 5, GROUPS_KO: 6, KO: 2 };
const need = (ok: boolean, message: string) => { if (!ok) throw new RuleError(message); };
const between = (n: number, low: number, high: number) => Number.isInteger(n) && n >= low && n <= high;

/** teamCount is null while teams are still being added. What depends on it is checked when the fixtures are made. */
export function validate(s: Settings, structure: Structure, f: Format, teamCount: number | null): void {
  need((teamCount ?? 0) <= 16, "A tournament can have at most 16 teams.");
  need(teamCount === null || teamCount >= MINIMUM[structure], `This structure needs at least ${MINIMUM[structure]} teams.`);

  const games = gamesEach({ structure, settings: s });
  if (games !== null) {
    need(between(games, 2, 30), "Matches per team can be 2 to 30.");
    if (teamCount !== null) {
      const most = 2 * (teamCount - 1), near = [games - 1, games + 1].filter(g => g >= 2 && g <= most);
      need(games <= most, `With ${teamCount} teams, each can play at most ${most} matches: everyone twice.`);
      need((teamCount * games) % 2 === 0, `${teamCount} teams can't play ${games} matches each: that makes ${teamCount * games} places, and every match fills two. Choose ${near.join(" or ")} matches, or change the number of teams.`);
    }
  }

  let knockout = Infinity;
  if (structure === "KO") knockout = teamCount ?? Infinity;
  if (structure === "TWO_RR") {
    need(between(s.secondTeams, 4, 15), "The second stage can have 4 to 15 teams.");
    need(teamCount === null || s.secondTeams < teamCount, `With ${teamCount} teams, fewer than ${teamCount} can reach the second stage.`);
    need(s.playoffTeams <= s.secondTeams, `${s.playoffTeams} playoff teams won't work with ${s.secondTeams} in the second stage.`);
    need(["none", "all", "between"].includes(s.carry), "Choose which first-stage points count.");
  }
  if (structure === "RR_PLAYOFFS" || structure === "TWO_RR") {
    need([2, 4, 5, 8].includes(s.playoffTeams), "Playoffs can have 2, 4, 5 or 8 teams.");
    need(teamCount === null || s.playoffTeams <= teamCount, `${s.playoffTeams} playoff teams won't work with ${teamCount} teams.`);
    knockout = s.playoffTeams;
    need(["semis", "ipl", "steps", "five"].includes(s.playoffs), "Choose a playoff style.");
    need((s.playoffs === "five") === (s.playoffTeams === 5), "Five playoff teams and the five-team playoff style go together.");
    need(s.playoffs === "semis" || s.playoffs === "five" || s.playoffTeams === 4, "That playoff style is for 4 playoff teams.");
    need(s.playoffs === "semis" || !s.thirdPlace, "That playoff style has no third-place match. Turn it off first.");
  }
  if (structure === "GROUPS_KO") {
    need(s.groupCount === null || between(s.groupCount, 2, 5), "Choose 2 to 5 groups.");
    need(between(s.qualifiers, 1, 4), "Choose 1 to 4 qualifiers per group.");
    if (teamCount !== null) {
      const groups = s.groupCount ?? suggestGroups(teamCount), smallest = Math.floor(teamCount / groups);
      need(smallest >= 3, `${groups} groups need at least ${groups * 3} teams, so each has 3 or more.`);
      need(s.qualifiers < smallest, `Only ${smallest - 1} or fewer can qualify from a group of ${smallest}.`);
      knockout = groups * s.qualifiers;
    }
  }
  need([1, 3].includes(s.finalGames), "The final can be one match or the best of 3.");
  need(!s.thirdPlace || structure === "RR" || knockout >= 4, "A third-place match needs two semi-finals, so at least 4 teams in the knockouts.");

  const p = s.points;
  need(Object.values(p).every(n => between(n, 0, 100)), "Points must be whole numbers from 0 to 100.");
  need([p.tie, p.draw, p.noResult, p.loss].every(n => n < p.win), "A win must be worth the most points.");
  need(["format", "IPL", "WORLD"].includes(s.trophy), "Choose a trophy from the list.");
  need(s.season === null || between(s.season, 1, 99), "The season is a whole number from 1 to 99. Leave it empty for none.");
  need(between(s.unconfirmedHours, 1, 72), "Choose 1 to 72 hours for unconfirmed results.");
}

export const FIXTURE_KEYS: readonly (keyof Settings)[] = ["double", "leagueGames", "playoffTeams", "groupCount", "qualifiers", "randomDraw", "thirdPlace", "playoffs", "finalGames", "secondTeams", "secondDouble", "secondQualifier", "carry"];

/** Which locks a change runs into: fixtures lock when generated, points and league Super Overs at the first result. */
export function changedLocks(a: Settings, b: Settings): Set<"fixtures" | "points"> {
  const locks = new Set<"fixtures" | "points">();
  if (FIXTURE_KEYS.some(k => a[k] !== b[k])) locks.add("fixtures");
  if ((Object.keys(a.points) as (keyof Points)[]).some(k => a.points[k] !== b.points[k]) || a.leagueSuperOver !== b.leagueSuperOver) locks.add("points");
  return locks;
}
