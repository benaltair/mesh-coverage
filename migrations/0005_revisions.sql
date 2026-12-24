-- Each row describes the public correction AFTER a change. Keep this journal
-- separate from the one-hour publication ledger and its temporary credentials.
CREATE TABLE IF NOT EXISTS antenna_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  station TEXT NOT NULL CHECK(length(station)=16),
  metres INTEGER CHECK(metres IS NULL OR metres BETWEEN 1 AND 100),
  lon REAL NOT NULL,
  lat REAL NOT NULL,
  changed INTEGER NOT NULL,
  pin TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('baseline','publish','undo','restore','delete'))
) STRICT;
-- statement
CREATE INDEX IF NOT EXISTS revisions_by_station ON antenna_revisions(station,id);
-- statement
-- The baseline uses the report's original timestamp. Reapplying the migration
-- never turns a later correction into another baseline.
INSERT INTO antenna_revisions(station,metres,lon,lat,changed,pin,kind)
SELECT station,COALESCE(height_m,metres),lon,lat,changed,pin,'baseline'
FROM antennas AS a
WHERE NOT EXISTS (SELECT 1 FROM antenna_revisions AS r WHERE r.station=a.station);
-- statement
-- A trusted restore uses prior='restore' and a NULL receipt. The marker is
-- cleared before the statement commits and never becomes an undo credential.
CREATE TRIGGER IF NOT EXISTS antenna_revision_insert
AFTER INSERT ON antennas
BEGIN
  INSERT INTO antenna_revisions(station,metres,lon,lat,changed,pin,kind)
  VALUES(NEW.station,COALESCE(NEW.height_m,NEW.metres),NEW.lon,NEW.lat,NEW.changed,NEW.pin,
    CASE WHEN NEW.prior='restore' THEN 'restore' ELSE 'publish' END);
  UPDATE antennas SET prior=NULL,receipt=NULL WHERE NEW.prior='restore' AND station=NEW.station;
END;
-- statement
-- Expiring undo credentials and updating rate counters cannot trigger this.
CREATE TRIGGER IF NOT EXISTS antenna_revision_update
AFTER UPDATE OF changed,metres,height_m,lon,lat,pin ON antennas
WHEN NEW.changed<>OLD.changed OR NEW.lon<>OLD.lon OR NEW.lat<>OLD.lat OR NEW.pin IS NOT OLD.pin
  OR COALESCE(NEW.height_m,NEW.metres) IS NOT COALESCE(OLD.height_m,OLD.metres)
BEGIN
  INSERT INTO antenna_revisions(station,metres,lon,lat,changed,pin,kind)
  VALUES(NEW.station,COALESCE(NEW.height_m,NEW.metres),NEW.lon,NEW.lat,NEW.changed,NEW.pin,
    CASE WHEN NEW.prior='restore' THEN 'restore'
         WHEN OLD.receipt IS NOT NULL AND NEW.receipt IS NULL THEN 'undo'
         ELSE 'publish' END);
  UPDATE antennas SET prior=NULL,receipt=NULL WHERE NEW.prior='restore' AND station=NEW.station;
END;
-- statement
-- A tombstone preserves the event without claiming a deleted report is active.
CREATE TRIGGER IF NOT EXISTS antenna_revision_delete
AFTER DELETE ON antennas
BEGIN
  INSERT INTO antenna_revisions(station,metres,lon,lat,changed,pin,kind)
  VALUES(OLD.station,NULL,OLD.lon,OLD.lat,
    MAX(OLD.changed+1,CAST(ROUND((julianday('now')-2440587.5)*86400000) AS INTEGER)),NULL,'delete');
END;
