-- 003_unaccent_search.sql
-- Enables accent-insensitive Spanish search (unaccent + pg_trgm) and normalizes cached extra_nutrients keys to camelCase

CREATE EXTENSION IF NOT EXISTS unaccent;

-- PostgreSQL's built-in unaccent(text) is STABLE; an IMMUTABLE wrapper is required for GIN functional indexes
CREATE OR REPLACE FUNCTION immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
AS $$
  SELECT public.unaccent('public.unaccent', $1);
$$;

CREATE INDEX IF NOT EXISTS idx_foods_name_unaccent_trgm
  ON foods USING gin (immutable_unaccent(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_foods_brand_unaccent_trgm
  ON foods USING gin (immutable_unaccent(COALESCE(brand, '')) gin_trgm_ops);

-- Migrate any previously cached snake_case keys in extra_nutrients to camelCase
UPDATE foods
SET extra_nutrients = (
  (extra_nutrients - ARRAY[
    'sodium_mg', 'calcium_mg', 'iron_mg', 'potassium_mg',
    'vitamin_c_mg', 'sugars_g', 'saturated_fat_g', 'cholesterol_mg', 'trans_fat_g'
  ])
  || jsonb_strip_nulls(jsonb_build_object(
    'sodiumMg', extra_nutrients->'sodium_mg',
    'calciumMg', extra_nutrients->'calcium_mg',
    'ironMg', extra_nutrients->'iron_mg',
    'potassiumMg', extra_nutrients->'potassium_mg',
    'vitaminCMg', extra_nutrients->'vitamin_c_mg',
    'sugarsG', extra_nutrients->'sugars_g',
    'saturatedFatG', extra_nutrients->'saturated_fat_g',
    'cholesterolMg', extra_nutrients->'cholesterol_mg',
    'transFatG', extra_nutrients->'trans_fat_g'
  ))
)
WHERE extra_nutrients ?| ARRAY[
  'sodium_mg', 'calcium_mg', 'iron_mg', 'potassium_mg',
  'vitamin_c_mg', 'sugars_g', 'saturated_fat_g', 'cholesterol_mg', 'trans_fat_g'
];
