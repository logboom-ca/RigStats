-- RigStats additive migration: Track estimated odometer readings when actual odometer was missed
ALTER TABLE expenses ADD COLUMN odometerEstimated INTEGER NOT NULL DEFAULT 0 CHECK (odometerEstimated IN (0, 1));
