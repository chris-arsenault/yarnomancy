-- Run in one transaction. Restore pre-cutover history only while it is current.
-- A rollback after authors have resumed writing would discard those edits.
DO $$
DECLARE last_revision bigint;
BEGIN
 SELECT coalesce(max((data->>'id')::bigint),0) INTO last_revision FROM pre_005 WHERE source='revision';
 IF EXISTS (SELECT FROM edition WHERE head>last_revision)
 OR EXISTS (SELECT FROM document WHERE version>last_revision) THEN
   RAISE EXCEPTION 'New writing exists. Keep this database and reconcile those edits before restoring the old schema.';
 END IF;
END $$;

CREATE TABLE revision (
 id bigserial PRIMARY KEY, edition text REFERENCES edition, basis bigint REFERENCES revision,
 author text NOT NULL, summary text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE page (
 version bigint REFERENCES revision, id text NOT NULL, kind text NOT NULL, title text NOT NULL,
 synopsis text NOT NULL, notes text NOT NULL, cover text REFERENCES asset,
 scopes text[] NOT NULL, PRIMARY KEY(version,id)
);
CREATE TABLE part (
 version bigint, page text, id text NOT NULL, ordinal int NOT NULL,
 kind text NOT NULL, body text NOT NULL, speaker text NOT NULL, direction text NOT NULL,
 art text REFERENCES asset, crop int[] NOT NULL, caption text NOT NULL, cue text NOT NULL,
 guard text NOT NULL, refs text[] NOT NULL,
 PRIMARY KEY(version,page,id), FOREIGN KEY(version,page) REFERENCES page
);
CREATE TABLE link (
 version bigint, page text, verb text REFERENCES relation, target text NOT NULL,
 PRIMARY KEY(version,page,verb,target), FOREIGN KEY(version,page) REFERENCES page
);
CREATE TABLE placement (
 revision bigint REFERENCES revision, id text NOT NULL, ordinal int NOT NULL, parent text NOT NULL,
 guard text NOT NULL, version bigint, page text, PRIMARY KEY(revision,id), FOREIGN KEY(version,page) REFERENCES page
);
-- Current library heads, and the revisions retained by each save.
CREATE TABLE library (page text PRIMARY KEY, version bigint, FOREIGN KEY(version,page) REFERENCES page);
CREATE TABLE reference_set (revision bigint REFERENCES revision, page text, version bigint, PRIMARY KEY(revision,page), FOREIGN KEY(version,page) REFERENCES page);
CREATE TABLE profile (
 version bigint, page text, aliases text NOT NULL, role text NOT NULL,
 voice text NOT NULL, era text NOT NULL,
 PRIMARY KEY(version,page), FOREIGN KEY(version,page) REFERENCES page
);
ALTER TABLE page ADD COLUMN subject text NOT NULL DEFAULT '';
ALTER TABLE link ADD COLUMN detail text NOT NULL DEFAULT '';
-- Story and audience plans travel with a revision, independently of placements.
CREATE TABLE plan_page (
 revision bigint REFERENCES revision, page text, version bigint,
 PRIMARY KEY(revision,page), FOREIGN KEY(version,page) REFERENCES page
);
ALTER TABLE part ADD COLUMN destination text NOT NULL DEFAULT '';
ALTER TABLE part ADD COLUMN passages text[] NOT NULL DEFAULT '{}';
ALTER TABLE part ADD COLUMN event text NOT NULL DEFAULT '';
ALTER TABLE part ADD COLUMN span int NOT NULL DEFAULT 0;
ALTER TABLE part ADD COLUMN height int NOT NULL DEFAULT 0;
CREATE TABLE balloon (
 version bigint, page text, part text, ordinal int, speaker text NOT NULL,
 body text NOT NULL, x int NOT NULL, y int NOT NULL,
 PRIMARY KEY(version,page,part,ordinal), FOREIGN KEY(version,page,part) REFERENCES part
);
ALTER TABLE page ADD COLUMN removed boolean NOT NULL DEFAULT false;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['revision','page','profile','part','balloon','link','library','reference_set','placement','plan_page'] LOOP
   EXECUTE format('INSERT INTO %I SELECT (jsonb_populate_record(NULL::%I,data)).* FROM pre_005 WHERE source=%L',t,t,t);
 END LOOP;
END $$;
SELECT setval('revision_id_seq',greatest(coalesce(max(id),0),1),count(*)>0) FROM revision;
ALTER TABLE product ADD COLUMN context text[] NOT NULL DEFAULT '{}';
UPDATE product SET context=ARRAY(SELECT jsonb_array_elements_text(data->'context'))
 FROM pre_005 WHERE source='context' AND product.id=data->>'id';
ALTER TABLE product ALTER COLUMN context DROP DEFAULT;
ALTER TABLE finding RENAME COLUMN edit_token TO revision;
ALTER TABLE finding ADD FOREIGN KEY(revision) REFERENCES revision, ADD FOREIGN KEY(reference_version) REFERENCES revision;
ALTER TABLE response ADD COLUMN addressed bigint REFERENCES revision;
UPDATE response SET addressed=(data->>'addressed')::bigint FROM pre_005 WHERE source='addressed' AND response.id=(data->>'id')::bigint;
ALTER TABLE IF EXISTS discussion ADD FOREIGN KEY(revision) REFERENCES revision;
DROP TABLE document_link, document, pre_005;
ALTER TABLE edition DROP COLUMN storyboard, DROP COLUMN order_version, DROP COLUMN pinned;
DROP SEQUENCE edit_token;
