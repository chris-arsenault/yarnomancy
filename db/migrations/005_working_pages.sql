-- A save token is for optimistic concurrency only. Each edition owns its
-- current pages. Only an explicit frozen copy pins shared knowledge.
CREATE SEQUENCE edit_token;
SELECT setval('edit_token', greatest(coalesce(max(id),0),1)) FROM revision;
ALTER TABLE edition ADD COLUMN storyboard jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN order_version bigint NOT NULL DEFAULT 0, ADD COLUMN pinned jsonb;
CREATE TABLE document (
 key bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 edition text REFERENCES edition, id text NOT NULL, version bigint NOT NULL,
 kind text NOT NULL, title text NOT NULL, synopsis text NOT NULL, notes text NOT NULL,
 cover text REFERENCES asset, subject text NOT NULL, removed boolean NOT NULL,
 scopes text[] NOT NULL, profile jsonb, parts jsonb NOT NULL,
 UNIQUE NULLS NOT DISTINCT (edition,id)
);
CREATE TABLE document_link (
 document bigint REFERENCES document ON DELETE CASCADE,
 verb text REFERENCES relation, target text NOT NULL, detail text NOT NULL,
 PRIMARY KEY(document,verb,target)
);

-- Pack the previous parts in authored order. Keep every stable ID and crop.
CREATE TEMP VIEW packed AS
 SELECT p.*,
 (SELECT to_jsonb(f)-'version'-'page' FROM profile f WHERE (f.version,f.page)=(p.version,p.id)) AS profile,
 coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
 'id',t.id,'kind',t.kind,'body',nullif(t.body,''),'speaker',nullif(t.speaker,''),
 'direction',nullif(t.direction,''),'art',t.art,'crop',nullif(t.crop,'{}'),
 'caption',nullif(t.caption,''),'cue',nullif(t.cue,''),'guard',nullif(t.guard,''),
 'refs',nullif(t.refs,'{}'),'destination',nullif(t.destination,''),
 'passages',nullif(t.passages,'{}'),'event',nullif(t.event,''),
 'span',nullif(t.span,0),'height',nullif(t.height,0),
 'balloons',(SELECT jsonb_agg(to_jsonb(b)-'version'-'page'-'part'-'ordinal' ORDER BY b.ordinal)
 FROM balloon b WHERE (b.version,b.page,b.part)=(p.version,p.id,t.id))
 )) ORDER BY t.ordinal) FROM part t WHERE (t.version,t.page)=(p.version,p.id)),'[]') AS parts
 FROM page p;

-- Convert arbitrary context matches to their explicit manuscript memberships.
-- Keep unmatched entries recoverable through the whole library.
CREATE TEMP VIEW membership AS
 SELECT p.version,p.id,ARRAY(SELECT DISTINCT concrete FROM unnest(p.scopes) s
 CROSS JOIN LATERAL (
 SELECT s AS concrete WHERE s='*' OR s ~ '^(product|world)=[^ ]+$'
 UNION ALL
 SELECT 'product='||m.id FROM product m WHERE s<>'*' AND s !~ '^(product|world)=[^ ]+$'
 AND regexp_split_to_array(trim(s),'\s+') <@ (m.context||ARRAY['product='||m.id,'world='||m.world])
 ) choices) scopes FROM page p;
INSERT INTO document(edition,id,version,kind,title,synopsis,notes,cover,subject,removed,scopes,profile,parts)
 SELECT a.edition,p.id,p.version,p.kind,p.title,p.synopsis,p.notes,p.cover,p.subject,p.removed,
 CASE WHEN a.edition IS NULL THEN m.scopes ELSE '{}' END,p.profile,p.parts
 FROM (
 SELECT NULL::text edition,page,version FROM library
 UNION SELECT e.id,t.page,t.version FROM edition e JOIN placement t ON t.revision=e.head
 UNION SELECT e.id,t.page,t.version FROM edition e JOIN plan_page t ON t.revision=e.head
 ) a JOIN packed p ON (p.version,p.id)=(a.version,a.page) JOIN membership m ON (m.version,m.id)=(p.version,p.id);
INSERT INTO document_link
 SELECT d.key,l.verb,l.target,l.detail FROM document d JOIN link l ON (d.id,d.version)=(l.page,l.version);
UPDATE edition e SET order_version=head,
 storyboard=coalesce((SELECT jsonb_agg(to_jsonb(o)-'revision'-'ordinal'-'version' ORDER BY o.ordinal)
 FROM placement o WHERE o.revision=e.head),'[]'),
 pinned=CASE WHEN frozen THEN coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object(
 'cover',coalesce(p.cover,''),'scopes',m.scopes,'links',coalesce((SELECT jsonb_agg(to_jsonb(l)-'page'-'version' ORDER BY verb,target)
 FROM link l WHERE (l.version,l.page)=(p.version,p.id)),'[]')) ORDER BY p.title,p.id)
 FROM reference_set r JOIN packed p ON (p.version,p.id)=(r.version,r.page)
 JOIN membership m ON (m.version,m.id)=(p.version,p.id) WHERE r.revision=e.head),'[]') END;
DROP VIEW packed, membership;

-- Retain pre-migration data for rollback only. Nothing appends to this archive.
CREATE TABLE pre_005 (source text, data jsonb);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['revision','page','profile','part','balloon','link','library','reference_set','placement','plan_page'] LOOP
   EXECUTE format('INSERT INTO pre_005 SELECT %L,to_jsonb(archived_row) FROM %I AS archived_row',t,t);
 END LOOP;
END $$;
INSERT INTO pre_005 SELECT 'context',jsonb_build_object('id',id,'context',context) FROM product;
ALTER TABLE product DROP COLUMN context;
ALTER TABLE finding DROP CONSTRAINT finding_revision_fkey, DROP CONSTRAINT finding_reference_version_fkey;
ALTER TABLE response DROP CONSTRAINT response_addressed_fkey;
ALTER TABLE IF EXISTS discussion DROP CONSTRAINT IF EXISTS discussion_revision_fkey;
-- Keep comment anchors and the original text after editing in place.
ALTER TABLE finding RENAME COLUMN revision TO edit_token;
INSERT INTO pre_005 SELECT 'addressed',jsonb_build_object('id',id,'addressed',addressed) FROM response WHERE addressed IS NOT NULL;
ALTER TABLE response DROP COLUMN addressed;
DROP TABLE balloon,part,profile,link,library,reference_set,placement,plan_page,page,revision;
