-- Every kind of reference, in a draft, its frozen copy and what surrounds them.
INSERT INTO world(id,title) VALUES (md5('w'),'The Glass Frontier'),('kept','Kept');
INSERT INTO product(id,title,world) VALUES (md5('m'),'Zoë’s Crossing',md5('w')),(md5('m2'),'Zoë''s crossing',md5('w'));
UPDATE product SET removed=true WHERE id=md5('m2');
INSERT INTO asset(id,mime) VALUES (md5('a'),'image/png'),(md5('au'),'audio/ogg');
INSERT INTO document(edition,id,version,kind,title,synopsis,notes,cover,subject,removed,scopes,profile,parts) VALUES
 (NULL,md5('s'),1,'Character','Lee','','',md5('a'),'',false,ARRAY['world='||md5('w'),'product='||md5('m')],NULL,
  jsonb_build_array(jsonb_build_object('id',md5('bio'),'kind','paragraph','body','Keeps the bell.','refs',jsonb_build_array('town')))),
 (NULL,'town',1,'Place','Town','','',NULL,'',false,'{*}',NULL,'[]');
INSERT INTO document_link SELECT key,'lives in','town','' FROM document WHERE title='Lee';
INSERT INTO document_link SELECT key,'related to',md5('s'),'' FROM document WHERE title='Town';
INSERT INTO edition(id,product,name,frozen,head,storyboard,pinned)
 SELECT id,md5('m'),name,frozen,2,jsonb_build_array(
  jsonb_build_object('id',md5('act'),'page',md5('actpage'),'parent','','guard','','mode','ordered'),
  jsonb_build_object('id',md5('p1'),'page',md5('c'),'parent',md5('act'),'guard','','mode','ordered','game','{"key":"one"}'::jsonb),
  jsonb_build_object('id',md5('p2'),'page',md5('c'),'parent','','guard','','mode','ordered'),
  jsonb_build_object('id',md5('p3'),'page',md5('d'),'parent','','guard','','mode','ordered')),
  CASE WHEN frozen THEN (SELECT jsonb_agg(to_jsonb(d)-'key'-'edition'||jsonb_build_object('cover',coalesce(cover,''),'links',
   CASE WHEN title='Town' THEN jsonb_build_array(jsonb_build_object('verb','related to','target',md5('s'),'detail','')) ELSE '[]' END)) FROM document d WHERE edition IS NULL) END
 FROM (VALUES (md5('e'),'Draft',false),(md5('f'),'Proof',true)) x(id,name,frozen);
INSERT INTO edition(id,product,name,frozen,head) VALUES (md5('e2'),md5('m2'),'Draft',false,2);
INSERT INTO document(edition,id,version,kind,title,synopsis,notes,cover,audio,subject,removed,scopes,parts)
 SELECT e,id,2,kind,title,'','',NULL,audio,subject,false,'{}',parts FROM (VALUES (md5('e')),(md5('f'))) e(e) CROSS JOIN (VALUES
 (md5('actpage'),'Sequence','Act one',NULL,'','[]'::jsonb),
 (md5('c'),'Comic','The Pier',md5('au'),'',jsonb_build_array(
  jsonb_build_object('id',md5('l1'),'kind','line','body','That''s my bell, I think.','speaker',md5('s')),
  jsonb_build_object('id',md5('l2'),'kind','line','body','That''s my bell, I think.','speaker',md5('s'),'refs',jsonb_build_array(md5('s'))),
  jsonb_build_object('id','own','kind','panel','body','','art',md5('a'),'balloons',jsonb_build_array(jsonb_build_object('speaker',md5('s'),'body','Hi','x',1,'y',2))))),
 (md5('d'),'Dossier','Lee',NULL,md5('s'),jsonb_build_array(jsonb_build_object('id',md5('n'),'kind','paragraph','body','—'))),
 (md5('ev'),'Event','The storm',NULL,'','[]'),
 (md5('t'),'Thread','Whose bell?',NULL,'',jsonb_build_array(jsonb_build_object('id',md5('b'),'kind','beat','body','','destination',md5('p2'),
   'passages',jsonb_build_array(md5('l2'),'own'),'event',md5('ev'),'role','raises','question','Whose?','learner',md5('s')))),
 (md5('x'),'Experience','Play',NULL,'',jsonb_build_array(jsonb_build_object('id',md5('sc'),'kind','screen','body','Start'),
  jsonb_build_object('id',md5('sl'),'kind','slot','body','','destination',md5('p1'))))
 ) p(id,kind,title,audio,subject,parts);
INSERT INTO finding VALUES
 (md5('f1'),md5('e'),2,md5('p1'),md5('c'),md5('l1'),md5('l2'),'bell','{}','','open',NULL),
 (md5('f2'),md5('e'),2,'',md5('s'),md5('bio'),'','','{}','','open',1),
 (md5('f3'),md5('e'),2,md5('gone'),md5('gonepage'),md5('gonepart'),'','Once there was more.','{}','','open',NULL);
INSERT INTO response(finding,author,body) SELECT id,'Reader','Yes' FROM finding ORDER BY quote;
INSERT INTO reading(id,edition,name,head,route,stops,performance) VALUES
 (md5('r1'),md5('e'),'One',2,'{}',ARRAY[md5('p1'),md5('p3')],NULL),
 (md5('r2'),md5('e'),'Two',2,'{}',ARRAY[md5('sc')],jsonb_build_object('experience',md5('x'),'sections',jsonb_build_array(jsonb_build_object(
  'source',md5('p1'),'title','Start','story',jsonb_build_array(jsonb_build_object('kind','screen','passages',jsonb_build_array(
   jsonb_build_object('text','Hi','art',md5('a'),'about',md5('s')),jsonb_build_object('kind','audio','audio',md5('au')))))))));
INSERT INTO reading_note(reading,stop,author,happening,wondering,expecting,stumbled,held) VALUES (md5('r1'),1,'A','a','b','c','','');

CREATE FUNCTION pg_temp.snap() RETURNS TABLE(t text,r text) LANGUAGE sql AS $$
 SELECT 'document',(to_jsonb(d)-'key')::text FROM document d UNION ALL
 SELECT 'link',jsonb_build_array(d.edition,d.id,l.verb,l.target)::text FROM document_link l JOIN document d ON d.key=l.document UNION ALL
 SELECT 'edition',to_jsonb(d)::text FROM edition d UNION ALL SELECT 'product',to_jsonb(d)::text FROM product d UNION ALL
 SELECT 'world',to_jsonb(d)::text FROM world d UNION ALL SELECT 'finding',to_jsonb(d)::text FROM finding d UNION ALL
 SELECT 'response',to_jsonb(d)::text FROM response d UNION ALL SELECT 'reading',to_jsonb(d)::text FROM reading d UNION ALL
 SELECT 'note',to_jsonb(d)::text FROM reading_note d UNION ALL SELECT 'asset',(to_jsonb(d)-'key')::text FROM asset d $$;
CREATE TEMP TABLE before AS SELECT * FROM pg_temp.snap();
\i db/migrations/009_slugs.sql
DO $$
DECLARE d jsonb;
BEGIN
 ASSERT NOT EXISTS (SELECT FROM pg_temp.snap() WHERE r ~ '[0-9a-f]{32}'), 'an old ID is left';
 ASSERT (SELECT array_agg(id ORDER BY id)='{kept,the-glass-frontier}' FROM world);
 ASSERT (SELECT array_agg(id ORDER BY id)='{zoes-crossing,zoes-crossing-2}' FROM product);
 ASSERT (SELECT array_agg(id ORDER BY id)='{zoes-crossing-2-draft,zoes-crossing-draft,zoes-crossing-proof}' FROM edition);
 ASSERT (SELECT parts#>>'{0,id}'='keeps-the-bell' AND scopes='{world=the-glass-frontier,product=zoes-crossing}' AND cover LIKE 'art-_' FROM document WHERE id='lee');
 ASSERT (SELECT array_agg(id ORDER BY id)='{act-one,lee-dossier,play,the-pier,the-storm,whose-bell}' FROM document WHERE edition='zoes-crossing-draft');
 ASSERT (SELECT storyboard->1='{"id":"the-pier","page":"the-pier","parent":"act-one","guard":"","mode":"ordered","game":{"key":"one"}}'
  AND storyboard#>>'{2,id}'='the-pier-2' AND storyboard#>>'{3,id}'='lee-dossier' FROM edition WHERE id='zoes-crossing-draft');
 SELECT parts INTO d FROM document WHERE edition='zoes-crossing-draft' AND id='the-pier';
 ASSERT d#>>'{0,id}'='thats-my-bell-i-think' AND d#>>'{1,id}'='thats-my-bell-i-think-2' AND d#>>'{1,refs,0}'='lee'
  AND d#>>'{2,id}'='own' AND d#>>'{2,balloons,0,speaker}'='lee' AND d#>>'{0,body}'='That''s my bell, I think.';
 SELECT parts->0 INTO d FROM document WHERE edition='zoes-crossing-draft' AND id='whose-bell';
 ASSERT d->>'destination'='the-pier-2' AND d->'passages'='["thats-my-bell-i-think-2","own"]' AND d->>'event'='the-storm' AND d->>'learner'='lee';
 ASSERT (SELECT parts#>>'{1,id}'='the-pier' AND parts#>>'{1,destination}'='the-pier' FROM document WHERE edition='zoes-crossing-draft' AND id='play');
 -- The frozen copy uses the same names, so the two can be compared.
 ASSERT NOT EXISTS (SELECT id,parts FROM document WHERE edition='zoes-crossing-draft' EXCEPT SELECT id,parts FROM document WHERE edition='zoes-crossing-proof');
 ASSERT (SELECT bool_or(p#>>'{links,0,target}'='lee') AND bool_or(p->>'id'='lee') FROM edition,jsonb_array_elements(pinned) p WHERE frozen);
 ASSERT (SELECT (placement,page,part,through)=('the-pier','the-pier','thats-my-bell-i-think','thats-my-bell-i-think-2') FROM finding WHERE quote='bell');
 ASSERT (SELECT (page,part)=('lee','keeps-the-bell') FROM finding WHERE reference_version=1);
 ASSERT (SELECT (placement,page,part)=('removed-card','removed-card','once-there-was-more') FROM finding WHERE quote LIKE 'Once%');
 ASSERT (SELECT stops='{the-pier,lee-dossier}' FROM reading WHERE name='One');
 ASSERT (SELECT stops='{start}' AND performance->>'experience'='play' AND performance#>>'{sections,0,story,0,passages,0,about}'='lee' FROM reading WHERE name='Two');
 ASSERT (SELECT bool_and(key ~ '^[0-9a-f]{32}$') FROM asset);
END $$;
\i db/migrations/rollback/009_slugs.sql
DO $$
BEGIN
 ASSERT NOT EXISTS ((SELECT * FROM before EXCEPT ALL SELECT * FROM pg_temp.snap()) UNION ALL (SELECT * FROM pg_temp.snap() EXCEPT ALL SELECT * FROM before)), 'rollback differs';
END $$;
