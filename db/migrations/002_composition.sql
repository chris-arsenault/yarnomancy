-- Story and audience plans travel with a revision, independently of placements.
CREATE TABLE IF NOT EXISTS plan_page (
 revision bigint REFERENCES revision, page text, version bigint,
 PRIMARY KEY(revision,page), FOREIGN KEY(version,page) REFERENCES page
);
ALTER TABLE part ADD COLUMN IF NOT EXISTS destination text NOT NULL DEFAULT '';
ALTER TABLE part ADD COLUMN IF NOT EXISTS passages text[] NOT NULL DEFAULT '{}';
ALTER TABLE part ADD COLUMN IF NOT EXISTS event text NOT NULL DEFAULT '';
ALTER TABLE part ADD COLUMN IF NOT EXISTS span int NOT NULL DEFAULT 0;
ALTER TABLE part ADD COLUMN IF NOT EXISTS height int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS balloon (
 version bigint, page text, part text, ordinal int, speaker text NOT NULL,
 body text NOT NULL, x int NOT NULL, y int NOT NULL,
 PRIMARY KEY(version,page,part,ordinal), FOREIGN KEY(version,page,part) REFERENCES part
);
INSERT INTO relation VALUES ('inspired by',NULL,NULL) ON CONFLICT DO NOTHING;
