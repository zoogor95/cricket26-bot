-- Games seen in the Stumps app. summary is what its list last said, so a change shows. due means the scorecard needs fetching.
-- handled is the summary when the result was recorded here, and given the score that was. message is the Discord post that shows
-- the live score, shown what it says, and settled the summary it was finished with. balls says which innings have every ball.
CREATE TABLE stumps_games (
  id TEXT PRIMARY KEY, summary TEXT, tournament TEXT, title TEXT, status TEXT, played_at INTEGER,
  due INTEGER NOT NULL DEFAULT 1, tries INTEGER NOT NULL DEFAULT 0, card TEXT, fetched_at INTEGER, handled TEXT, given TEXT,
  channel TEXT, message TEXT, shown TEXT, settled TEXT, balls TEXT) WITHOUT ROWID;
CREATE INDEX stumps_games_due ON stumps_games (due, tries);
CREATE TABLE stumps_overs (game TEXT NOT NULL, innings INTEGER NOT NULL, over INTEGER NOT NULL, bowler TEXT, balls TEXT NOT NULL, PRIMARY KEY (game, innings, over)) WITHOUT ROWID;
