-- Tiers arrive without touching characters, and rolling back leaves none behind.
INSERT INTO document(edition,id,version,kind,title,synopsis,notes,subject,removed,scopes,profile,parts)
 VALUES (NULL,'mara',1,'Character','Mara','','','',false,'{*}','{"role":"Pilot"}','[]');
\i db/migrations/012_importance.sql
DO $$
BEGIN
 ASSERT (SELECT array_agg(id ORDER BY rank)='{lead,major,minor,incidental}' FROM importance);
 ASSERT (SELECT profile='{"role":"Pilot"}' FROM document WHERE id='mara');
 UPDATE document SET profile=profile||'{"importance":"lead"}' WHERE id='mara';
END $$;
\i db/migrations/rollback/012_importance.sql
DO $$
BEGIN
 ASSERT (SELECT profile='{"role":"Pilot"}' FROM document WHERE id='mara');
END $$;
