# Past formats, past tournaments and statistics: design

Status: written 2026-12-24. The organizer asked for these changes and said not to wait for approval, so every choice below is a **(call)** they can still correct.

## Intent

The organizer is dictating every tournament played before the bot existed. The bot must be able to run those formats again, hold the old tournaments as they really happened, and count them in trophy cabinets, rankings and statistics.

## What was missing

| # | Need | Seen in | Before |
|---|---|---|---|
| 1 | IPL-style playoffs | T20 Season 2 | Top 4 always played 1 v 4 and 2 v 3 |
| 2 | Step-by-step playoffs | T20 Season 3 | Same |
| 3 | Best-of-three final | T10 Smash Season 1 | One match |
| 4 | Two round robins, then playoffs | T10 Smash Season 1 | Not possible |
| 5 | League ties settled by a Super Over | T20 Season 2 | A league tie was always a tie |
| 6 | Finished tournaments with their real dates | All | Only the tournament page's export, dated today |
| 7 | Statistics | Asked for | None |

Found while checking the code:

- A team that lost Qualifier 1, or that waits for a later playoff step, looked "already out", so it couldn't withdraw.
- Voiding and re-entering a result re-dated a tournament and its trophy to today. An old tournament must keep its date.
- An owner without a Discord account was forgotten when their team joined another tournament or was merged.
- Test 2's format (two groups, group winners straight to the final) already works: 2 groups, 1 qualifier.

## Approaches

1. **New settings on the existing structures, plus one new structure. Chosen.** The knockouts stay a list of rounds, and only the rule that says who plays the next round changes. Existing tournaments read the new settings' defaults, which mean what the bot did before.
2. A general "design your own bracket" editor. Far more to build and to learn, for two shapes.
3. Storing old tournaments as plain text or trophies only. Quick, but no tables, ratings or statistics.

For old tournaments, the alternatives to a text file were a form with 60 score boxes, or loading them by hand into the database. A text file can be checked before it is saved, and the results are already written that way.

## Playing formats

New settings. All lock like the ones beside them.

| Setting | Choices | Default | Where |
|---|---|---|---|
| Playoff style | Semi-finals; Qualifiers and Eliminator (IPL); Step by step; Five teams (Qualifiers and Eliminators) | Semi-finals | Structures with playoffs. 4 playoff teams, or 5 for the last |
| Final | One match; Best of 3 | One match | Anything with a final |
| Second stage teams | 4 to 8 | 6 | Two round robins |
| In the second stage, teams meet | Once; Twice | Once | Two round robins |
| Last place in the second stage | By the table; A match between 6th and 7th | By the table | Two round robins |
| First-stage results in the second table | Start again from zero; All count; Only those between teams that got through | Start again | Two round robins |
| Tied league matches | Count as ties; Super Over decides | Count as ties | League or groups, not Tests |

- **IPL:** Qualifier 1 (1st v 2nd) and Eliminator (3rd v 4th), then Qualifier 2 (loser of Qualifier 1 v winner of the Eliminator), then the final.
- **Five teams** (T20 Season 6): Qualifier 1 (1st v 2nd) and Eliminator 1 (4th v 5th), then Eliminator 2 (3rd v the winner of Eliminator 1), Qualifier 2 (loser of Qualifier 1 v winner of Eliminator 2), then the final. Eliminator 2 is made as soon as Eliminator 1 is settled. Choosing this style sets 5 playoff teams, and choosing 5 teams sets this style.
- **Step by step:** Eliminator (3rd v 4th), semi-final (2nd v its winner), final (1st v its winner).
- If withdrawals leave four teams of five, the playoffs become the IPL ones. If they leave fewer than four teams, the playoffs fall back to semi-finals and byes.
- None of these three styles has a third-place match.
- **Best of 3:** games 1 and 2 are made together; game 3 only at 1-1. Every game needs a winner, as in any knockout match.
- **Two round robins:** the second one's fixtures are made when the first one is settled. Only a tie across the cut-off needs the organizer. Correcting a first-stage result that changes who got through is refused once a second-stage result exists. A team that leaves in the second stage gives away its remaining games there.
- **Last place by a match:** the numbers follow the size of the second stage. It is made when the first table is settled, needs a winner, and counts in no table. The second stage is made after it.
- **Matches per team:** one league table can give each team a chosen number of matches, 2 to 24, instead of everyone meeting. The draw is random and made over the seeds; names go in later, as always. Nobody meets twice until everyone has met, and a second meeting swaps home and away. Home games are shared evenly. Teams x matches must be even, or it is refused with the numbers that would work. It takes the place of "Teams meet", so choosing a number hides that setting. Groups and the second stage are not limited. Leagues without a number are made exactly as before.
- **Super Over in the league:** the winner gets the full win and the loser a loss, in the table, rating and cabinet. The scores stay level, so net run rate is unchanged. The setting locks at the first result, like points.
- A Super Over in a knockout still counts as "tied" in a team's cabinet record, as before.

## Old tournaments

The organizer pastes or uploads one text: the rules, the teams with their short names and owners, and the results in the order played. **Check it** shows the table, champion, runner-up, new teams and anything odd, and saves nothing. **Add it** saves everything or nothing. In Discord, `/tournament past` does the same with a file. The README describes the text.

- Rules use the same words as the Settings page.
- **As it happened.** The playoffs are stored as recorded. The table never redraws them, and any difference is written down with the tournament. That covers Season 3, where Seattle went straight to the final from second place on net run rate, and T10 Smash, where Punjab was left out after round one.
- **Dates.** The finish date is required, because the ranking follows it. It is kept if a result is corrected later. The start date is optional. A rough finish (`before`, `after`, `between`) is shown in those words. The bot derives a date from it only to sort by, and never shows that date.
- **Owners** can be only a name. A team that already has an owner here keeps that owner, and a different name in the text is pointed out. Owners belong to teams and are never matched to each other by name, so Loki and Loki 007 stay apart.
- **Teams** the server doesn't have are created, and listed first so a misspelling is caught.
- **As told.** A score marked `AS TOLD` skips the checks on finished innings. It counts everywhere, including net run rate, and is marked.
- **Never played or finished.** `NOT PLAYED` and `NOT FINISHED` keep a league match without counting it: it isn't in anyone's matches and gives no points. `NO RESULT` counts as played and gives the points for a no result. T10 Season 2 has both. The panel's score window offers the same choice for a league match.
- **Not in the table.** A team whose matches all had no result can be left out of the table, as Karachi were in League Cup Season 2. Listed normally, their six abandoned matches would have given them 6 points and a place. They stay in the tournament, get no place or rating, and their opponents' points stand. The table says so.
- **Not counted.** A past team that left and had its results cancelled uses the same "void" mark as a withdrawal in a live tournament, so tables, statistics, ratings and cabinets already leave it out. Past tournaments also list its matches, under "Cancelled matches, not counted". Surrey in Season 7.
- **A replacement match.** In Season 7 the winner of Qualifier 2 left before the final, so the side it beat played the beaten Eliminator side for the place. `REPLACEMENT` marks that match, for IPL playoffs in past tournaments only. A live tournament gives the other finalist a walkover instead.
- **Only the champion known.** A `Champion:` line takes the place of the structure and the results. The tournament has a trophy but no matches and no ratings, so statistics, wins, losses and ratings don't change. "Played in" does count it, since the team did play. Its date may be missing. Adding a tournament with the same name replaces it, keeping its page, logo and history. Test 1 and T20 Seasons 1, 4 and 5.
- **Only the winner known.** `WON KK` is a win without a score: it counts for the table and the cabinet, and stays out of run rate and statistics.
- **Unknown overs.** In past tournaments a side that was all out can go without its overs. Net run rate counts an all-out side as using all its overs, so nothing is guessed. Any other innings still needs them.
- **Never invented:** rounds, seeds, grounds and conditions. Matches are numbered as in the text, and the draw isn't shown. Missing or repeated pairings are pointed out.
- Nothing is posted to Discord, so adding ten tournaments doesn't fill the channel.

### Net run rate in shortened matches

The bot leaves shortened matches out. `check.py` counts the DLS match the ICC way, giving the side batting first the par score. The bot keeps its own rule, because a shortened match entered normally has no par score, and one rule must serve old and new tournaments. The table says which matches are left out. When an old tournament's DLS margin is known, the check also says what the ICC way would give and whether any team would change place.

## Statistics

For one tournament, one match format, or everything. In the panel (its own page, and a tab in each tournament) and in Discord with `/stats`.

- **Highest scores:** the top five innings.
- **Lowest scores:** the bottom five among innings that were all out or used every over. A side that chases 47 has not made a low score.
- **Averages:** each team's average total batting first and batting second, with the number of innings. Shortened matches are left out. In Tests this is each side's first innings.
- Results that no longer count, after a withdrawal, are left out.
- The database does the sums, so the 10 ms limit isn't at risk as results pile up.
- "Everything" mixes formats, and the page says so.

## Storage

`migrations/0002_past.sql` adds one empty column, `tournaments.past`. It holds an old tournament's dates, playoff entrants and notes, and its champion if nothing else is known. The new settings live in the existing settings text.

## Left out

- Player statistics: only team totals were recorded.
- Withdrawals in old tournaments: none was reported.
- Best-of-three semi-finals, and special playoff styles for other than four or five teams: not used so far.
- Loading the real seasons: the organizer wants to check the full list first.
