-- For a tournament played before it was added here: its real dates, who reached the playoffs, and notes on the record. Null for every other.
ALTER TABLE tournaments ADD COLUMN past TEXT;
