import leagueCupPlayoffs from "./fixtures/past/league-cup-2-playoffs.txt?raw";
import leagueCupLeague from "./fixtures/past/league-cup-2.txt?raw";
import qualifier from "./fixtures/past/t10-1-qualifier.txt?raw";
import t10Playoffs from "./fixtures/past/t10-1-playoffs.txt?raw";
import t10Season2Playoffs from "./fixtures/past/t10-2-playoffs.txt?raw";
import t10Season2League from "./fixtures/past/t10-2.txt?raw";
import t10 from "./fixtures/past/t10-1-round-1.txt?raw";
import t10Second from "./fixtures/past/t10-1-round-2.txt?raw";
import season2Playoffs from "./fixtures/past/season-2-playoffs.txt?raw";
import season2League from "./fixtures/past/season-2.txt?raw";
import season3Playoffs from "./fixtures/past/season-3-playoffs.txt?raw";
import season3League from "./fixtures/past/season-3.txt?raw";
import season6Playoffs from "./fixtures/past/season-6-playoffs.txt?raw";
import season6League from "./fixtures/past/season-6.txt?raw";
import season7Playoffs from "./fixtures/past/season-7-playoffs.txt?raw";
import season7League from "./fixtures/past/season-7.txt?raw";
import season8Playoffs from "./fixtures/past/season-8-playoffs.txt?raw";
import season8League from "./fixtures/past/season-8.txt?raw";
import season9Playoffs from "./fixtures/past/season-9-playoffs.txt?raw";
import season9League from "./fixtures/past/season-9.txt?raw";
import t10Season3Playoffs from "./fixtures/past/t10-3-playoffs.txt?raw";
import t10Season3League from "./fixtures/past/t10-3.txt?raw";
import fortyOver3Playoffs from "./fixtures/past/40-over-3-playoffs.txt?raw";
import fortyOver3League from "./fixtures/past/40-over-3.txt?raw";
import test3Results from "./fixtures/past/test-3.txt?raw";
import super40Playoffs from "./fixtures/past/super-40-1-playoffs.txt?raw";
import super40League from "./fixtures/past/super-40-1.txt?raw";
import test2Results from "./fixtures/past/test-2.txt?raw";

export const TEAMS: Record<string, string> = {
  SS: "Seattle Strikers | Provoked AJ", BAB: "Bay Area Battalions | AK", PS: "Punjab Stars | MD PS", SKR: "Surrey Knight Riders | Brar", CC: "Coventry Crusaders | Bewda Sammy",
  BB: "Beast Bashers | Lord Beast", RR: "Rajasthan Raptors | Loki", KK: "Karachi Karazies | Zoogoker", CT: "Calgary Titans | the OG Maniac", ISK: "Indori Super Kings | Loki 007",
  HH: "Houston Hitters | Siuuuu-ball", DD: "Deccan Dynamite | Karthik", DC: "DC Chargers | Prish", MM: "Mumbai Mahayoddhas | Madblazer2", PP: "Punjabi Patanders | Harshaib",
  /** The owner isn't known yet. */
  SRF: "San Remo Facebook Party",
};
export const teamsOf = (...short: string[]) => `Teams\n${short.map(x => `${x} | ${TEAMS[x]}`).join("\n")}\n`;

export const season2 = `Tournament: The League, Season 2
Format: T20
Season: 2
Trophy: T20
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
Season: 3
Trophy: T20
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
Season: 2
Trophy: Test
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
  "Season: 1\nTrophy: T10\nNote: Punjab Stars were left out after round one, and everyone below moved up.\nNote: Bay Area Battalions gave away the points in their four abandoned matches.", "win 2, tie 1, no result 1", "Started: 2024-01-29\nFinished: 2024-02-18", "WALKOVER PS");

export const super40 = `Tournament: Super 40, Season 1
Format: 40 Over
Season: 1
Trophy: 40 Over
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

/** Its points went by the size of the win, on a scale nobody remembers, so the table here uses the usual ones. */
export const test3 = `Tournament: Test Championship 3
Format: Test
Season: 3
Trophy: Test
Structure: Round robin, then playoffs
Playoff teams: 2
Started: 2024-07-13
Finished: 2024-08-25
Note: Points went by the size of each win, with extra for winning by an innings or by about 200 runs. The exact scale isn't remembered, so the table shows the usual points and its order isn't the one used then. That is how Coventry Crusaders reached the final.

${teamsOf("SKR", "BAB", "CC", "PS", "CT", "KK")}
League
${test3Results.replaceAll("| L |", "|").replace("16 | Final |", "Playoffs\n16 |")}`;

export const season6 = `Tournament: The League, Season 6
Format: T20
Season: 6
Trophy: T20
Structure: Round robin, then playoffs
Playoff style: Five teams (Qualifiers and Eliminators)
Points: win 2, tie 1, no result 0
Started: 2024-08-26
Finished: 2024-09-14
Note: Match 43: Rajasthan Raptors were 54/0 after 3 overs chasing 140 and won by 10 wickets. It is taken as a shortened match, which isn't confirmed.
Note: Bay Area Battalions v Coventry Crusaders has no result, and nobody got points for it.
Note: Bay Area Battalions v DC Chargers stopped after Bay Area's 121/9 (20). It was never finished, and nobody got points for it.

${teamsOf("SKR", "SS", "DD", "RR", "PS", "CT", "HH", "CC", "BAB", "DC", "KK")}
League
${season6League}59 | BAB | CC | NO RESULT
60 | BAB | DC | NO RESULT
Playoffs
${season6Playoffs}`;

export const t10Season2 = `Tournament: T10, Season 2
Format: T10
Season: 2
Trophy: T10
Structure: Round robin, then playoffs
Teams meet: Twice
Playoff style: Qualifiers and Eliminator (IPL)
Points: win 2, tie 1, no result 1
Started: 2024-10-12
Finished: 2024-11-07
Note: Match 15: Coventry Crusaders made 91/7 (10), then DC Chargers never batted. The app marked it as a tie, so each side gets a point.
Note: The app showed a net run rate of +0.41 for Deccan Dynamite and -3.49 for DC Chargers. It seems to have counted DC Chargers' 10 overs as 20 in one of their matches. No team would change place.

${teamsOf("SS", "CT", "DD", "RR", "HH", "PS", "CC", "DC")}
League
${t10Season2League}15 | CC | DC | NO RESULT
57 | CC | RR | NOT PLAYED
58 | DC | PS | NOT PLAYED
59 | PS | DC | NOT PLAYED
60 | DC | RR | NOT PLAYED
Playoffs
${t10Season2Playoffs}`;

export const leagueCup2 = `Tournament: The League Cup, Season 2
Format: 40 Over
Season: 2
Trophy: 40 Over
Structure: Round robin, then playoffs
Matches per team: 6
Points: win 2, tie 1, no result 1
Not in the table: KK
Started: 2024-11-30
Finished: 2025-01-03
Note: All six of Karachi Karazies' matches were abandoned. Each opponent got a point, and Karachi aren't in the organizer's table. They probably dropped out.
Note: DC Chargers v Deccan Dynamite stopped at DC Chargers 15/1 (3.2). Nobody got points for it.
Note: The app also has a start to Deccan Dynamite v Karachi Karazies, with Deccan 5/0 after 1 over.

${teamsOf("CC", "SS", "SKR", "HH", "CT", "RR", "PS", "BAB", "DD", "DC", "KK")}
League
${leagueCupLeague}29 | KK | HH | NO RESULT
30 | PS | KK | NO RESULT
31 | DC | KK | NO RESULT
32 | BAB | KK | NO RESULT
33 | DD | KK | NO RESULT
34 | SS | KK | NO RESULT
35 | DC | DD | NOT FINISHED
36 | DC | BAB | NOT PLAYED
Playoffs
${leagueCupPlayoffs}`;

/** The organizer's file keeps Surrey's matches as comments. They come after the others here, from 45. */
export const season7 = `Tournament: The League, Season 7
Format: T20
Season: 7
Trophy: T20
Structure: Round robin, then playoffs
Teams meet: Twice
Playoff style: Qualifiers and Eliminator (IPL)
Not counted: SKR
Started: 2025-01-11
Finished: 2025-02-28
Note: Surrey Knight Riders played 11 matches, then Coventry Crusaders were given a walkover over them. Surrey probably dropped out. They aren't in the organizer's table, so none of their matches count.
Note: Deccan Dynamite dropped out after winning Qualifier 2, because of a busy schedule. Calgary Titans took their place by beating Punjab Stars.
Note: Match 36: Deccan Dynamite's innings ended at 160/9 after 17.2 overs. Net run rate counts the 17.2 overs, as the organizer's table does.

${teamsOf("DD", "RR", "PS", "CT", "CC", "HH", "BAB", "SKR")}
League
${season7League.replace(/^# Surrey: s(\d+) \|/gm, (_, n) => `${44 + Number(n)} |`)}56 | CC | SKR | WALKOVER CC
57 | BAB | CC | NOT PLAYED
58 | CC | BAB | NOT PLAYED
59 | BAB | CT | NOT PLAYED
Playoffs
${season7Playoffs.replace(/^43 .*$/m, "$& | REPLACEMENT")}`;

export const season8 = `Tournament: The League, Season 8
Format: T20
Season: 8
Trophy: T20
Structure: Round robin, then playoffs
Playoff style: Qualifiers and Eliminator (IPL)
Started: 2025-05-08
Finished: 2025-07-12
Note: Karachi Karazies v Punjab Stars stopped at Karachi 137/6 (14). Nobody got points for it.
Note: Punjab Stars played 5 of their 8 matches. They probably dropped out.
Note: Match 31: the app shows Mumbai Mahayoddhas winning by 4. The scores make it 3 runs, and they fit the organizer's net run rates.

${teamsOf("MM", "RR", "SKR", "CT", "CC", "HH", "BAB", "KK", "PS")}
League
${season8League}38 | KK | PS | NOT FINISHED
39 | PS | HH | NOT PLAYED
40 | PS | BAB | NOT PLAYED
Playoffs
${season8Playoffs}`;

/** The organizer's file keeps Karachi's match as a comment. It comes after the others here, as 33. */
export const t10Season3 = `Tournament: T10 Super Clash, Season 3
Format: T10
Season: 3
Trophy: T10
Structure: Round robin, then playoffs
Teams meet: Twice
Playoff style: Qualifiers and Eliminator (IPL)
Not counted: KK
Started: 2025-07-23
Finished: 2025-09-12
Note: Karachi Karazies lost to Surrey Knight Riders, and their match with Mumbai Mahayoddhas stopped at Mumbai 31/1 (2.1). Karachi probably dropped out. They aren't in the organizer's table, so none of their matches count.
Note: The app shows Mumbai Mahayoddhas winning the final by 13. The scores make it 12 runs.

${teamsOf("MM", "SKR", "CC", "CT", "BAB", "HH", "KK")}
League
${t10Season3League.replace(/^# Karachi: k1 \|/m, "33 |")}34 | MM | KK | NOT FINISHED
35 | MM | SKR | NOT PLAYED
36 | MM | BAB | NOT PLAYED
Playoffs
${t10Season3Playoffs}`;

export const fortyOver3 = `Tournament: 40 Over, Season 3
Format: 40 Over
Season: 3
Trophy: 40 Over
Structure: Round robin, then playoffs
Matches per team: 4
Started: 2025-08-30
Finished: 2025-11-05
Note: Calgary Titans played one match. Their match with Surrey Knight Riders stopped at Calgary 17/4 (3.4). They probably dropped out. Nobody got points for their other three matches.
Note: Punjab Stars (7th) played the semi-final in place of Punjabi Patanders (3rd), who probably dropped out.

${teamsOf("RR", "MM", "PP", "CC", "CT", "HH", "PS", "SKR")}
League
${fortyOver3League}17 | CT | SKR | NOT FINISHED
18 | CT | RR | NOT PLAYED
19 | CT | PS | NOT PLAYED
Playoffs
${fortyOver3Playoffs}`;

export const season9 = `Tournament: The League, Season 9
Format: T20
Season: 9
Trophy: T20
Structure: Round robin, then playoffs
Playoff style: Qualifiers and Eliminator (IPL)
Started: 2026-01-12
Finished: 2026-03-11
Note: Surrey Knight Riders are in the organizer's table but never played. They probably dropped out before the start, so they are left out here.
Note: Match 20: the app shows Punjab Stars 89/9 (11), but its table counts them as all out. It is recorded as 89 all out, which gives both teams' net run rates.
Note: Punjab Stars finished fourth and played the Eliminator, though the app marks them as out.
Note: Player of the tournament: Matt Henry.

${teamsOf("CT", "MM", "HH", "PS", "CC", "BAB", "SRF")}
League
${season9League}25 | CC | BAB | NOT PLAYED
Playoffs
${season9Playoffs}`;

/** A tournament of which only the champion is known. */
const onlyChampion = (name: string, format: string, season: number, trophy: string, finished: string, team: string) =>
  `Tournament: ${name}\nFormat: ${format}\nSeason: ${season}\nTrophy: ${trophy}\nFinished: ${finished}\nChampion: ${team}\n\n${teamsOf(team)}`;
export const test1 = onlyChampion("Test 1", "Test", 1, "Test", "before 2023-12-31", "BAB");
export const season1 = onlyChampion("The League, Season 1", "T20", 1, "T20", "before 2023-09-11", "BAB");
export const season4 = onlyChampion("The League, Season 4 (IPLxPSL edition)", "T20", 4, "IPLxPSL edition", "between 2024-03-17 and 2024-06-11", "SS");
export const season5 = onlyChampion("The League, Season 5 (World Cup edition)", "T20", 5, "World Cup edition", "between 2024-06-11 and 2024-06-28", "SS");

/** Its short names are the IPL and PSL sides on the poster. The full names are the players' usual teams. The season and the dates aren't known yet, so the ready-to-add file has gaps for them. */
export const ipl2 = `Tournament: The League, IPLxPSL edition 2
Format: T20
Trophy: IPLxPSL edition
Structure: Knockout
Finished: after 2026-03-11
Note: Everyone played as an IPL or PSL side: AK as Delhi Capitals, Siuuuu-ball as Mumbai Indians, Bewda Sammy as Rajasthan Royals, Zoogoker as Karachi Kings, MD PS as Punjab Kings, Karthik as Kolkata Knight Riders, Madblazer2 as Gujarat Titans, Loki as Chennai Super Kings.
Note: Karthik dropped out, so MD PS had a walkover.
Note: Player of the match in the final: Adam Zampa.

Teams
DC | ${TEAMS.BAB}
MI | ${TEAMS.HH}
RR | ${TEAMS.CC}
KK | ${TEAMS.KK}
PBKS | ${TEAMS.PS}
KKR | ${TEAMS.DD}
GT | ${TEAMS.MM}
CSK | ${TEAMS.RR}

Knockouts
1 | DC 99/10 (?) | MI 70/10 (?)
2 | RR 82/10 (?) | KK 85/5 (10.2)
3 | PBKS | KKR | WALKOVER PBKS
4 | GT 86/7 (20) | CSK 89/9 (13.2)
5 | KK | DC | WON KK
6 | PBKS | CSK | WON PBKS
7 | KK 122/10 (13.4) | PBKS 47/10 (8)
`;
