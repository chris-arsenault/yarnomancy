CREATE TABLE IF NOT EXISTS product (
 id text PRIMARY KEY, title text NOT NULL, context text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS edition (
 id text PRIMARY KEY, product text NOT NULL REFERENCES product,
 name text NOT NULL, frozen boolean NOT NULL, head bigint NOT NULL DEFAULT 0,
 UNIQUE(product,name)
);
CREATE TABLE IF NOT EXISTS revision (
 id bigserial PRIMARY KEY, edition text REFERENCES edition, basis bigint REFERENCES revision,
 author text NOT NULL, summary text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS asset (
 id text PRIMARY KEY, mime text NOT NULL, bytes bytea, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS kind (name text PRIMARY KEY);
INSERT INTO kind VALUES ('Character'),('Place'),('Group'),('Event'),('Object'),('Lore'),('Technology'),('Visual reference'),('Writing guide') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS relation (name text PRIMARY KEY, source text REFERENCES kind, target text REFERENCES kind);
INSERT INTO relation VALUES ('lives in','Character','Place'),('member of','Character','Group'),('appears in',NULL,NULL),('part of',NULL,NULL),('knows','Character','Character'),('depicts',NULL,NULL) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS page (
 version bigint REFERENCES revision, id text NOT NULL, kind text NOT NULL, title text NOT NULL,
 synopsis text NOT NULL, notes text NOT NULL, cover text REFERENCES asset,
 scopes text[] NOT NULL, PRIMARY KEY(version,id)
);
CREATE TABLE IF NOT EXISTS part (
 version bigint, page text, id text NOT NULL, ordinal int NOT NULL,
 kind text NOT NULL, body text NOT NULL, speaker text NOT NULL, direction text NOT NULL,
 art text REFERENCES asset, crop int[] NOT NULL, caption text NOT NULL, cue text NOT NULL,
 guard text NOT NULL, refs text[] NOT NULL,
 PRIMARY KEY(version,page,id), FOREIGN KEY(version,page) REFERENCES page
);
CREATE TABLE IF NOT EXISTS link (
 version bigint, page text, verb text REFERENCES relation, target text NOT NULL,
 PRIMARY KEY(version,page,verb,target), FOREIGN KEY(version,page) REFERENCES page
);
CREATE TABLE IF NOT EXISTS placement (
 revision bigint REFERENCES revision, id text NOT NULL, ordinal int NOT NULL, parent text NOT NULL,
 guard text NOT NULL, version bigint, page text, PRIMARY KEY(revision,id), FOREIGN KEY(version,page) REFERENCES page
);
-- Current library heads, and the revisions retained by each save.
CREATE TABLE IF NOT EXISTS library (page text PRIMARY KEY, version bigint, FOREIGN KEY(version,page) REFERENCES page);
CREATE TABLE IF NOT EXISTS reference_set (revision bigint REFERENCES revision, page text, version bigint, PRIMARY KEY(revision,page), FOREIGN KEY(version,page) REFERENCES page);
CREATE TABLE IF NOT EXISTS finding (
 id text PRIMARY KEY, edition text REFERENCES edition, revision bigint REFERENCES revision,
 placement text NOT NULL, page text NOT NULL, part text NOT NULL, through text NOT NULL,
 quote text NOT NULL, region int[] NOT NULL, round text NOT NULL, status text NOT NULL
);
CREATE TABLE IF NOT EXISTS response (
 id bigserial PRIMARY KEY, finding text REFERENCES finding, author text NOT NULL, body text NOT NULL,
 addressed bigint REFERENCES revision, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS findings_by_edition ON finding(edition);
CREATE INDEX IF NOT EXISTS responses_by_finding ON response(finding,id);

-- A profile belongs to the same immutable revision as its text and portrait.
CREATE TABLE IF NOT EXISTS profile (
 version bigint, page text, aliases text NOT NULL, role text NOT NULL,
 voice text NOT NULL, era text NOT NULL,
 PRIMARY KEY(version,page), FOREIGN KEY(version,page) REFERENCES page
);
ALTER TABLE page ADD COLUMN IF NOT EXISTS subject text NOT NULL DEFAULT '';
ALTER TABLE link ADD COLUMN IF NOT EXISTS detail text NOT NULL DEFAULT '';
ALTER TABLE finding ADD COLUMN IF NOT EXISTS reference_version bigint REFERENCES revision;
INSERT INTO kind VALUES ('World'),('Culture'),('Faction'),('Species'),('Tradition') ON CONFLICT DO NOTHING;
INSERT INTO relation VALUES
 ('about','Lore',NULL),('set in',NULL,'Place'),('located in','Place',NULL),
 ('belongs to',NULL,NULL),('precedes','Event','Event'),('participated in','Character','Event'),
 ('allied with',NULL,NULL),('opposes',NULL,NULL),('related to','Character','Character'),
 ('serves','Character','Faction'),('originated in',NULL,NULL) ON CONFLICT DO NOTHING;
