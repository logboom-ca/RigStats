-- Additive migration: Vehicle & Trailer Specs & Quick-Reference Notes
-- Preserves all existing tables, rows, and indexes without resetting the database.

ALTER TABLE vehicles ADD COLUMN specsJson TEXT;
ALTER TABLE vehicles ADD COLUMN notes TEXT NOT NULL DEFAULT '';
