import qualifier from "./fixtures/past/t10-1-qualifier.txt?raw";
import t10Playoffs from "./fixtures/past/t10-1-playoffs.txt?raw";
import t10 from "./fixtures/past/t10-1-round-1.txt?raw";
import t10Second from "./fixtures/past/t10-1-round-2.txt?raw";
import season2Playoffs from "./fixtures/past/season-2-playoffs.txt?raw";
import season2League from "./fixtures/past/season-2.txt?raw";
import season3Playoffs from "./fixtures/past/season-3-playoffs.txt?raw";
import season3League from "./fixtures/past/season-3.txt?raw";
import super40Playoffs from "./fixtures/past/super-40-1-playoffs.txt?raw";
import super40League from "./fixtures/past/super-40-1.txt?raw";
import test2Results from "./fixtures/past/test-2.txt?raw";

export const TEAMS: Record<string, string> = {
  SS: "Seattle Strikers | Provoked AJ", BAB: "Bay Area Battalions | AK", PS: "Punjab Stars | MD PS", SKR: "Surrey Knight Riders | Brar", CC: "Coventry Crusaders | Bewda Sammy",
  BB: "Beast Bashers | Lord Beast", RR: "Rajasthan Raptors | Loki", KK: "Karachi Karazies | Zoogoker", CT: "Calgary Titans | the OG Maniac", ISK: "Indori Super Kings | Loki 007",
};
export const teamsOf = (...short: string[]) => `Teams\n${short.map(x => `${x} | ${TEAMS[x]}`).join("\n")}\n`;

export const season2 = `Tournament: The League, Season 2
Format: T20
Structure: Round robin, then playoffs
Teams meet: Twice
Playoff style: Qualifiers and Eliminator (IPL)
Tied league matches: Super Over decides
Started: 2023-09-11
Finished: 2023-10-02

${teamsOf("BAB", "BB", "CC", "KK", "PS", "RR", "SS", "SKR")}
League
${season2League}
Playoffs
${season2Playoffs}`;

export const season3 = `Tournament: The League, Season 3
Format: T20
Structure: Round robin, then playoffs
Playoff style: Step by step
Started: 2023-12-05
Finished: 2023-12-28

${teamsOf("CT", "KK", "BAB", "PS", "ISK", "SKR", "CC", "SS", "BB")}
League
${season3League}
Playoffs
${season3Playoffs}`;

export const test2 = `Tournament: Test 2
Format: Test
Structure: Groups, then knockouts
Qualifiers per group: 1
Started: 2023-12-31
Finished: 2024-01-21

${teamsOf("SS", "BB", "RR", "CT", "SKR", "BAB", "PS", "CC")}
Matches
${test2Results}`;

/** T10 Smash: round one and the qualifier as they were, with this round two, semi-finals and best-of-three final. */
export const t10Smash = (second: string, playoffs: string, more = "", points = "win 2, tie 1, no result 0", dates = "Finished: 2024-02-20", abandoned = "NO RESULT") => `Tournament: T10 Smash
Format: T10
Structure: Two round robins, then playoffs
Second stage teams: 6
Last place in the second stage: A match between 6th and 7th
Final: Best of 3
Points: ${points}
${dates}
${more}
${teamsOf("BB", "CC", "SKR", "CT", "PS", "KK", "BAB", "RR")}
League
${t10}28 | BAB | PS | ${abandoned}
Qualifier
${qualifier}
Second stage
${second}
Playoffs
${playoffs}`;

/** T10 Smash as it was played. Bay Area gave away the points in the four matches it didn't play. */
export const t10Real = t10Smash(`${t10Second}46 | BAB | CC | WALKOVER CC\n47 | BAB | CT | WALKOVER CT\n48 | BAB | SKR | WALKOVER SKR`, t10Playoffs,
  "Note: Punjab Stars were left out after round one, and everyone below moved up.\nNote: Bay Area Battalions gave away the points in their four abandoned matches.", "win 2, tie 1, no result 1", "Started: 2024-01-29\nFinished: 2024-02-18", "WALKOVER PS");

export const super40 = `Tournament: Super 40, Season 1
Format: 40 Over
Structure: Round robin, then playoffs
Points: win 2, tie 1, no result 1
Started: 2024-03-04
Finished: 2024-03-17
Note: Match 13: Coventry Crusaders made 254 all out (38), then Calgary Titans never batted. It was marked as a draw, so each side gets a point.

${teamsOf("SS", "BAB", "RR", "SKR", "CC", "PS", "CT")}
League
${super40League}13 | CC | CT | NO RESULT
Playoffs
${super40Playoffs}`;
