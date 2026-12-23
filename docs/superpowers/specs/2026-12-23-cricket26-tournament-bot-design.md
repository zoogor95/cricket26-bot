# Cricket 26 tournament bot: design

Status: approved 2026-12-23. The running ranking was added afterwards.

Items marked **(call)** are Claude's proposals, not something the organizer asked for.

## Intent

A Discord bot that runs Cricket 26 tournaments, including generating fixtures, so the organizer does not have to track everything by hand.

## What the organizer decided

- No sign-ups. The organizer adds team names and assigns a participant to each team.
- Match formats: T10, T20, 40 Over, Test.
- Any number of teams up to 16.
- Each tournament can use a different structure (round robin, groups and so on).
- The tournament design is customizable.
- Scores can be entered by the organizer or by either participant in that match, and nobody else.
- The history of edits is always kept.
- Tournaments and teams can have images.
- Posts are sleek, visually appealing cards, in the Night stadium or Broadcast style.
- Every team that has ever participated has a trophy cabinet.
- No game has a deadline.
- Free tiers only. Anything that needs payment is raised with the organizer, not built in.
- A control panel on Cloudflare.
- Every tournament is first generated with placeholders (Seed 1, Seed 2...). Only when the organizer says so are the seeds filled, one at a time, completely at random.
- A tournament already under way outside the bot can be moved into it.
- The bot generates a venue and conditions for each fixture, and for one-off games outside any tournament.

## Goals

- Go from a list of teams to posted fixtures in a few commands.
- Keep results, standings and brackets correct without manual sums.
- Let the organizer correct anything that goes wrong.

## Non-goals for the first version

- Player statistics (top run-scorer and so on), prize money, or a public website.
- Reading results from the game. No public results feed is known, so people enter scores.

## Must not happen

- A wrong table or bracket, or a result changing without the organizer being able to see who changed it.
- Fixtures or results lost when the bot restarts.

## Approaches considered

1. **Bot and control panel both on Cloudflare's free plan. Chosen by the organizer.** Always online with no computer left running. Cards are drawn by Cloudflare's hosted browser.
2. Python bot on the organizer's computer, with only the panel on Cloudflare. Draws cards easily, but is offline whenever the computer is.
3. Cloudflare's paid plan. Draws cards inside the bot. Ruled out: free only.

Test on 2026-12-23: drawing inside a free Worker took 16 ms for a result card and 42 ms for a 16-team table, against a limit of 10 ms per request, so cards cannot be drawn that way.

## Setting up

    /tournament create  name  match-format  structure  image (optional)
    /team add           names (comma-separated, so many can be added at once)
    /team assign        team  player
    /team image         team  image (optional)
    /tournament settings
    /fixtures generate

- Match format: T10, T20, 40 Over or Test. Each tournament has its own, and it applies to every match in that tournament.
- Matches are 1v1. A participant holds at most one team per tournament. **(call)**
- The organizer can attach an image when creating a tournament, and add, replace or remove it later with `/tournament image`. PNG, JPG, GIF or WebP; sizes are under Build notes. **(call: file types)**
- The image is a large banner on the tournament announcement and the winner post, and a small picture in the corner of fixture, table and bracket posts. **(call)**
- The bot keeps its own copy, because Discord's links to uploaded files expire. A new image applies to posts made after the change.
- Each team can have its own image, set, replaced or removed with `/team image` at any time, including after fixtures lock. Same file types and size limit as the tournament image, and the bot keeps its own copy. Only organizers can change it. **(call)**
- A team's image appears as a small logo beside its name in fixtures, tables and brackets, and both teams' images appear on the result card. **(call)**
- Teams belong to the Discord server and carry over between tournaments. `/team add` reuses an existing team when the name matches, ignoring upper/lower case and extra spaces, and brings its image with it. Each team keeps the same owner in every tournament: set once, filled in from then on. Changing an owner applies to tournaments still going; finished ones keep who played.
- Organizers can rename a team, or merge two that turn out to be the same, without losing history. A merge is refused if both played in the same tournament. **(call)**
- Several tournaments can run in one server at once. Commands take a tournament, defaulting to the only active one. **(call)**
- The organizer sets the number of seeds and generates fixtures straight away; groups, fixtures, tables and brackets show Seed 1, Seed 2 and so on. `/draw next` fills the lowest empty seed with a random undrawn team and its participant, and posts a card. Nothing is drawn automatically. The draw can be reset until a result exists. This replaces the earlier rule that fixtures need teams and participants first.
- A match cannot be scored until both of its seeds are drawn. **(call)**
- `/tournament import` takes the text from the tournament page's "Copy everything for the bot" button, and brings in seeds, groups, fixtures, conditions, results and history unchanged. The organizer matches each name to a Discord member. **(call)**
- Before posting, the bot previews the number of matches and rounds, with Confirm and Cancel. A full round robin grows quickly: 8 teams is 28 matches, 16 teams is 120.
- Teams lock once fixtures exist. Participants can still be swapped, and the team's results stay. Fixtures can be regenerated only before any result is entered. **(call)**

- `/team withdraw` removes a team mid-tournament after one confirmation. In a round robin or group, if it has played fewer than half its matches, its results stop counting for everyone but stay in the history; otherwise its remaining opponents get walkovers. In a knockout, the opponent advances. **(call)**

## Tournament structures

The maximum is 16 teams. The minimum is 2 unless stated. The bot refuses a 17th team.

| Structure | Rules |
|---|---|
| Round robin | Everyone plays everyone, once or twice. An odd number of teams gives one bye per round. |
| Round robin + playoffs | Minimum 4 teams. By default the top 4 qualify: 1st v 4th and 2nd v 3rd, then a final. |
| Groups + knockouts | Minimum 6 teams. The organizer picks the number of groups, with at least 3 teams in each; the bot suggests groups of about 4. By default teams are drawn at random and the top 2 per group qualify. Group sizes differ by at most one. |
| Knockout | Random draw by default. If the number of teams is not 2, 4, 8 or 16, some teams get a first-round bye. No team gets more than one. |

- Knockout seeding after groups: group winners first, then runners-up, each ordered by points per match and then the tie-breaks below. Byes go to the highest seeds. First-round matches between teams from the same group are avoided where possible. **(call)**
- No third-place match by default. **(call)**
- The next knockout round is created and posted once every match in the current one is settled.

## Customizing a tournament

`/tournament settings` opens a panel of menus and buttons for one tournament. Everything has a default, so the organizer changes only what they care about. The choice of settings and defaults is a **(call)**.

| Setting | Choices | Default |
|---|---|---|
| Round robin type (also used inside groups) | Single (teams meet once) or double (teams meet twice, with the second half repeating the first with sides swapped) | Single |
| Playoff teams | 2 (final only), 4 or 8 | 4 |
| Number of groups | 2 to 5, at least 3 teams in each | groups of about 4 |
| Qualifiers per group | 1 to 4, fewer than the smallest group | 2 |
| Draw | Random, one seed at a time, or the organizer fills seeds by hand | Random |
| Third-place match | On or off | Off |
| Points for win, tie, draw, no result, loss | Any whole number from 0 to 100; a win must be worth the most | By match format, see Results |
| Scores entered by a participant | Opponent confirms, or count straight away | Opponent confirms |
| Venue and conditions | On or off | On |
| Ground regions | Any one or more countries, such as only England | All |
| Leave out smaller grounds | On or off | Off |
| Lock venues and conditions | On or off, for the whole tournament | Off |
| Result card style | Night stadium or Broadcast | Night stadium |
| Unconfirmed result | Alert the organizer, or confirm automatically, after 1 to 72 hours | Alert after 24 hours |

- The panel shows only settings that apply to the chosen structure and match format.
- Structure, match format, groups, qualifiers, playoffs and draw lock when fixtures are generated. Regenerating, allowed before any result, unlocks them.
- Points lock at the first result. Confirmation settings can change at any time.
- The bot explains and refuses combinations that cannot work, such as 8 playoff teams in a 6-team tournament.
- `/tournament copy` starts a new tournament with an earlier one's settings.

Rules elsewhere in this document describe the defaults.

## Pace

- No match has a deadline. Participants play whenever they find the time, and matches within a stage can be played in any order. There are no reminders or overdue notices.
- Rounds only group the fixtures. Fixture posts name any team resting in a round.
- A knockout round opens once every match before it is settled. If one can't be played, the organizer records a walkover or no result so the tournament can move on.

## Results

1. The organizer or either participant in that match runs `/result submit`, picks the match and enters the scores. A screenshot is optional. An organizer's entry counts straight away; steps 2 to 4 apply to a participant's entry.
2. The opponent presses Confirm or Dispute. Only the opponent or an organizer can.
3. A confirmed result updates the table or bracket. A dispute goes to the organizer.
4. If nobody responds in 24 hours, the organizer is alerted. It is not confirmed automatically unless the organizer turned that on. **(call)**

Either participant can also correct their own match with `/result edit`. The correction goes through the same confirmation, and the existing result stands until then. **(call)**

Organizers can enter, edit or void any result, and record a walkover or no result.

Every entry, edit, confirmation, dispute and void is kept permanently with who, when, and the old and new scores. History is never overwritten or deleted, including when a result is voided. Anyone can read it with `/result history`. **(call: visible to everyone)**
If editing a knockout result would change who advanced and the next match already has a result, the bot refuses until that later result is voided.

The same protection covers group and round robin results once knockouts exist. If a correction changes who qualified or their seeding, the bracket is redrawn when no knockout result exists; otherwise the correction is refused until those results are voided.

An organizer who is playing in a match is treated as a participant when first entering its score, so the opponent confirms. They can still override it afterwards, and the history labels that as an organizer override. **(call)**

Scores are entered in batting order, so the bot knows who batted first and can say "won by 5 wickets" or "won by 30 runs". Tests also record a follow-on.

If a match is shortened, an organizer records the winner and scores as a shortened match. It earns normal points and is left out of net run rate. **(call)**

### T10, T20, 40 Over

- Each side enters runs, wickets (0-10) and overs. `18.3` means 18 overs and 3 balls; `.6` and above is rejected, as is anything over the match limit.
- The bot works out the winner from the runs.
- A tied knockout match also needs the Super Over winner.
- Points: win 2, tie 1, no result 1, loss 0. A walkover is a win.
- If the side batting first is not all out and did not bat its full overs, or a losing chase stopped early, the bot asks for the score to be corrected or recorded as a shortened match.
- Level on points: net run rate, then wins, then head-to-head when exactly two teams are level, then the organizer decides with `/table settle`.
- Net run rate = runs scored per over faced, minus runs conceded per over bowled, across the tournament stage. A side that is all out counts as having used its full overs. Walkovers and no results are left out.

### Test

- Up to two innings per side, each with runs, wickets and whether it was declared. Follow-ons and unplayed innings are allowed.
- Participants choose win, draw or tie, and the bot rejects results the scores make impossible.
- Points: win 12, tie 6, draw 4, no result 4, loss 0. A walkover is a win. **(call)**
- Level on points: most wins, then runs scored per wicket lost divided by runs conceded per wicket taken, then head-to-head, then the organizer decides. **(call)**
- Drawn or tied knockout match: the first-innings leader advances. If level, the organizer decides. **(call)**

In any knockout, a match with no result is replayed or decided by the organizer.

## Venue and conditions

- Conditions, as listed by the organizer: venue (70), pitch type (Dry, Dusty, Grassy, Grassy/Dry, Grassy/Dusty, Standard), pitch age (Day 1, Day 2), cracks (None, Light, Heavy) and hardness (Soft, Medium, Hard). Rain and season are left out.
- Every fixture gets them when it is created, including later knockout rounds. They are saved with the match and shown on its card.
- Grounds can be limited to chosen regions, and smaller grounds (those that don't normally host men's internationals) can be left out. Each ground is marked in `game-options.json`, and organizers can change the mark. Changing a filter offers to redraw matches not yet played. One-off games have the same two filters. A filter that leaves no grounds is refused.
- Venues do not repeat within a tournament until every venue has been used. **(call)**
- Picks lean towards what suits the venue's region, such as dusty pitches in India and grassy ones in England, but any pitch remains possible. **(call)**
- An organizer can reroll or set a match's conditions until it has a result. Changes are recorded in the history.
- An organizer can redraw every match not yet played in one go, or lock venues and conditions for the whole tournament. While locked, none can be rerolled, set or redrawn. New knockout matches still get theirs when they are created.
- `/conditions generate` works for anyone, anywhere in the server, without a tournament. Venue, region, leaving out smaller grounds and match format are optional. A Reroll button draws again. Nothing is saved.
- The starter lists are in `game-options.json`. They came from the organizer. Organizers add or remove options with `/conditions options`. Removing one never changes existing fixtures.

## Trophy cabinet

`/cabinet team` shows one team's cabinet and works for everyone. `/cabinet all` ranks every team by titles, then runner-up finishes.

- A team gets a cabinet once fixtures are generated for its first tournament. It stays forever, even if it is empty or the team never plays again.
- Each trophy shows the tournament name and image, match format, date won, and the participant who held the team at the time. It belongs to the team, so it stays if someone else takes the team later. **(call)**
- There are six trophies: one for each match format, and the IPLxPSL and World Cup editions, which the organizer picks. The plate shows the format or edition and the season. A runner-up gets the same one, smaller and all silver. `public/trophy.js` draws them for both the cards and the panel, from the approved drawings in `brand/trophies.cjs`.
- The edition and season are kept in the tournament's settings, so a change goes in the history. A missing season is left off the plate, never guessed. A copied tournament keeps the edition but not the season.
- Runner-up finishes are listed below the trophies. The cabinet also shows tournaments played and overall won, lost, tied and drawn. **(call)**
- The champion is the final's winner, or the top of the table in a round robin without playoffs. The trophy is awarded automatically when the last match is settled.
- If a corrected result changes the champion, the trophy moves and the change is recorded in the history.
- Finished tournaments can be archived but not deleted, so trophies never lose their source. A cancelled tournament awards nothing. **(call)**

## Cards

Tournament posts are pictures drawn by Cloudflare's hosted browser, in one matching set: announcement, fixtures, result, table, bracket, winner and trophy cabinet.

- **Night stadium:** dark navy (#0B1524), pale text, lime (#C6F24E) for the winner and key numbers. Used for everything except the cases below. **(call)**
- **Broadcast:** the two teams side by side, each on its own colour, with a gold result bar. Used for the final's result and the winner post, and for all result cards when the organizer picks it in settings. **(call)**
- Team colour is taken from the team's image, darkened if needed so white text is readable. Teams without an image get a circle with their initials and an assigned colour. **(call)**
- Text must be readable on a phone. Long fixture lists, tables and brackets split across several cards, and long names are shortened with an ellipsis.
- Cards show Discord display names. Mentions go in the message text, since names in a picture notify nobody.
- Confirm and Dispute are Discord buttons under the card.
- Each picture has a text description for screen readers. If a picture can't be drawn, the bot posts the same information as a Discord built-in card.
- The free plan allows one picture every 10 seconds and 10 minutes of browser time a day. The result itself is saved and answered at once; its picture follows. Several pictures wait in line.
- When the daily allowance runs out, posts use Discord's built-in cards until it resets at midnight UTC. The bot never moves to a paid plan by itself.

## Running ranking

Asked for by the organizer on 2026-12-23: a ranking of teams across all tournaments, one for each match format, and room for players who sit a tournament out.

- Ranking = (latest rating + 0.9 x the one before + 0.9^2 x the one before that + ...) / (1 + 0.9 + 0.9^2 + ...). Dividing by the number of tournaments, as first suggested, would sink a team that keeps doing equally well. **(call)**
- Rating in one tournament, out of 100. **(call)** Up to 60 for final place (champion 60, last 0, evenly in between), 30 for the share of matches won (a tie or draw is half, no results aren't counted), and 10 for run rate against the other teams, by rank.
- Teams knocked out in the same round share their places. A team that withdraws after half its matches finishes last. One that leaves earlier has its results voided and gets no rating, as if it had sat out. **(call)**
- Sitting out never changes a rating: tournaments a team missed are skipped. After missing 3 in a row it is listed below the numbered teams, with its rating kept, until it plays again. **(call)**
- T10, T20, 40 Over and Test each have a ranking made from their own tournaments. The overall ranking uses the same formula on all of them, counting each format equally. **(call)**
- When a tournament ends, the winner's card is followed by that format's ranking and the overall one.
- Only finished tournaments count, and a corrected result updates the ranking.

## Starter teams

The server's 11 teams are added with drawn logos when the bot is first set up. Their initials (KK, CC, BAB...) also find them, so the first tournament's short names join up with them.

## Control panel

A website on a free Cloudflare address, for organizers only.

- Sign in with Discord. Access is checked against the server's organizer role on each visit and each change, so removing the role removes access.
- Everything an organizer can do with commands: create and customize tournaments, add teams and images, draw seeds one at a time, generate fixtures, enter and correct scores, settle disputes and level teams, reroll conditions, edit the grounds and pitch lists, and import a tournament.
- Shows tables, brackets, trophy cabinets and the edit history. Changes made there are recorded in the same history with the organizer's name, and are posted to Discord like any other. **(call)**
- Exports the whole tournament as one image, drawn in the organizer's own browser, so it uses none of the daily allowance.
- Works on a phone, in the Night stadium look.
- Participants keep using Discord. They have no access to the panel. **(call)**

## What people see

These sketches show content, not appearance.

    Winter Cup: Round 1
      India (@Ali)      v  Pakistan (@Zed)
      Australia (@Sam)  v  England (@Joe)

    Winter Cup: Table
      #  Team        P  W  L  T  NR  Pts  NRR
      1  India       3  3  0  0  0    6  +1.240
      2  Australia   3  2  1  0  0    4  +0.315

- `/table show`, `/fixtures view`, `/bracket` and `/matches mine` work for everyone.
- Long tables and fixture lists are split into pages. Team and match pickers search as you type, because Discord shows at most 25 choices.
- The organizer chooses one channel for tournament posts.

## Permissions

Setup, participant swaps and overrides need the chosen organizer role or Discord's Manage Server permission. **(call)**

## Build notes

- TypeScript on Cloudflare Workers, with D1 for data. Discord sends commands and button presses to the Worker over the web, so no program has to stay connected.
- Free limits that shape the build: 10 ms of processing per request (waiting doesn't count), 100,000 requests a day, 5 scheduled jobs, and in D1 5 million rows read and 100,000 written a day with 5 GB of storage.
- Images live in D1, not R2, because it is not confirmed that R2 works without a payment card. The panel accepts images up to 8 MB and shrinks them before sending. Images sent through Discord can be up to 1 MB. **(call)**
- The scheduling, scoring and standings rules are kept separate from Discord and Cloudflare so they can be tested alone.
- Each change is saved in one step, so two people pressing a button together cannot count it twice.
- Every request from Discord is checked against Discord's signature.
- Secrets are entered by the organizer and stored as Cloudflare secrets, never in the project's files.
- D1 can be exported to a file as a backup; the README says how.
- Tests cover every structure with every team count from its minimum to 16, byes, net run rate including all-out innings, both points systems and tie-breaks, result corrections, every setting at its limits, and trophies being awarded, moved after a correction, and kept through renames and merges.

## Left to the builder

Exact wording, colours, file layout and command option names.
