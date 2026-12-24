-- Preserve screen groupings as they were when the author invited the reader.
ALTER TABLE reading ADD COLUMN performance jsonb;
