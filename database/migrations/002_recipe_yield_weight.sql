-- 002_recipe_yield_weight.sql
-- Optional final cooked/prepared weight for recipes so per-100g macros reflect water loss or absorption

ALTER TABLE foods
    ADD COLUMN yield_weight_g NUMERIC(7,2)
    CHECK (yield_weight_g IS NULL OR yield_weight_g > 0);
