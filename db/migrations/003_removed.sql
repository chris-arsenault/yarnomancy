-- Deleting a library entry writes a new version marked removed. Earlier versions
-- stay for history, frozen editions and lines that still name the entry.
ALTER TABLE page ADD COLUMN IF NOT EXISTS removed boolean NOT NULL DEFAULT false;
