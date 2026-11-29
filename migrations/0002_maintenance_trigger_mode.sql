-- Additive migration: Add triggerMode to maintenance_plans
ALTER TABLE maintenance_plans ADD COLUMN triggerMode TEXT NOT NULL DEFAULT 'whichever_first' CHECK (triggerMode IN ('distance_only', 'time_only', 'whichever_first'));
