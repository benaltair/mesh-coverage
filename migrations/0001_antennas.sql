-- One current correction per published repeater. No accounts or client identifiers.
CREATE TABLE IF NOT EXISTS antennas (
  station TEXT PRIMARY KEY CHECK(length(station)=16),
  metres INTEGER CHECK(metres IS NULL OR (typeof(metres)='integer' AND metres BETWEEN 1 AND 30)),
  lon REAL NOT NULL,
  lat REAL NOT NULL,
  changed INTEGER NOT NULL,
  day INTEGER NOT NULL,
  edits INTEGER NOT NULL CHECK(edits BETWEEN 1 AND 32)
) STRICT;
