-- A frozen comic with a reused page, shared speaker and anchored feedback.
INSERT INTO world (id,title) VALUES ('w','Island');
INSERT INTO product (id,title,context,world) VALUES ('m','Crossing','{setting=island}','w');
INSERT INTO edition VALUES ('e','m','Proof',true,1);
INSERT INTO revision (id,edition,author,summary) VALUES (1,'e','Writer','Proof');
INSERT INTO page (version,id,kind,title,synopsis,notes,scopes) VALUES
 (1,'c','Comic','Pier','','','{}'),(1,'s','Character','Lee','','','{setting=island}');
INSERT INTO part (version,page,id,ordinal,kind,body,speaker,direction,crop,caption,cue,guard,refs)
 VALUES (1,'c','p',0,'panel','Water','','','{}','Morning','','','{}');
INSERT INTO balloon VALUES (1,'c','p',0,'s','There!',17,49);
INSERT INTO placement VALUES (1,'a',0,'','',1,'c'),(1,'b',1,'','',1,'c');
INSERT INTO library VALUES ('s',1);
INSERT INTO reference_set VALUES (1,'s',1);
INSERT INTO finding VALUES ('f','e',1,'a','c','p','','There!','{}','Proof','open',NULL);
INSERT INTO response(finding,author,body,addressed) VALUES ('f','Reader','Yes',1);
\i db/migrations/005_working_pages.sql
DO $$
BEGIN
 ASSERT (SELECT count(*)=2 FROM document);
 ASSERT (SELECT parts#>>'{0,balloons,0,body}'='There!' FROM document WHERE id='c');
 ASSERT (SELECT jsonb_array_length(storyboard)=2 AND pinned#>>'{0,scopes,0}'='product=m' FROM edition);
 ASSERT (SELECT part='p' FROM finding);
END $$;
\i db/migrations/rollback/005_working_pages.sql
DO $$
BEGIN
 ASSERT (SELECT x=17 AND y=49 AND body='There!' FROM balloon);
 ASSERT (SELECT addressed=1 FROM response);
 ASSERT (SELECT context='{setting=island}' FROM product);
 ASSERT (SELECT count(*)=2 FROM placement);
END $$;
