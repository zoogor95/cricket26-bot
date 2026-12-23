# Cricket 26 Tournament Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A free, always-online Discord bot and organizer control panel that run Cricket 26 tournaments from seeds to trophy.

**Architecture:** One Cloudflare Worker answers Discord's web requests, serves the panel and runs a scheduled job each minute. `core/` holds pure rules; `services/` applies them to D1; `discord/` and `panel/` are thin layers over the same services. Cards are HTML turned into pictures by Cloudflare's hosted browser, with Discord embeds as the fallback.

**Tech Stack:** TypeScript, Cloudflare Workers, D1, Browser Run REST screenshots, static assets, Vitest with the Workers test pool, Wrangler. Pin exact versions at install.

**Spec:** `docs/superpowers/specs/2026-12-23-cricket26-tournament-bot-design.md`

## Global Constraints

- **Free plan only.** If any step asks for a payment card or a paid plan, stop and tell the user. No R2, no paid Workers features.
- 10 ms CPU per request; 50 outside requests per request; one browser picture every 10 seconds; 10 browser minutes a day.
- 2 to 16 teams; round robin + playoffs needs 4 or more, groups + knockouts needs 6 or more with at least 3 per group.
- Match formats: T10, T20, 40 Over, Test. No deadlines anywhere.
- Fixtures are generated with Seed 1, Seed 2...; seeds are drawn one at a time, at random, only on an organizer's action.
- Scores: only an organizer or the match's two participants. History rows are only ever inserted.
- `core/` imports nothing outside `core/`. Randomness comes from a passed `Rng = () => number`, backed by `crypto.getRandomValues` in production.
- Net run rate and ratios are compared as whole-number fractions; round only for display (3 decimals, signed).
- Grounds and pitch options come from `game-options.json`.
- Night stadium: background `#0B1524`, highlight `#C6F24E`.
- Secrets (`DISCORD_TOKEN`, `DISCORD_CLIENT_SECRET`, `BROWSER_API_TOKEN`, `SESSION_KEY`) are Cloudflare secrets the user enters. Never log or commit them.
- User text is escaped in HTML and cannot trigger mentions in Discord.

## Review Focus

- Score typed loosely (`180-5 (20)`, `180/5 20`, `150 all out 18.3`): accepted when unambiguous, otherwise a message showing the expected form. Pinned in Task 2.
- Two people confirming or editing at the same moment: counted once, and the second person sees the current state. Pinned in Task 7.
- Browser allowance used up or slow: the result is saved and a built-in card is posted, once. Pinned in Task 9.
- Bot cannot post in the tournament channel, or it was deleted: the organizer gets a clear message and the saved result stands. Pinned in Task 10.
- An organizer loses the role while signed in to the panel: their next change is refused. Pinned in Task 11.

## Files

    wrangler.jsonc  package.json  game-options.json  README.md  .gitignore
    migrations/0001_init.sql
    src/index.ts                fetch and scheduled entry points
    src/core/                   model.ts score.ts schedule.ts bracket.ts standings.ts settings.ts conditions.ts
    src/services/               store.ts setup.ts draw.ts results.ts cabinet.ts transfer.ts
    src/cards/                  views.ts html.ts embed.ts render.ts  fonts/
    src/discord/                verify.ts api.ts commands.ts handlers.ts register.ts
    src/panel/                  auth.ts routes.ts
    public/                     panel page, script and styles
    test/                       mirrors src

---

### Task 1: Prove a free card works on Cloudflare

**Files:** Create `package.json`, `wrangler.jsonc`, `.gitignore`, `src/index.ts`, `src/cards/render.ts`; Test `test/cards/render.test.ts`

**Interfaces (produces):** `renderPng(env, html: string, width: number, height: number): Promise<{ ok: true; png: ArrayBuffer } | { ok: false; reason: "rate" | "daily" | "error" }>`

- [ ] **Step 1:** `git init`, install the tools, commit the scaffold with `docs/` and `tournament-page/`.
- [ ] **Step 2:** Failing tests with a fake fetch: 200 gives the bytes; 429 for request rate gives `rate`; 429 for the daily limit gives `daily`; anything else, or no answer in 20 seconds, gives `error`.
- [ ] **Step 3:** Implement using the Browser Run REST screenshot endpoint. Read its current docs for the request and the two 429 forms.
- [ ] **Step 4:** The user creates a free Cloudflare account, runs `npx wrangler login` and enters a token limited to Browser Run. Ask before the first deploy. Render a result card and a 16-team table 5 times each; record seconds and browser time used per picture.
- [ ] **Step 5:** Decide: under 5 seconds of browser time per picture means 120 or more a day, so continue. Otherwise report the figures to the user before going on. If the account isn't ready, do Tasks 2 to 8 first.

### Task 2: Types and scores

**Files:** Create `src/core/model.ts`, `src/core/score.ts`; Test `test/core/score.test.ts`

**Interfaces (produces):**
- `Format = "T10" | "T20" | "FORTY" | "TEST"`; `oversOf(f): number | null`; `Structure = "RR" | "RR_PLAYOFFS" | "GROUPS_KO" | "KO"`; `Side = "home" | "away"`; `Outcome = Side | "tie" | "draw" | "none"`
- `Innings = { runs: number; wickets: number; balls: number | null; declared?: boolean }`
- `Score = { home: Innings[]; away: Innings[]; battedFirst: Side; followOn?: boolean }`
- `Result = { outcome: Outcome; score?: Score; walkover?: boolean; shortened?: boolean; superOver?: Side; through?: Side }`
- `class RuleError extends Error`: its message is shown to users as written
- `parseInnings(text, f): Innings`; `limitedResult(score, f, knockout, superOver?): Result`; `testResult(score, claimed): Result`; `shortenedResult(score, winner): Result`; `knockoutWinner(r): Side | null`; `margin(r): string`; `formatInnings(i): string`

- [ ] **Step 1:** Failing tests:

```ts
test.each(["180/5 (20)", "180-5 (20)", "180/5 20"])("reads %s", t =>
  expect(parseInnings(t, "T20")).toEqual({ runs: 180, wickets: 5, balls: 120 }));
test.each(["150 (18.3)", "150 all out 18.3", "150/10 (18.3)"])("all out: %s", t =>
  expect(parseInnings(t, "T20")).toEqual({ runs: 150, wickets: 10, balls: 111 }));
test("declared", () =>
  expect(parseInnings("402/6d", "TEST")).toEqual({ runs: 402, wickets: 6, balls: null, declared: true }));
test.each(["180/11 (20)", "180/5 (18.6)", "180/5 (20.1)", "180/5", "-4/2 (3)", "hello"])("rejects %s", t =>
  expect(() => parseInnings(t, "T20")).toThrow(RuleError));
```

  Also: 180 then 150 gives "by 30 runs" and 150 then 151/5 gives "by 5 wickets"; a T20 first innings of 95/4 (15) throws and mentions a shortened match; `shortenedResult` lets 120 beat 180; a tied knockout needs a Super Over winner; a Test win for the side with fewer runs throws; a Test tie needs equal totals and two innings each; an innings win is accepted; a drawn knockout Test goes to the first-innings leader, or `null` if level.
- [ ] **Step 2:** Run `npx vitest run test/core/score.test.ts`, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 3: Schedules and brackets

**Files:** Create `src/core/schedule.ts`, `src/core/bracket.ts`; Test alongside in `test/core/`

**Interfaces (produces):** `roundRobin(ids: number[], double: boolean): [number, number][][]`; `splitGroups(seeds: number[], count: number): number[][]` (snake order); `suggestGroups(n): number`; `Pairing = { slot: number; home: number; away: number | null }`; `firstRound(seeds: number[], groupOf?: Map<number, number>): Pairing[]`; `nextRound(winners: number[]): Pairing[]`

- [ ] **Step 1:** Failing tests for every n from 2 to 16: each pair meets once (twice, sides swapped, in a double); nobody plays twice in a round; 6, 8 and 16 teams give 15, 28 and 120 matches, and 16 gives 240 in a double; group sizes differ by at most one; byes go to the top seeds and only in round one; seeds 1 and 2 are in opposite halves; four seeds pair 1v4 and 2v3; two groups with two qualifiers give A1 v B2 and B1 v A2.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. For group avoidance, keep the higher seed of each pairing fixed and backtrack over the lower seeds, taking the first arrangement with the fewest same-group pairs. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 4: Tables

**Files:** Create `src/core/standings.ts`; Test `test/core/standings.test.ts`

**Interfaces (produces):** `Points = { win; tie; draw; noResult; loss }` (numbers); `defaultPoints(f): Points` (limited 2/1/0/1/0; Test 12/6/4/4/0); `Played = { home: number; away: number; result: Result }`; `Row = { team; played; won; lost; tied; drawn; noResult; points; nrr: number; ratio: number; level: boolean }`; `table(teams, played: Played[], f, points, manualOrder?: number[]): Row[]`; `rankAcrossGroups(rows: Row[], f): Row[]`

- [ ] **Step 1:** Failing tests: 180/5 (20) v 150 all out (18.3) gives +1.5 and -1.5; a chase of 151/3 in 15 uses 15 overs; walkovers, no results and shortened matches give points and leave NRR alone; limited order is NRR, wins, head-to-head (only for exactly two level teams), manual order, else `level`; Test order is wins, ratio, head-to-head, manual order; zero wickets counts as 1 in the ratio; group ranking uses points per match; a 16-team double table takes under 3 ms.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 5: Settings and conditions

**Files:** Create `src/core/settings.ts`, `src/core/conditions.ts`; Test alongside

**Interfaces (produces):**
- `Settings` with defaults `double=false, playoffTeams=4, groupCount=null, qualifiers=2, randomDraw=true, thirdPlace=false, points, opponentConfirms=true, unconfirmedHours=24, autoConfirm=false, broadcastResults=false, conditions=true, regions=[], noSmall=false, conditionsLocked=false`; `validate(s, structure, f, teamCount): void`; `changedLocks(a, b): Set<"fixtures" | "points">`
- `Options` (shape of `game-options.json`); `Conditions = { venue; pitch; age; cracks; hardness }`; `generate(o: Options, rng, filter: { regions: string[]; noSmall: boolean }, used?: string[], venue?: string): Conditions`

- [ ] **Step 1:** Failing tests: each limit in the spec's settings table accepts its ends and rejects one past them; 8 playoff teams with 6 teams throws; a win must be worth the most; the options file has 70 different grounds; no ground repeats until all are used; a requested ground is kept; England only never gives another country; leaving out smaller grounds never gives a marked one; a filter with no grounds throws; over 5,000 draws dusty is commoner in India than England and every pitch type appears in both; an unknown country uses even weights.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement with weight 3 for favoured pitches and 1 otherwise; reuse the country list from `tournament-page/index.html`. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 6: Storage, setup and the draw

**Files:** Create `migrations/0001_init.sql`, `src/services/store.ts`, `setup.ts`, `draw.ts`; Test `test/services/setup.test.ts`, `draw.test.ts`

**Interfaces (produces):**
- Tables: `guilds`, `teams`, `team_aliases`, `images`, `tournaments`, `versions` (primary key `tournament_id, version`), `seeds`, `pool`, `matches`, `submissions`, `history`, `trophies`, `card_jobs`, `notices` (unique `submission_id, kind`). Triggers reject UPDATE and DELETE on `history`.
- `Actor = { id: string; name: string; organizer: boolean }`
- `change<T>(db, tournamentId, fn: (state) => { statements; value: T }): Promise<T>`: loads the tournament, then commits every statement in one D1 `batch` that also inserts the next `versions` row. A clash fails the whole batch; reload and retry up to 3 times.
- `createTournament`, `copyTournament`, `cancelTournament`, `archiveTournament`, `updateSettings`, `addTeams(db, tid, names, actor)`, `assign(db, tid, teamId, userId, actor)`, `renameTeam`, `mergeTeams`, `withdrawTeam`, `setImage`
- `generateFixtures(db, tid, actor, rng)`; `drawNext(db, tid, actor, rng): Promise<{ seed: number; teamId: number }>`; `resetDraw(db, tid, actor)`

- [ ] **Step 1:** Failing tests: `"India, australia ,  India"` creates two teams; a later tournament reuses a team and its image; a 17th team and a second team for one participant throw; a merge keeps results and trophies and is refused if both played one tournament; one server cannot read another's data; history rejects UPDATE and DELETE. Fixtures generate with seeds only; `drawNext` fills the lowest empty seed, each undrawn team is equally likely over 6,000 draws, and it throws when none are left; reset is refused after a result; two draws at once fill two different seeds.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 7: Results and progression

**Files:** Create `src/services/results.ts`, `transfer.ts`; Test `test/services/results.test.ts`, `transfer.test.ts`

**Interfaces (produces):** `submit(db, matchId, result, actor): Promise<{ status: "recorded" | "pending"; events: Event[] }>`; `confirm`, `dispute` (by submission id); `voidResult`, `decide(db, matchId, side, actor)`, `settleOrder(db, tid, teamIds, actor)`, `setConditions`, `reroll(db, matchId | "all", ...)`, all refused while `conditionsLocked`; `importTournament(db, guildId, data, members, actor)`; `Event = { type: "round" | "table" | "won" | "needsOrganizer"; ... }`

- [ ] **Step 1:** Failing tests:
  - All four structures play to a champion for every valid team count up to 16 with random valid results, in random order within a stage.
  - Scoring a match with an undrawn seed throws.
  - A participant's entry stays pending; the opponent confirms; the submitter cannot; an outsider cannot enter; two confirmations at once count once. With confirmation switched off, it counts straight away.
  - An organizer entering their own match is pending; their later override counts and is labelled in history.
  - After a participant swap, only the new one can act.
  - An edit keeps the old result until confirmed, and history holds both.
  - A correction that changes who qualified or advanced redraws the next stage, or is refused if that stage has a result.
  - Three level teams block the next stage until `settleOrder`.
  - Withdrawing with 3 of 7 played excludes that team's results; with 4 of 7 the other 3 become walkovers; in a knockout the opponent advances.
  - Importing a page export with 5 of 9 played keeps every fixture, condition, score and history entry, gives the same tables, and can be finished; a bad or repeated import saves nothing.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement through `change`. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 8: Trophy cabinet

**Files:** Create `src/services/cabinet.ts`; Test `test/services/cabinet.test.ts`

**Interfaces (produces):** `trophyStatements(state, champion, runnerUp, now)` used by Task 7's completion step; `cabinet(db, teamId): Promise<Cabinet>`; `ranking(db, guildId): Promise<Cabinet[]>`

- [ ] **Step 1:** Failing tests: a cabinet exists from a team's first drawn seed, even when empty; the trophy names the participant at the time; correcting the final moves it and logs the move; a cancelled tournament awards nothing; a finished one can be archived but not deleted; renames and merges keep trophies; ranking is by titles, then runner-up finishes.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 9: Cards

**Files:** Create `src/cards/views.ts`, `html.ts`, `embed.ts`, `fonts/`; Modify `render.ts`; Test `test/cards/`

**Interfaces (produces):** view types `Announcement`, `Fixtures`, `DrawView`, `ResultView`, `TableView`, `BracketView`, `Winner`, `CabinetView`, `ConditionsView`; `toHtml(view, style: "night" | "broadcast"): { html: string; width: number; height: number; alt: string }[]`; `toEmbeds(view): object[]`; `queueCard(db, channelId, view, style)`; `runCardJobs(env, now)`

- [ ] **Step 1:** Failing tests: every view gives HTML and embeds holding the same names and scores; 16 teams appear exactly once; `<script>` in a team name is escaped; a picture is not requested within 10 seconds of the last; `rate` waits and tries again; `daily` or two errors posts embeds; a job is posted once even if two runs overlap; embeds stay within Discord's size limits.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. Fonts are Barlow and Barlow Condensed (Open Font License), embedded in the HTML so nothing outside is loaded; ask before downloading them. **Step 4:** Run, expect PASS. Render one of each card, look at every one, fix what looks wrong, and send the user the set for approval. **Step 5:** Commit.

### Task 9b: Running ranking

Added 2026-12-23 at the organizer's request; the spec's "Running ranking" section is the rule. Blocked on its two open questions. Needs a service beside `cabinet.ts`, a ranking card, and a place in Tasks 10 and 11. Tests: the weights for 1, 2 and 3 tournaments; a corrected result changes the ranking; servers stay separate.

### Task 10: Discord

**Files:** Create `src/discord/*`; Modify `src/index.ts`; Test `test/discord/`

**Interfaces (produces):** `verify(request, publicKey): Promise<boolean>`; `handle(interaction, env, ctx): Promise<Response>`; `isOrganizer(member, guild): boolean`

Commands as in the spec. Organizer: `/setup`, `/tournament`, `/team`, `/fixtures generate`, `/draw next|reset`, `/table settle`, `/result void|walkover|noresult|shortened|decide`, `/conditions reroll|reroll-all|lock|set|options`. Organizer or participant: `/result submit|edit`. Everyone: `/table show`, `/fixtures view`, `/bracket`, `/matches mine`, `/result history`, `/cabinet team|all`, `/conditions generate`.

- [ ] **Step 1:** Failing tests: a bad signature gets 401; Discord's PING is answered; organizer commands refuse others; a `RuleError` becomes a private reply; pickers return at most 25 choices; names cannot trigger `@everyone`; a 403 or 404 when posting leaves the result saved and tells the organizer; an unconfirmed result is flagged or auto-confirmed once, 24 hours after entry; a disputed one never auto-confirms.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. Answer within 3 seconds and finish slower work with `ctx.waitUntil`. Score entry is a pop-up form with at most 5 fields: two innings labelled "Batted first" and "Batted second" for limited overs, then buttons if a Super Over winner is needed; four innings in batting order plus the outcome for Tests. Button ids carry the submission id. The scheduled job runs unconfirmed results and `runCardJobs`. **Step 4:** Run, expect PASS. **Step 5:** Commit.

### Task 11: Control panel

**Files:** Create `src/panel/auth.ts`, `routes.ts`, `public/`; Test `test/panel/`

**Interfaces (produces):** `/login`, `/callback`, `/logout`; JSON routes under `/api/guilds/:guild/` that call the same services as Task 10

- [ ] **Step 1:** Failing tests: sign-in rejects a wrong `state`; a changed or expired session cookie is refused; a member without the organizer role is refused, including after losing it mid-session; one server's organizer cannot reach another's; a change from another site is refused; a panel change appears in history and queues a card; images are checked by content, not file name.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement with Discord sign-in asking only for `identify`, a signed HttpOnly SameSite cookie, and the role read from Discord with the bot's token. Base the look, score form, draw and image export on `tournament-page/index.html`. **Step 4:** Run, expect PASS. **Step 5:** Check every screen at phone and desktop width in a browser. Commit.

### Task 12: README and live trial

**Files:** Create `README.md`

- [ ] **Step 1:** Write the README: creating the Discord app, entering secrets, deploying, inviting the bot, exporting a backup, and what happens at each free limit.
- [ ] **Step 2:** Run the whole suite, expect PASS. Ask before deploying.
- [ ] **Step 3:** With the user, in a test server: import the current tournament from the page, compare its tables, then run a 4-team T20 round robin with playoffs from seeds to trophy, using both Discord and the panel. Check processing time per request in Cloudflare's dashboard stays under 10 ms.
- [ ] **Step 4:** Commit.
