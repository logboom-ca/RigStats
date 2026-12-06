-- RigStats additive migration: Support draft/finish-later fuel entries and itemized expense split line items
ALTER TABLE expenses ADD COLUMN isDraft INTEGER NOT NULL DEFAULT 0 CHECK (isDraft IN (0, 1));
ALTER TABLE expenses ADD COLUMN lineItemsJson TEXT;
