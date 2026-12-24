-- A manuscript (product) takes place in one world. Knowledge scoped world=ID
-- applies to every manuscript in that world.
CREATE TABLE IF NOT EXISTS world (
 id text PRIMARY KEY, title text NOT NULL, removed boolean NOT NULL DEFAULT false
);
ALTER TABLE product ADD COLUMN IF NOT EXISTS world text REFERENCES world;
ALTER TABLE product ADD COLUMN IF NOT EXISTS removed boolean NOT NULL DEFAULT false;
-- Manuscripts that shared a setting term share a world. Others get their own.
INSERT INTO world(id,title)
 SELECT DISTINCT ON (key) md5('world:'||key), name FROM (
  SELECT coalesce(t.term,p.id) AS key,
   coalesce(initcap(replace(substr(t.term,9),'-',' ')),p.title) AS name
  FROM product p LEFT JOIN LATERAL
   (SELECT min(x) AS term FROM unnest(p.context) x WHERE x LIKE 'setting=%') t ON true
  WHERE p.world IS NULL
 ) q ORDER BY key ON CONFLICT DO NOTHING;
UPDATE product p SET world=md5('world:'||coalesce(
  (SELECT min(x) FROM unnest(p.context) x WHERE x LIKE 'setting=%'),p.id)) WHERE world IS NULL;
ALTER TABLE product ALTER COLUMN world SET NOT NULL;
