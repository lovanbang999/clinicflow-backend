-- Search inside text (pg_trgm) and without Vietnamese accents (unaccent).
-- Runs first: the indexes of the next migration need pg_trgm.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
