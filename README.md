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
- **Mistakes:** correct or remove any result. The history keeps every version.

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

## Changing it

`npm test` runs the checks, `npm run typecheck` checks the code, and `npm run deploy` puts a change online. Grounds and pitch options a new server starts with are in `game-options.json`. The design is in `docs/superpowers/specs/`.
