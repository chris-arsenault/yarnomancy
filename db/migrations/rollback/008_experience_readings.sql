-- Keep invitations and reader notes intact. Archive these readings before rollback.
DO $$
BEGIN
 IF EXISTS (SELECT FROM reading WHERE performance IS NOT NULL) THEN
   RAISE EXCEPTION 'Experience readings exist. Archive them before rollback.';
 END IF;
END $$;
ALTER TABLE reading DROP COLUMN performance;
