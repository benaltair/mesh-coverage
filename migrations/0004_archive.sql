-- Single row per Pacific date. The scheduled refresh replaces today's row.
CREATE TABLE IF NOT EXISTS coverage_days (day INTEGER PRIMARY KEY, captured INTEGER NOT NULL, sites TEXT NOT NULL CHECK(json_valid(sites) AND json_type(sites)='array')) STRICT;
