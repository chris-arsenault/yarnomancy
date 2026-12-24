-- What a scene is for, and what a first-time reader made of the story.
ALTER TABLE document ADD COLUMN purpose jsonb;
CREATE TABLE reading (
 id text PRIMARY KEY, edition text NOT NULL REFERENCES edition, name text NOT NULL,
 head bigint NOT NULL, route text[] NOT NULL, stops text[] NOT NULL,
 opened integer NOT NULL DEFAULT 0, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON reading(edition);
CREATE TABLE reading_note (
 reading text REFERENCES reading ON DELETE CASCADE, stop integer,
 author text NOT NULL, happening text NOT NULL, wondering text NOT NULL,
 expecting text NOT NULL, stumbled text NOT NULL, held text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(reading,stop)
);
