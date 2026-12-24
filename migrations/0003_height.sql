-- Keep the original 1–30 m column for existing reports and their undo window.
-- New writes clear that column in the same statement that sets height_m.
ALTER TABLE antennas ADD COLUMN height_m INTEGER CHECK(height_m IS NULL OR (typeof(height_m)='integer' AND height_m BETWEEN 1 AND 100 AND metres IS NULL));
