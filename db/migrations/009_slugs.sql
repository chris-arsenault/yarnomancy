-- Everything is named by a readable slug. IDs that already read well are kept.
-- The names people use are the only IDs, so no reader has to translate them.
CREATE FUNCTION opaque(v text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
 $$ SELECT v ~ '^([0-9a-f]{32}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$' $$;
-- The first words of a name, up to 40 characters.
CREATE FUNCTION slug(v text, words int, otherwise text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE x text;
BEGIN
 x := translate(lower(left(v,400)),'àáâãäåçèéêëìíîïñòóôõöøùúûüýÿ','aaaaaaceeeeiiiinoooooouuuuyy');
 x := trim(both '-' from regexp_replace(regexp_replace(x,'[''’]','','g'),'[^a-z0-9]+','-','g'));
 x := coalesce(substring(x from '^[^-]+(?:-[^-]+){0,'||(words-1)||'}'),'');
 x := coalesce(substring(x from '^.{1,40}(?=-|$)'),left(x,40));
 RETURN CASE WHEN x='' OR opaque(x) THEN otherwise ELSE x END;
END $$;

-- An asset keeps the name its file is stored under.
ALTER TABLE asset ADD COLUMN key text;
UPDATE asset SET key=id;
CREATE SEQUENCE asset_number;
CREATE SEQUENCE comment_number;
CREATE SEQUENCE reading_number;

-- Renaming a row renames it wherever a foreign key names it.
DO $$
DECLARE c record;
BEGIN
 FOR c IN SELECT conrelid::regclass t,conname,pg_get_constraintdef(oid) def FROM pg_constraint
  WHERE contype='f' AND confupdtype<>'c'
  AND confrelid IN ('world'::regclass,'product'::regclass,'edition'::regclass,'asset'::regclass,'finding'::regclass,'reading'::regclass)
 LOOP
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I %s ON UPDATE CASCADE',c.t,c.conname,c.conname,c.def);
 END LOOP;
END $$;

-- What to rename. A library entry has an empty product.
CREATE TEMP TABLE swap (
 kind text, product text, a text, b text, PRIMARY KEY(kind,product,a)
);
CREATE TEMP TABLE used (space text, name text, PRIMARY KEY(space,name));
CREATE FUNCTION pg_temp.take(k text, prod text, was text, base text, own text, VARIADIC spaces text[])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int := 1; pick text := base;
BEGIN
 WHILE EXISTS (SELECT FROM used u WHERE u.name=pick AND u.space=ANY(spaces) AND (u.space=spaces[1] OR pick IS DISTINCT FROM own)) LOOP
  n := n+1; pick := base||'-'||n;
 END LOOP;
 INSERT INTO used VALUES (spaces[1],pick);
 INSERT INTO swap VALUES (k,prod,was,pick);
END $$;

-- One row for each writing that has an ID, from its newest working copy.
CREATE TEMP TABLE source AS
 SELECT DISTINCT ON (product,id) * FROM (
  SELECT coalesce(e.product,'') product,d.id,d.title,d.kind,d.parts,d.version,coalesce(e.frozen,false) frozen,
   coalesce((SELECT min(n) FROM jsonb_array_elements(e.storyboard) WITH ORDINALITY o(v,n) WHERE v->>'page'=d.id),1000000) n
  FROM document d LEFT JOIN edition e ON e.id=d.edition
  UNION ALL
  SELECT '',p->>'id',p->>'title',p->>'kind',p->'parts',coalesce((p->>'version')::bigint,0),true,1000000
  FROM edition e CROSS JOIN LATERAL jsonb_array_elements(e.pinned) p
 ) x ORDER BY product,id,frozen,version DESC;
CREATE TEMP TABLE placed AS
 SELECT DISTINCT ON (product,id) * FROM (
  SELECT e.product,v->>'id' id,v->>'page' page,n,e.frozen,e.head FROM edition e
  CROSS JOIN LATERAL jsonb_array_elements(e.storyboard) WITH ORDINALITY o(v,n)
 ) x ORDER BY product,id,frozen,head DESC;
CREATE TEMP TABLE passage AS
 SELECT DISTINCT ON (product,id) * FROM (
  SELECT coalesce(e.product,'') product,d.id page,v->>'id' id,v,n,coalesce(e.frozen,false) frozen,d.version
  FROM document d LEFT JOIN edition e ON e.id=d.edition
  CROSS JOIN LATERAL jsonb_array_elements(d.parts) WITH ORDINALITY o(v,n)
  UNION ALL
  SELECT '',p->>'id',v->>'id',v,n,true,coalesce((p->>'version')::bigint,0)
  FROM edition e CROSS JOIN LATERAL jsonb_array_elements(e.pinned) p
  CROSS JOIN LATERAL jsonb_array_elements(p->'parts') WITH ORDINALITY o(v,n)
 ) x ORDER BY product,id,frozen,version DESC;

INSERT INTO used SELECT 'world',id FROM world WHERE NOT opaque(id)
 UNION SELECT 'world','general'
 UNION SELECT 'manuscript',id FROM product WHERE NOT opaque(id)
 UNION SELECT 'edition',id FROM edition WHERE NOT opaque(id)
 UNION SELECT CASE WHEN product='' THEN 'entry' ELSE 'card' END,id FROM source WHERE NOT opaque(id)
 UNION SELECT 'card '||product,id FROM source WHERE product<>'' AND NOT opaque(id)
 UNION SELECT 'place '||product,id FROM placed WHERE NOT opaque(id)
 UNION SELECT 'part '||product,id FROM passage WHERE NOT opaque(id)
 UNION SELECT 'part',id FROM passage WHERE product<>'' AND NOT opaque(id);

DO $$
DECLARE r record; base text;
BEGIN
 FOR r IN SELECT * FROM world WHERE opaque(id) ORDER BY removed,title,id LOOP
  PERFORM pg_temp.take('world','',r.id,slug(r.title,12,'world'),NULL,'world');
 END LOOP;
 FOR r IN SELECT * FROM product WHERE opaque(id) ORDER BY removed,title,id LOOP
  PERFORM pg_temp.take('manuscript','',r.id,slug(r.title,12,'manuscript'),NULL,'manuscript');
 END LOOP;
 FOR r IN SELECT e.*,coalesce(s.b,e.product) stem FROM edition e LEFT JOIN swap s ON s.kind='manuscript' AND s.a=e.product
  WHERE opaque(e.id) ORDER BY e.frozen,e.name,e.id LOOP
  PERFORM pg_temp.take('edition','',r.id,CASE WHEN slug(r.name,12,'')||'-' LIKE r.stem||'-%' THEN slug(r.name,12,'')
   ELSE r.stem||'-'||slug(r.name,12,'edition') END,NULL,'edition');
 END LOOP;
 FOR r IN SELECT id,mime,row_number() OVER (ORDER BY created,id) n FROM asset WHERE opaque(id) ORDER BY created,id LOOP
  INSERT INTO swap VALUES ('asset','',r.id,CASE WHEN r.mime LIKE 'audio/%' THEN 'recording-' ELSE 'art-' END||nextval('asset_number'));
 END LOOP;
 FOR r IN SELECT f.id FROM finding f WHERE opaque(id) ORDER BY (SELECT min(x.id) FROM response x WHERE x.finding=f.id),f.id LOOP
  INSERT INTO swap VALUES ('comment','',r.id,'comment-'||nextval('comment_number'));
 END LOOP;
 FOR r IN SELECT id FROM reading WHERE opaque(id) ORDER BY created,id LOOP
  INSERT INTO swap VALUES ('reading','',r.id,'reading-'||nextval('reading_number'));
 END LOOP;
 FOR r IN SELECT * FROM source WHERE product='' AND opaque(id) ORDER BY frozen,title,id LOOP
  PERFORM pg_temp.take('page','',r.id,slug(r.title,12,slug(r.kind,12,'entry')),NULL,'entry','card');
 END LOOP;
 -- A dossier card is not the character it is about, so its kind tells them apart.
 FOR r IN SELECT * FROM source WHERE product<>'' AND opaque(id) ORDER BY product,frozen,n,version,id LOOP
  base := slug(r.title,12,slug(r.kind,12,'card'));
  IF EXISTS (SELECT FROM used WHERE space='entry' AND name=base) THEN base := base||'-'||slug(r.kind,12,'card'); END IF;
  PERFORM pg_temp.take('page',r.product,r.id,base,NULL,'card '||r.product,'entry');
 END LOOP;
 -- Comments can still name writing that has since been removed.
 FOR r IN SELECT DISTINCT e.product,f.page FROM finding f JOIN edition e ON e.id=f.edition
  WHERE opaque(f.page) AND NOT EXISTS (SELECT FROM source s WHERE s.id=f.page AND s.product IN ('',e.product)) ORDER BY 1,2 LOOP
  PERFORM pg_temp.take('page',r.product,r.page,'removed-card',NULL,'card '||r.product,'entry');
 END LOOP;
 -- A card and its place in the story share a slug. A repeat gets its own.
 FOR r IN SELECT p.*,coalesce(s.b,p.page) own FROM placed p LEFT JOIN swap s ON (s.kind,s.product,s.a)=('page',p.product,p.page)
  WHERE opaque(p.id) ORDER BY p.product,p.frozen,p.n,p.id LOOP
  PERFORM pg_temp.take('place',r.product,r.id,r.own,r.own,'place '||r.product,'card '||r.product);
 END LOOP;
 FOR r IN SELECT DISTINCT product,id FROM (
   SELECT e.product,f.placement id FROM finding f JOIN edition e ON e.id=f.edition
   UNION SELECT e.product,x FROM reading g JOIN edition e ON e.id=g.edition CROSS JOIN unnest(g.stops) x WHERE performance IS NULL
   UNION SELECT e.product,x->>'source' FROM reading g JOIN edition e ON e.id=g.edition CROSS JOIN LATERAL jsonb_array_elements(g.performance->'sections') x
  ) x WHERE opaque(id) AND NOT EXISTS (SELECT FROM placed p WHERE (p.product,p.id)=(x.product,x.id)) ORDER BY 1,2 LOOP
  PERFORM pg_temp.take('place',r.product,r.id,'removed-card','removed-card','place '||r.product,'card '||r.product);
 END LOOP;
 -- A passage is named by its first words. No other in the manuscript shares it.
 FOR r IN SELECT * FROM passage WHERE opaque(id) ORDER BY product,frozen,page,n,id LOOP
  base := slug(coalesce(nullif(r.v->>'body',''),nullif(r.v->>'caption',''),r.v#>>'{balloons,0,body}',''),5,
   coalesce((SELECT s.b FROM swap s WHERE (s.kind,s.product,s.a)=('place',r.product,r.v->>'destination')),slug(r.v->>'kind',1,'passage')));
  PERFORM pg_temp.take('part',r.product,r.id,base,NULL,'part '||r.product,CASE WHEN r.product='' THEN 'part' ELSE 'part ' END);
 END LOOP;
 FOR r IN SELECT DISTINCT ON (product,id) * FROM (
   SELECT e.product,x.id,f.quote FROM finding f JOIN edition e ON e.id=f.edition CROSS JOIN LATERAL (VALUES (f.part),(f.through)) x(id)
   UNION ALL SELECT e.product,x,'' FROM reading g JOIN edition e ON e.id=g.edition CROSS JOIN unnest(g.stops) x WHERE performance IS NOT NULL
  ) x WHERE opaque(id) AND NOT EXISTS (SELECT FROM passage p WHERE p.id=x.id AND p.product IN ('',x.product)) ORDER BY 1,2,quote DESC LOOP
  PERFORM pg_temp.take('part',r.product,r.id,slug(r.quote,5,'removed-passage'),NULL,'part '||r.product,'part ');
 END LOOP;
END $$;
ANALYZE swap;

-- The old names, for rollback only. The product is the new one.
CREATE TABLE renamed (kind text, product text, was text, now text, PRIMARY KEY(kind,product,was));
INSERT INTO renamed SELECT s.kind,coalesce(m.b,s.product),s.a,s.b
 FROM swap s LEFT JOIN swap m ON (m.kind,m.a)=('manuscript',s.product);

CREATE FUNCTION swapped(k text, prod text, v text) RETURNS text LANGUAGE plpgsql STABLE AS $$
BEGIN
 RETURN coalesce((SELECT b FROM swap s WHERE (s.kind,s.product,s.a)=(k,prod,v)),v);
END $$;
CREATE FUNCTION swap_scopes(v text[]) RETURNS text[] LANGUAGE sql STABLE AS $$
 SELECT coalesce(array_agg(CASE WHEN x LIKE 'world=%' THEN 'world='||swapped('world','',substr(x,7))
  WHEN x LIKE 'product=%' THEN 'product='||swapped('manuscript','',substr(x,9)) ELSE x END ORDER BY n),'{}')
 FROM unnest(v) WITH ORDINALITY u(x,n)
$$;
CREATE FUNCTION swap_parts(parts jsonb, prod text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE v jsonb; o jsonb := '[]'; k text;
BEGIN
 FOR v IN SELECT x FROM jsonb_array_elements(parts) WITH ORDINALITY e(x,n) ORDER BY n LOOP
  v := jsonb_set(v,'{id}',to_jsonb(swapped('part',prod,v->>'id')));
  FOREACH k IN ARRAY ARRAY['speaker','learner'] LOOP
   IF v->>k<>'' THEN v := jsonb_set(v,ARRAY[k],to_jsonb(swapped('page','',v->>k))); END IF;
  END LOOP;
  IF v->>'event'<>'' THEN v := jsonb_set(v,'{event}',to_jsonb(swapped('page',prod,v->>'event'))); END IF;
  IF v->>'art'<>'' THEN v := jsonb_set(v,'{art}',to_jsonb(swapped('asset','',v->>'art'))); END IF;
  IF jsonb_array_length(coalesce(v->'refs','[]'))>0 THEN
   v := jsonb_set(v,'{refs}',(SELECT jsonb_agg(swapped('page','',x) ORDER BY n) FROM jsonb_array_elements_text(v->'refs') WITH ORDINALITY e(x,n)));
  END IF;
  IF jsonb_array_length(coalesce(v->'balloons','[]'))>0 THEN
   v := jsonb_set(v,'{balloons}',(SELECT jsonb_agg(CASE WHEN x->>'speaker'<>'' THEN jsonb_set(x,'{speaker}',to_jsonb(swapped('page','',x->>'speaker'))) ELSE x END ORDER BY n)
    FROM jsonb_array_elements(v->'balloons') WITH ORDINALITY e(x,n)));
  END IF;
  IF jsonb_array_length(coalesce(v->'passages','[]'))>0 THEN
   v := jsonb_set(v,'{passages}',(SELECT jsonb_agg(swapped('part',prod,x) ORDER BY n) FROM jsonb_array_elements_text(v->'passages') WITH ORDINALITY e(x,n)));
  END IF;
  IF v->>'destination'<>'' THEN v := jsonb_set(v,'{destination}',to_jsonb(swapped('place',prod,v->>'destination'))); END IF;
  o := o||jsonb_build_array(v);
 END LOOP;
 RETURN o;
END $$;
-- Rename everything in the swap table, in every edition and in what surrounds them.
CREATE FUNCTION rename_ids() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 -- A comment can be on a card or on a library entry.
 UPDATE finding f SET part=swapped('part','',swapped('part',e.product,f.part)),
  through=swapped('part','',swapped('part',e.product,f.through)),
  placement=swapped('place',e.product,f.placement),page=swapped('page','',swapped('page',e.product,f.page))
  FROM edition e WHERE e.id=f.edition;
 UPDATE reading r SET stops=ARRAY(SELECT CASE WHEN r.performance IS NULL THEN swapped('place',e.product,x)
   ELSE swapped('part',e.product,x) END FROM unnest(r.stops) WITH ORDINALITY u(x,n) ORDER BY n),
  performance=CASE WHEN r.performance IS NOT NULL THEN r.performance||jsonb_build_object(
   'experience',swapped('page',e.product,r.performance->>'experience'),
   'sections',coalesce((SELECT jsonb_agg(v||CASE WHEN v->>'source'<>'' THEN jsonb_build_object('source',swapped('place',e.product,v->>'source')) ELSE '{}' END
    ||jsonb_build_object('story',coalesce((SELECT jsonb_agg(t||jsonb_build_object('passages',coalesce((SELECT jsonb_agg(
     p||coalesce((SELECT jsonb_object_agg(k,swapped(CASE WHEN k='about' THEN 'page' ELSE 'asset' END,'',p->>k))
      FROM unnest(ARRAY['about','art','audio']) k WHERE p->>k<>''),'{}') ORDER BY c)
     FROM jsonb_array_elements(t->'passages') WITH ORDINALITY z(p,c)),'[]')) ORDER BY b)
     FROM jsonb_array_elements(v->'story') WITH ORDINALITY y(t,b)),'[]')) ORDER BY a)
    FROM jsonb_array_elements(r.performance->'sections') WITH ORDINALITY x(v,a)),'[]')) END
  FROM edition e WHERE e.id=r.edition;
 UPDATE document_link SET target=swapped('page','',target);
 UPDATE document d SET parts=swap_parts(d.parts,s.product),id=swapped('page',s.product,d.id),
  subject=swapped('page','',d.subject),scopes=swap_scopes(d.scopes)
  FROM (SELECT x.key,coalesce(e.product,'') product FROM document x LEFT JOIN edition e ON e.id=x.edition) s WHERE s.key=d.key;
 UPDATE edition e SET
  storyboard=coalesce((SELECT jsonb_agg(v||jsonb_build_object('id',swapped('place',e.product,v->>'id'),'page',swapped('page',e.product,v->>'page'),
   'parent',swapped('place',e.product,coalesce(v->>'parent',''))) ORDER BY n) FROM jsonb_array_elements(e.storyboard) WITH ORDINALITY o(v,n)),'[]'),
  pinned=CASE WHEN e.pinned IS NOT NULL THEN coalesce((SELECT jsonb_agg(p||jsonb_build_object('id',swapped('page','',p->>'id'),
   'subject',swapped('page','',coalesce(p->>'subject','')),'cover',swapped('asset','',coalesce(p->>'cover','')),
   'scopes',to_jsonb(swap_scopes(ARRAY(SELECT jsonb_array_elements_text(p->'scopes')))),
   'links',coalesce((SELECT jsonb_agg(l||jsonb_build_object('target',swapped('page','',l->>'target')) ORDER BY m) FROM jsonb_array_elements(p->'links') WITH ORDINALITY q(l,m)),'[]'),
   'parts',swap_parts(p->'parts',''))
   ||CASE WHEN p->>'audio'<>'' THEN jsonb_build_object('audio',swapped('asset','',p->>'audio')) ELSE '{}' END ORDER BY n) FROM jsonb_array_elements(e.pinned) WITH ORDINALITY o(p,n)),'[]') END;
 UPDATE finding x SET id=s.b FROM swap s WHERE s.kind='comment' AND s.a=x.id;
 UPDATE reading x SET id=s.b FROM swap s WHERE s.kind='reading' AND s.a=x.id;
 UPDATE asset x SET id=s.b FROM swap s WHERE s.kind='asset' AND s.a=x.id;
 UPDATE edition x SET id=s.b FROM swap s WHERE s.kind='edition' AND s.a=x.id;
 UPDATE product x SET id=s.b FROM swap s WHERE s.kind='manuscript' AND s.a=x.id;
 UPDATE world x SET id=s.b FROM swap s WHERE s.kind='world' AND s.a=x.id;
END $$;
SELECT rename_ids();
DROP TABLE used,source,placed,passage,swap;
DROP FUNCTION slug,opaque;
