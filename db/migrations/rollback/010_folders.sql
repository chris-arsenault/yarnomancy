-- Typed folders become plain ones and keep their cards. Stage names go into empty titles.
ALTER TABLE edition ADD COLUMN storyboard jsonb NOT NULL DEFAULT '[]';
UPDATE edition e SET storyboard=coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
  'id',p.id,'page',p.page,'parent',coalesce(p.parent,''),'mode',p.mode,'guard',p.guard))
  ||CASE WHEN p.game IS NULL THEN '{}' ELSE jsonb_build_object('game',p.game) END ORDER BY p.ordinal)
 FROM placement p WHERE p.edition=e.id),'[]');
SET CONSTRAINTS ALL IMMEDIATE;
UPDATE document d SET title=f.title||': '||s.display
 FROM placement p JOIN stage s ON (s.edition,s.folder_type,s.id)=(p.edition,p.holder,p.stage)
 JOIN placement h ON (h.edition,h.id)=(p.edition,p.parent)
 JOIN document f ON (f.edition,f.id)=(h.edition,h.page)
 WHERE (d.edition,d.id)=(p.edition,p.page) AND d.title='';
UPDATE document d SET kind='Sequence',fields='{}' FROM folder_type t WHERE (t.edition,t.name)=(d.edition,d.kind);
DROP TABLE placement,stage,folder_type;
