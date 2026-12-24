-- Layouts supply the editor and passage vocabulary. Definitions add text fields.
CREATE TABLE page_kind (
 name text PRIMARY KEY, layout text NOT NULL, fields text[] NOT NULL DEFAULT '{}'
);
INSERT INTO page_kind(name,layout,fields) VALUES
 ('Collectible','Generic','{Collection,Number}'),
 ('Magazine','Prose','{Publication,Issue,Date,Byline}'),
 ('Audio tape','Generic','{Speaker,Date,Duration}'),
 ('Dog tag','Generic','{Name,Role,Date}'),
 ('Oral history','Generic','{Name,Role,Date}'),
 ('Exhibit label','Generic','{Exhibit,Origin,Date}'),
 ('Gallery intro','Interlude','{Gallery}'),
 ('Guide entry','Prose','{Section}'),
 ('Floor plan','Illustration','{Gallery,Legend}'),
 ('Ending','Interlude','{}');
ALTER TABLE document ADD COLUMN fields jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN audio text REFERENCES asset;
