-- A tournament that has another name in Stumps. One that is neither linked nor called the same as one here is non-ranked.
CREATE TABLE stumps_links (name TEXT PRIMARY KEY, tournament INTEGER NOT NULL) WITHOUT ROWID;
INSERT INTO stumps_links SELECT 'T20 S9', id FROM tournaments WHERE name = 'The League, Season 9' LIMIT 1;
-- Karachi's name in Stumps.
INSERT OR IGNORE INTO team_aliases (guild, key, team_id) SELECT guild, 'karachi krazy kualas', id FROM teams WHERE key = 'karachi karazies';
