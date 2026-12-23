-- post_problem is the channel the bot last failed to post in, until an organizer has been told.
CREATE TABLE guilds (id TEXT PRIMARY KEY, organizer_role TEXT, channel TEXT, options TEXT, post_problem TEXT);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
-- Image ids are random, because anyone with an image's address can see it.
CREATE TABLE images (id INTEGER PRIMARY KEY, guild TEXT NOT NULL, type TEXT NOT NULL, bytes BLOB NOT NULL);
CREATE TABLE teams (id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, name TEXT NOT NULL, key TEXT NOT NULL, image INTEGER, owner_id TEXT, owner_name TEXT, UNIQUE (guild, key));
CREATE TABLE team_aliases (guild TEXT NOT NULL, key TEXT NOT NULL, team_id INTEGER NOT NULL, PRIMARY KEY (guild, key));
CREATE TABLE tournaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, name TEXT NOT NULL, format TEXT NOT NULL, structure TEXT NOT NULL,
  settings TEXT NOT NULL, team_count INTEGER, status TEXT NOT NULL DEFAULT 'setup', archived INTEGER NOT NULL DEFAULT 0,
  image INTEGER, orders TEXT NOT NULL DEFAULT '[]', planned TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX tournaments_guild ON tournaments (guild, status);
CREATE TRIGGER tournaments_keep_finished BEFORE DELETE ON tournaments WHEN old.status = 'finished' BEGIN SELECT RAISE(ABORT, 'finished tournaments are kept'); END;
-- Each change inserts the next version. Two changes made from the same version clash here, and one is retried.
CREATE TABLE versions (tournament_id INTEGER NOT NULL, version INTEGER NOT NULL, PRIMARY KEY (tournament_id, version)) WITHOUT ROWID;
CREATE TABLE pool (tournament_id INTEGER NOT NULL, team_id INTEGER NOT NULL, player_id TEXT, player_name TEXT, PRIMARY KEY (tournament_id, team_id)) WITHOUT ROWID;
CREATE UNIQUE INDEX pool_player ON pool (tournament_id, player_id) WHERE player_id IS NOT NULL;
CREATE INDEX pool_team ON pool (team_id);
CREATE TABLE seeds (tournament_id INTEGER NOT NULL, seed INTEGER NOT NULL, team_id INTEGER, group_no INTEGER, withdrawn TEXT, PRIMARY KEY (tournament_id, seed)) WITHOUT ROWID;
CREATE UNIQUE INDEX seeds_team ON seeds (tournament_id, team_id) WHERE team_id IS NOT NULL;
CREATE TABLE matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tournament_id INTEGER NOT NULL, stage TEXT NOT NULL, group_no INTEGER, round INTEGER NOT NULL,
  slot INTEGER NOT NULL, home INTEGER NOT NULL, away INTEGER, conditions TEXT, result TEXT);
CREATE UNIQUE INDEX matches_place ON matches (tournament_id, stage, round, ifnull(group_no, -1), slot);
CREATE TABLE submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tournament_id INTEGER NOT NULL, match_id INTEGER NOT NULL, result TEXT NOT NULL,
  by_id TEXT NOT NULL, by_name TEXT NOT NULL, side TEXT, at INTEGER NOT NULL, status TEXT NOT NULL);
CREATE INDEX submissions_open ON submissions (status, at);
CREATE INDEX submissions_tournament ON submissions (tournament_id, status);
CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, tournament_id INTEGER, match_id INTEGER, label TEXT, at INTEGER NOT NULL,
  by_id TEXT NOT NULL, by_name TEXT NOT NULL, what TEXT NOT NULL, before TEXT, after TEXT);
CREATE INDEX history_tournament ON history (tournament_id, id);
CREATE INDEX history_match ON history (match_id, id);
CREATE TRIGGER history_no_update BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT, 'history is permanent'); END;
CREATE TRIGGER history_no_delete BEFORE DELETE ON history BEGIN SELECT RAISE(ABORT, 'history is permanent'); END;
CREATE TABLE trophies (
  tournament_id INTEGER PRIMARY KEY, guild TEXT NOT NULL, team_id INTEGER NOT NULL, player_name TEXT,
  runner_up_id INTEGER, runner_up_player TEXT, won_at INTEGER NOT NULL);
CREATE INDEX trophies_team ON trophies (team_id);
-- Each team's rating out of 100 in a finished tournament, for the ranking across tournaments.
CREATE TABLE ratings (tournament_id INTEGER NOT NULL, seed INTEGER NOT NULL, rating REAL NOT NULL, PRIMARY KEY (tournament_id, seed)) WITHOUT ROWID;
CREATE TABLE card_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, channel TEXT NOT NULL, view TEXT NOT NULL, style TEXT NOT NULL, message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting', errors INTEGER NOT NULL DEFAULT 0, waits INTEGER NOT NULL DEFAULT 0, posts INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER);
CREATE INDEX card_jobs_status ON card_jobs (status, id);
-- One row: when the hosted browser was last used, and until when its daily allowance is used up.
CREATE TABLE browser (id INTEGER PRIMARY KEY CHECK (id = 1), last_at INTEGER NOT NULL, out_until INTEGER NOT NULL);
INSERT INTO browser VALUES (1, 0, 0);
CREATE TABLE notices (submission_id INTEGER NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (submission_id, kind)) WITHOUT ROWID;
