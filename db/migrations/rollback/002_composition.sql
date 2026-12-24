DROP TABLE IF EXISTS balloon;
ALTER TABLE part DROP COLUMN IF EXISTS height;
ALTER TABLE part DROP COLUMN IF EXISTS span;
ALTER TABLE part DROP COLUMN IF EXISTS event;
ALTER TABLE part DROP COLUMN IF EXISTS passages;
ALTER TABLE part DROP COLUMN IF EXISTS destination;
DROP TABLE IF EXISTS plan_page;
-- Links that use this relation cannot outlive it.
DELETE FROM link WHERE verb='inspired by';
DELETE FROM relation WHERE name='inspired by';
