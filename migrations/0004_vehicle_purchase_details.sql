-- RigStats Incremental Migration 0004
-- 1. Adds optional vehicle purchase & ownership metadata columns to vehicles.
-- 2. Adds explicit user override columns (overrideNextDueOdometer, overrideNextDueDate) to maintenance_plans.
--
-- Apply remotely with:
--   npx wrangler d1 migrations apply rigstats-db --remote

ALTER TABLE vehicles ADD COLUMN purchaseDate TEXT;
ALTER TABLE vehicles ADD COLUMN purchasePrice REAL;
ALTER TABLE vehicles ADD COLUMN purchaseCurrency TEXT DEFAULT 'CAD';
ALTER TABLE vehicles ADD COLUMN purchaseDealer TEXT;
ALTER TABLE vehicles ADD COLUMN vin TEXT;
ALTER TABLE vehicles ADD COLUMN licensePlate TEXT;

ALTER TABLE maintenance_plans ADD COLUMN overrideNextDueOdometer INTEGER;
ALTER TABLE maintenance_plans ADD COLUMN overrideNextDueDate TEXT;
