# Night Watchman

Night Watchman is a Discord bot and control panel that run Cricket 26 tournaments: seeds, fixtures, venues and pitches, scores, net run rate, knockouts, trophies and rankings. It runs on Cloudflare's free plan and needs no payment card.

## Set it up

You need a free Cloudflare account, a Discord account that can manage your server, and [Node.js](https://nodejs.org) on your computer. Run the commands in this folder.

### 1. Create the Discord app

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and press **New Application**. Name it Night Watchman, and upload `brand/night-watchman.png` as its icon. The banner on the **Bot** page is `brand/night-watchman-banner.png`.
2. On **General Information**, copy the **Application ID** and **Public Key** into `DISCORD_APP_ID` and `DISCORD_PUBLIC_KEY` in `wrangler.jsonc`. These two aren't secret.
3. On the **Installation** page, set **Install Link** to **None** and save. Then on the **Bot** page, turn **Public Bot** off, so only you can add it to a server.
4. You need two secrets in step 3. Never share them or save them in a file here.
   - **Bot** page, **Reset Token**: the bot's token.
   - **OAuth2** page, **Reset Secret**: the client secret, used to sign in to the control panel.

### 2. Put it online

```bash
npm install
npx wrangler login
npx wrangler d1 create cricket26
npx wrangler d1 migrations apply cricket26 --remote
npx wrangler deploy
```

After `d1 create`, copy the `database_id` it shows into `d1_databases` in `wrangler.jsonc`. If it offers to add it for you, keep the binding name `DB`.

The last command shows the bot's address, like `https://night-watchman.yourname.workers.dev`. Put it in `SITE_URL` in `wrangler.jsonc`, without a slash at the end, and run `npx wrangler deploy` again.

### 3. Enter the secrets

Each command asks for the value. Nothing appears while you paste.

```bash
npx wrangler secret put DISCORD_TOKEN
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put OWNER_PASSCODE   # optional: lets you into the control panel without Discord, at least 8 characters
```

### 4. Connect Discord to it

Back in the Developer Portal, with your own address in place of the example:

1. **OAuth2** page, **Redirects**: add `https://night-watchman.yourname.workers.dev/callback` and save.
2. **General Information**, **Interactions Endpoint URL**: enter `https://night-watchman.yourname.workers.dev/interactions` and save. Discord checks it straight away, so do this after step 2.

### 5. Invite it

Open this link with your Application ID in it, and choose your server:

`https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=52224`

It asks to view channels, send messages, embed links and attach files. The commands appear within a couple of minutes.

In your server, run `/setup` and choose the tournament channel and the organizer role. If the channel is private, let the bot into it first. Then open **Server Settings**, **Roles**, the organizer role, and turn on **Allow anyone to @mention this role**. Without it, the bot's calls for an organizer appear but notify nobody. `/help` lists what to do next.

The control panel is at the bot's address.

## Everyday use

- **Order of things:** create a tournament, add teams, make the fixtures, then draw the seeds one at a time. Until the first score, you can still change the rules, which remakes the fixtures.
- **Owners:** set a team's owner once. Later tournaments fill them in.
- **Scores:** `180/5 (20)`, `150 all out (18.3)`, or `412, 240/6d` for a Test. Enter each side's innings in order; the bot works out a follow-on by itself. A player's score waits for the opponent to confirm it. An organizer's counts straight away.
- **Trophies:** each match format has its own, and you can pick the IPLxPSL or World Cup edition instead. The season goes on its plate. Choose both when creating a tournament, or change them at any time, even after it has finished, on its Settings page or with `/tournament settings`. Without a season, the plate shows only the format or edition.
- **Mistakes:** correct or remove any result. The history keeps every version.

- **Channels:** `/channels` gives fixtures, results, tables, the hall of fame and bot updates their own channels. Anything not set uses the channel from `/setup`. The control panel's Discord page does the same.
- **Scores from Stumps:** every minute the bot looks at the club's latest 20 matches in the Stumps app and records finished ones in the running tournament of the same name. It never changes a score someone entered, leaves Tests alone, and asks the organizers about anything unclear, once. If Stumps is down or limits requests, nothing changes here, the next check tries again, and the organizers are told after an hour. When a game starts there, it posts the fixture, pings both players and keeps that post's score up to date. A score the scorer fixes later is fixed here too, unless someone changed it by hand. Every game in the club's list is also kept in `stumps_games`, with its scorecard, and games followed live have their balls in `stumps_overs`.
- **Ranked and non-ranked:** only ranked tournaments count for trophies, rankings and ranked statistics. Overall statistics add non-ranked tournaments and every finished game in Stumps whose tournament isn't one here. The owner can say on the Statistics page that a tournament in Stumps is one here under another name. Set `STUMPS_CLUB` and `STUMPS_GUILD` in `wrangler.jsonc` and the key with `npx wrangler secret put STUMPS_KEY`.
- **Bot updates:** each update people will notice is announced once, in the main channel or the one set for updates. Its words are in `src/discord/releases.ts`: add a note there with the update. An update without a note posts nothing.
- **Announcements:** the owner can post a message as the bot from the control panel's Discord page. To notify @everyone, the bot needs the Mention Everyone permission.
- **Players:** `/team list` shows every team, its player and whether their Discord is linked.
- **Cabinets:** `/cabinet player` shows someone's trophies, or your own if you name nobody. `/cabinet team` does the same for a team, and `/cabinet all` lists everyone. A player is found by the team they are linked to, or by name if nobody is linked yet.
- **Looking things up:** fixtures, tables, brackets, cabinets, rankings, statistics and history are open to everyone in the server.
- **Statistics:** `/stats` posts the one you pick: highest scores, lowest scores, average totals batting first and second, or how often each team wins chasing and defending. The Statistics page shows them all. Choose a tournament, a match format or everything.

## Add a past tournament

Write it as text, then use **Add a past tournament** in the control panel, or `/tournament past` with a text file. It is checked and shown first. Nothing is saved until you add it, and nothing is posted to Discord. The trophy, the rankings and the statistics use the real finish date.

```text
Tournament: Winter Cup
Format: T20
Season: 1
Structure: Round robin, then playoffs
Playoff teams: 2
Tied league matches: Super Over decides
Started: 2023-12-01
Finished: 2023-12-20

Teams
AA | Team One | Its owner
BB | Team Two | Its owner
CC | Team Three | Its owner
DD | Team Four

League
1 | AA 150/7 (20) | BB 120/10 (18.3)
2 | CC 99/10 (15) | AA 100/2 (11.4)
3 | BB 140/6 (20) | CC 140/9 (20) | SO CC
4 | DD 110/9 (20) | AA 111/3 (15.2)
5 | CC 160/7 (20) | DD 130/10 (19)
6 | BB 145/8 (20) | DD 120/9 (20)

Playoffs
7 | AA 180/4 (20) | CC 150/8 (20)
```

- **Format** is T10, T20, 40 Over or Test. **Structure** is Round robin; Round robin, then playoffs; Two round robins, then playoffs; Groups, then knockouts; or Knockout.
- **Season** is the number on the trophy, 1 to 99. **Trophy** is the format's own unless you write `Trophy: IPLxPSL edition` or `Trophy: World Cup edition`. Both can be left out, and no season is ever guessed.
- Add any other rule with the words of the Settings page, like `Teams meet: Twice`, `Matches per team: 6` (when opponents were drawn at random instead of everyone meeting), `Playoff style: Step by step`, `Playoff style: Five teams (Qualifiers and Eliminators)`, `Final: Best of 3` or `Points: win 2, tie 1, no result 1`. Rules you leave out are the usual ones.
- **Teams:** short name, full name, owner. Leave the owner out if you don't know. A team that already has an owner here keeps them.
- **Results:** a number, then the side that batted first, then the other. For groups, put the letter first: `1 | A | AA 412/10 & 200/5d | BB 300/10 & 250/10`. Use the headings `Qualifier` and `Second stage` for two round robins.
- **At the end of a result**, if needed:

| Write | When |
| --- | --- |
| `SO AA` | AA won the Super Over |
| `DLS AA by 23 runs` or `SHORTENED AA` | A shortened match AA won. It is left out of net run rate |
| `AS TOLD` | The score is right but breaks the usual rules, like an innings that ended early |
| `F/O`, `DRAW`, `TIE` | A Test's follow-on, draw or tie |
| `WON AA` | Only the winner is known: `5 | AA | BB | WON AA`. It counts as a win, and stays out of run rate and statistics |
| `WALKOVER AA`, `NO RESULT` | No scores: `5 | AA | BB | NO RESULT` |
| `NOT PLAYED`, `NOT FINISHED` | A league match that never happened, or was started and left. It isn't in the table and nobody gets points. `NO RESULT` counts as played, for the points you give a no result |
| `REPLACEMENT` | In IPL playoffs, when the winner of Qualifier 2 left: the side it beat plays the side that lost the Eliminator, and the winner goes to the final. List it after Qualifier 2 |
| `THROUGH AA` | After `NO RESULT` in a knockout: who went on |

- A side that was all out can go without its overs if nobody knows them: `AA 99/10` or `AA 99/10 (?)`.
- **Finished** can be rough: `before 2023-10-02`, `after 2023-10-02` or `between 2023-10-02 and 2023-11-05`. It is shown in those words. Leave out Started then.
- `Not in the table: CC` leaves out a team that had no match with a result, such as one whose matches were all abandoned. It stays in the list of teams, without a place or a rating, and its opponents keep their points.
- `Not counted: CC` is for a team that left and whose results were cancelled. Its league matches stay in view under their own heading, but count for nobody: not in the table, the statistics or the ratings.
- `Level teams: BB, AA` gives the order, best first, of teams that no tie-break splits. `Note: ...` keeps a remark with the tournament. Lines starting with `#` are ignored.
- If the playoffs didn't follow from the table, they are kept as they were played, with a note saying so.

### If only the champion is known

```text
Tournament: Old Cup
Format: T20
Season: 1
Finished: before 2023-09-11
Champion: AA

Teams
AA | Team One | Its owner
```

The team gets its title and trophy. The tournament is listed as having no scores, and changes no statistics, wins, losses or ratings. Leave out the Finished line if you have no idea when it was. If you know who came second, add them to Teams with a line like `Runner-up: BB`.

If you find the results later, add the whole tournament under the same name. It takes the place of this one, with the same page and logo. A wrong champion is put right the same way.

## Backups

This saves everything, images included, to one file on your computer:

```bash
npx wrangler d1 export cricket26 --remote --output=backup.sql
```

Keep it private: it holds members' names and Discord IDs. Cloudflare can also take the database back to any minute in the last 7 days with `npx wrangler d1 time-travel restore cricket26 --timestamp=<time>`.

## What happens at the free limits

| Limit | What you'll see |
| --- | --- |
| One picture every 10 seconds | Several cards arrive one after another |
| 10 minutes of picture drawing a day | Cards are posted as plain Discord cards until midnight UTC. At under 2 seconds each, that is several hundred pictures |
| 100,000 visits a day | The bot stops answering until midnight UTC. Its own once-a-minute check uses 1,440 |
| 500 MB of storage | New results are refused. Scores take almost nothing; images are capped at 1 MB each |

Nothing is ever charged: on the free plan, Cloudflare stops at a limit instead of billing.

## Updating it

After getting a new version of these files, back up first (above), then run these in order. The first one updates the database and keeps everything in it.

```bash
npm install
npx wrangler d1 migrations apply cricket26 --remote
npx wrangler deploy
```

## Changing it

`npm test` runs the checks, `npm run typecheck` checks the code, and `npm run deploy` puts a change online. Grounds and pitch options a new server starts with are in `game-options.json`. The design is in `docs/superpowers/specs/`.
