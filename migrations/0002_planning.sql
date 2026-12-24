-- Apply once to the existing antenna database. These additions leave
-- existing assumed and shared heights intact. Pins are [longitude, latitude].
ALTER TABLE antennas ADD COLUMN pin TEXT;
ALTER TABLE antennas ADD COLUMN receipt TEXT;
ALTER TABLE antennas ADD COLUMN prior TEXT;
CREATE TABLE IF NOT EXISTS publication (receipt TEXT PRIMARY KEY, actor TEXT NOT NULL, published INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS publication_by_actor ON publication(actor,published);
CREATE TABLE IF NOT EXISTS installation (singleton INTEGER PRIMARY KEY CHECK(singleton=1), salt TEXT NOT NULL) STRICT;
INSERT OR IGNORE INTO installation VALUES(1,hex(randomblob(32)));
