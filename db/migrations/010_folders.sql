-- Each edition says what kinds of folder it has and what goes in them. A place in
-- the story is a row, and the database holds a stage to one card unless it takes many.
CREATE TABLE folder_type (
 edition text NOT NULL REFERENCES edition ON UPDATE CASCADE ON DELETE CASCADE,
 name text NOT NULL, ordinal int NOT NULL, fields text[] NOT NULL DEFAULT '{}',
 PRIMARY KEY (edition,name)
);
CREATE TABLE stage (
 edition text NOT NULL, folder_type text NOT NULL, id text NOT NULL, ordinal int NOT NULL,
 display text NOT NULL, kinds text[] NOT NULL CHECK (kinds<>'{}'), many boolean NOT NULL,
 PRIMARY KEY (edition,folder_type,id), UNIQUE (edition,folder_type,id,many),
 FOREIGN KEY (edition,folder_type) REFERENCES folder_type ON UPDATE CASCADE ON DELETE CASCADE
);
-- folder_type is what this place is, when it is a typed folder. holder is the type
-- of the folder it is in. Saves replace the rows together, so checks wait for commit.
CREATE TABLE placement (
 edition text NOT NULL REFERENCES edition ON UPDATE CASCADE ON DELETE CASCADE,
 id text NOT NULL, page text NOT NULL, parent text, ordinal int NOT NULL,
 mode text NOT NULL, guard text NOT NULL, game jsonb,
 folder_type text, holder text, stage text, many boolean,
 PRIMARY KEY (edition,id), UNIQUE (edition,id,folder_type),
 CHECK (num_nulls(holder,stage,many) IN (0,3)), CHECK (holder IS NULL OR parent IS NOT NULL),
 FOREIGN KEY (edition,page) REFERENCES document(edition,id) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY (edition,parent) REFERENCES placement(edition,id) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY (edition,folder_type) REFERENCES folder_type ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY (edition,parent,holder) REFERENCES placement(edition,id,folder_type) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY (edition,holder,stage,many) REFERENCES stage(edition,folder_type,id,many) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX one_card_in_a_stage ON placement (edition,parent,stage) WHERE NOT many;
CREATE INDEX placement_page ON placement (edition,page);

-- Existing folders have no type, and hold what they held.
INSERT INTO placement(edition,id,page,parent,ordinal,mode,guard,game)
 SELECT e.id,o->>'id',o->>'page',nullif(o->>'parent',''),n,coalesce(o->>'mode','ordered'),coalesce(o->>'guard',''),nullif(o->'game','null')
 FROM edition e CROSS JOIN LATERAL jsonb_array_elements(e.storyboard) WITH ORDINALITY x(o,n);
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE edition DROP COLUMN storyboard;
