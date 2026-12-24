-- Give renamed things their old IDs. Anything made since keeps its slug.
CREATE TEMP TABLE swap AS SELECT kind,product,now a,was b FROM renamed;
CREATE UNIQUE INDEX ON swap(kind,product,a);
-- Files uploaded since go by the key they are stored under.
INSERT INTO swap SELECT 'asset','',id,key FROM asset WHERE id<>key ON CONFLICT DO NOTHING;
ANALYZE swap;
SELECT rename_ids();
DROP TABLE swap,renamed;
DROP FUNCTION rename_ids,swap_parts,swap_scopes,swapped;
DROP SEQUENCE asset_number,comment_number,reading_number;
ALTER TABLE asset DROP COLUMN key;
