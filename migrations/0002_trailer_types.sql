-- Additive migration: add trailerType classification for trailer assets
ALTER TABLE vehicles ADD COLUMN trailerType TEXT DEFAULT 'travel' CHECK (trailerType IN ('travel', 'utility', 'flatbed', 'boat', 'cargo', 'other'));
