-- 004_etapa8_search_and_sources.sql
-- Adds Spanish FTS GIN index for tokenized accent-insensitive search and expands foods.source check constraint

ALTER TABLE foods
  DROP CONSTRAINT IF EXISTS foods_source_check;

ALTER TABLE foods
  ADD CONSTRAINT foods_source_check
  CHECK (source IN ('ARGENFOODS', 'ENNYS2', 'EVERYDAY', 'OFF', 'USDA', 'FATSECRET', 'CUSTOM'));

CREATE INDEX IF NOT EXISTS idx_foods_name_brand_fts
  ON foods USING gin (
    to_tsvector('spanish', immutable_unaccent(name || ' ' || COALESCE(brand, '')))
  );
