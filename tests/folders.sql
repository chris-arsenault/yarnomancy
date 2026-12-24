-- Places move from JSON to rows and back. The database refuses what the rules forbid.
INSERT INTO world(id,title) VALUES ('w','W');
INSERT INTO product(id,title,world) VALUES ('m','M','w');
INSERT INTO edition(id,product,name,frozen,head,storyboard) SELECT 'e'||n,'m','E'||n,n=2,1,
 '[{"id":"s","page":"s","parent":"","guard":"","mode":"ordered"},
   {"id":"b","page":"a","parent":"s","guard":"x=1","mode":"unordered","game":{"key":"k","after":""}},
   {"id":"a","page":"a","parent":"s","guard":"","mode":"ordered"}]' FROM generate_series(1,2) n;
INSERT INTO document(edition,id,version,kind,title,synopsis,notes,subject,removed,scopes,parts)
 SELECT e,id,1,kind,id,'','','',false,'{}','[]' FROM (VALUES ('e1'),('e2')) x(e),(VALUES ('s','Sequence'),('a','Scene')) y(id,kind);
CREATE TEMP TABLE was AS SELECT id,storyboard FROM edition;
\i db/migrations/010_folders.sql
DO $$
BEGIN
 ASSERT (SELECT array_agg(id ORDER BY ordinal)='{s,b,a}' FROM placement WHERE edition='e1');
 INSERT INTO folder_type VALUES ('e1','Level',1);
 INSERT INTO stage VALUES ('e1','Level','play',1,'Play','{Scene}',false);
 UPDATE document SET kind='Level' WHERE edition='e1' AND id='s';
 UPDATE placement SET folder_type='Level' WHERE edition='e1' AND id='s';
 UPDATE placement SET holder='Level',stage='play',many=false WHERE edition='e1' AND id='a';
 BEGIN
  UPDATE placement SET holder='Level',stage='play',many=false WHERE edition='e1' AND id='b';
  ASSERT false, 'two cards in one stage';
 EXCEPTION WHEN unique_violation THEN END;
 BEGIN
  UPDATE placement SET holder='Level',stage='play',many=true WHERE edition='e1' AND id='b';
  ASSERT false, 'a stage that is not of many';
 EXCEPTION WHEN foreign_key_violation THEN END;
 BEGIN
  DELETE FROM document WHERE edition='e1' AND id='a';
  ASSERT false, 'a place without its card';
 EXCEPTION WHEN foreign_key_violation THEN END;
 UPDATE document SET title='' WHERE edition='e1' AND id='a';
END $$;
\i db/migrations/rollback/010_folders.sql
DO $$
BEGIN
 ASSERT NOT EXISTS (SELECT FROM edition e JOIN was w USING (id) WHERE e.storyboard<>w.storyboard), 'the order changed';
 ASSERT (SELECT title='s: Play' FROM document WHERE edition='e1' AND id='a');
 ASSERT (SELECT kind='Sequence' FROM document WHERE edition='e1' AND id='s');
END $$;
