-- Library entry fields and structured chronology on documents.
ALTER TABLE kind ADD COLUMN fields text[] NOT NULL DEFAULT '{}';
ALTER TABLE document ADD COLUMN time jsonb;
