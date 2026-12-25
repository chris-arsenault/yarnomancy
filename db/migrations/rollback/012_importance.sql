-- Earlier versions refuse profile fields they do not know.
UPDATE document SET profile=profile-'importance' WHERE profile ? 'importance';
DROP TABLE importance;
