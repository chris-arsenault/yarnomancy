-- How much story a character carries. Writers edit these rows, and a
-- character's profile holds the ID of one.
CREATE TABLE importance (
 id text PRIMARY KEY,
 name text NOT NULL CHECK (name<>''),
 rank integer NOT NULL,
 description text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX importance_name ON importance (lower(name));
INSERT INTO importance VALUES
 ('lead','Lead',10,'The story is about them'),
 ('major','Major',20,'Their choices change what happens'),
 ('minor','Minor',30,'A recognisable person with a limited job'),
 ('incidental','Incidental',40,'Exists for a moment or a function');
