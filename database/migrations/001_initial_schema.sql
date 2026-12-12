-- 001_initial_schema.sql
-- Initial PostgreSQL 17 schema for MacroTracker

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE user_profile (
    id              UUID PRIMARY KEY,
    sex             VARCHAR(10) NOT NULL CHECK (sex IN ('MALE', 'FEMALE')),
    birth_date      DATE NOT NULL,
    height_cm       SMALLINT NOT NULL CHECK (height_cm BETWEEN 100 AND 250),
    activity_level  VARCHAR(20) NOT NULL CHECK (activity_level IN ('SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE')),
    meal_slots      JSONB NOT NULL DEFAULT '["Desayuno", "Almuerzo", "Merienda", "Cena"]'::jsonb,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE nutrition_goals (
    id                  UUID PRIMARY KEY,
    goal_type           VARCHAR(20) NOT NULL CHECK (goal_type IN ('CUT', 'BULK', 'MAINTAIN', 'RECOMP')),
    weekly_rate_kg      NUMERIC(3,2) NOT NULL DEFAULT 0.00,
    target_kcal         INTEGER NOT NULL CHECK (target_kcal > 0),
    target_protein_g    NUMERIC(5,1) NOT NULL CHECK (target_protein_g >= 0),
    target_carbs_g      NUMERIC(5,1) NOT NULL CHECK (target_carbs_g >= 0),
    target_fat_g        NUMERIC(5,1) NOT NULL CHECK (target_fat_g >= 0),
    start_date          DATE NOT NULL,
    end_date            DATE,
    CHECK (end_date IS NULL OR end_date >= start_date)
);

-- At most one active nutrition goal (end_date IS NULL)
CREATE UNIQUE INDEX idx_nutrition_goals_single_active
    ON nutrition_goals ((1))
    WHERE end_date IS NULL;

CREATE INDEX idx_nutrition_goals_dates
    ON nutrition_goals (start_date DESC, end_date);

CREATE TABLE weight_logs (
    id              UUID PRIMARY KEY,
    logged_date     DATE UNIQUE NOT NULL,
    weight_kg       NUMERIC(5,2) NOT NULL CHECK (weight_kg > 0 AND weight_kg < 500),
    notes           TEXT
);

CREATE TABLE foods (
    id                  UUID PRIMARY KEY,
    name                VARCHAR(255) NOT NULL,
    brand               VARCHAR(150),
    barcode             VARCHAR(50),
    source              VARCHAR(30) NOT NULL CHECK (source IN ('ARGENFOODS', 'ENNYS2', 'OFF', 'USDA', 'CUSTOM')),
    external_id         VARCHAR(100),
    is_recipe           BOOLEAN NOT NULL DEFAULT FALSE,
    is_verified         BOOLEAN NOT NULL DEFAULT TRUE,
    kcal_per_100g       NUMERIC(6,2) NOT NULL CHECK (kcal_per_100g >= 0),
    protein_per_100g    NUMERIC(5,2) NOT NULL CHECK (protein_per_100g >= 0),
    carbs_per_100g      NUMERIC(5,2) NOT NULL CHECK (carbs_per_100g >= 0),
    fat_per_100g        NUMERIC(5,2) NOT NULL CHECK (fat_per_100g >= 0),
    fiber_per_100g      NUMERIC(5,2) CHECK (fiber_per_100g IS NULL OR fiber_per_100g >= 0),
    extra_nutrients     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_foods_barcode
    ON foods (barcode)
    WHERE barcode IS NOT NULL;

CREATE UNIQUE INDEX idx_foods_source_external_id
    ON foods (source, external_id)
    WHERE external_id IS NOT NULL;

CREATE INDEX idx_foods_name_trgm
    ON foods USING gin (name gin_trgm_ops);

CREATE TABLE food_servings (
    id              UUID PRIMARY KEY,
    food_id         UUID NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
    label           VARCHAR(100) NOT NULL,
    grams           NUMERIC(6,2) NOT NULL CHECK (grams > 0)
);

CREATE INDEX idx_food_servings_food_id
    ON food_servings (food_id);

CREATE UNIQUE INDEX idx_food_servings_food_label
    ON food_servings (food_id, label);

CREATE TABLE recipe_ingredients (
    recipe_food_id      UUID NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
    ingredient_food_id  UUID NOT NULL REFERENCES foods(id) ON DELETE RESTRICT,
    grams               NUMERIC(7,2) NOT NULL CHECK (grams > 0),
    PRIMARY KEY (recipe_food_id, ingredient_food_id),
    CHECK (recipe_food_id <> ingredient_food_id)
);

CREATE TABLE food_logs (
    id                  UUID PRIMARY KEY,
    logged_date         DATE NOT NULL,
    meal_slot           VARCHAR(50) NOT NULL,
    food_id             UUID REFERENCES foods(id) ON DELETE SET NULL,
    food_name_snapshot  VARCHAR(255) NOT NULL,
    quantity_g          NUMERIC(7,2) NOT NULL CHECK (quantity_g > 0),
    kcal_snapshot       NUMERIC(7,2) NOT NULL CHECK (kcal_snapshot >= 0),
    protein_snapshot    NUMERIC(6,2) NOT NULL CHECK (protein_snapshot >= 0),
    carbs_snapshot      NUMERIC(6,2) NOT NULL CHECK (carbs_snapshot >= 0),
    fat_snapshot        NUMERIC(6,2) NOT NULL CHECK (fat_snapshot >= 0),
    logged_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_food_logs_date
    ON food_logs (logged_date);

CREATE INDEX idx_food_logs_food_id
    ON food_logs (food_id)
    WHERE food_id IS NOT NULL;
