import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { checkCaloricCoherence } from '../../../domain/nutrition'
import type { FoodServingInput, NormalizedFoodSeedItem } from '../../../domain/types'

export interface HouseholdServingRule {
  include: string[]
  exclude?: string[]
  servings: FoodServingInput[]
}

export interface ImportFoodsStats {
  totalFoods: number
  verifiedCount: number
  unverifiedCount: number
  servingsUpserted: number
  duplicateKeysSkipped: number
  discardedInvalid: number
  dryRun: boolean
}

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function resolveHouseholdServings(
  foodName: string,
  explicitServings: FoodServingInput[] | undefined,
  rules: HouseholdServingRule[]
): FoodServingInput[] {
  const merged = new Map<string, FoodServingInput>()

  for (const serving of explicitServings ?? []) {
    if (serving.label.trim() && serving.grams > 0) {
      merged.set(serving.label.trim().toLowerCase(), {
        label: serving.label.trim(),
        grams: serving.grams
      })
    }
  }

  if (rules.length === 0) {
    return Array.from(merged.values())
  }

  const normalizedName = normalizeMatchText(foodName)

  for (const rule of rules) {
    const matchesAllIncludes = rule.include.every((kw) =>
      normalizedName.includes(normalizeMatchText(kw))
    )
    if (!matchesAllIncludes) continue

    const matchesAnyExclude = (rule.exclude ?? []).some((kw) =>
      normalizedName.includes(normalizeMatchText(kw))
    )
    if (matchesAnyExclude) continue

    for (const serving of rule.servings) {
      const key = serving.label.trim().toLowerCase()
      if (!merged.has(key)) {
        merged.set(key, { label: serving.label.trim(), grams: serving.grams })
      }
    }
  }

  return Array.from(merged.values())
}

/**
 * Removes unreferenced demo seed-* foods when replacing with official Argenfoods/ENNyS 2 datasets.
 * Foods referenced by user recipes are preserved to respect ON DELETE RESTRICT.
 */
export async function cleanupDemoSeedFoods(
  client: PoolClient,
  dryRun = false
): Promise<{ deletedCount: number; preservedUsedInRecipes: number }> {
  const countRes = await client.query<{ deletable: string; in_recipes: string }>(
    `
      SELECT
        COUNT(*) FILTER (
          WHERE id NOT IN (SELECT ingredient_food_id FROM recipe_ingredients)
        )::text AS deletable,
        COUNT(*) FILTER (
          WHERE id IN (SELECT ingredient_food_id FROM recipe_ingredients)
        )::text AS in_recipes
      FROM foods
      WHERE external_id LIKE 'seed-%'
    `
  )

  const deletable = Number(countRes.rows[0]?.deletable ?? 0)
  const inRecipes = Number(countRes.rows[0]?.in_recipes ?? 0)

  if (!dryRun && deletable > 0) {
    await client.query(
      `
        DELETE FROM foods
        WHERE external_id LIKE 'seed-%'
          AND id NOT IN (SELECT ingredient_food_id FROM recipe_ingredients)
      `
    )
  }

  return { deletedCount: deletable, preservedUsedInRecipes: inRecipes }
}

/**
 * Removes stale foods for a given official source whose external_id is no longer in the dataset
 * (e.g., after deduplicating Argenfoods names). Preserves foods referenced in recipe_ingredients.
 */
export async function pruneStaleSourceFoods(
  client: PoolClient,
  source: string,
  activeExternalIds: string[]
): Promise<{ deletedCount: number; preservedUsedInRecipes: number }> {
  if (activeExternalIds.length === 0) {
    return { deletedCount: 0, preservedUsedInRecipes: 0 }
  }

  const countRes = await client.query<{ deletable: string; in_recipes: string }>(
    `
      SELECT
        COUNT(*) FILTER (
          WHERE id NOT IN (SELECT ingredient_food_id FROM recipe_ingredients)
        )::text AS deletable,
        COUNT(*) FILTER (
          WHERE id IN (SELECT ingredient_food_id FROM recipe_ingredients)
        )::text AS in_recipes
      FROM foods
      WHERE source = $1
        AND external_id IS NOT NULL
        AND external_id NOT LIKE 'seed-%'
        AND NOT (external_id = ANY($2::varchar[]))
    `,
    [source, activeExternalIds]
  )

  const deletable = Number(countRes.rows[0]?.deletable ?? 0)
  const inRecipes = Number(countRes.rows[0]?.in_recipes ?? 0)

  if (deletable > 0) {
    await client.query(
      `
        DELETE FROM foods
        WHERE source = $1
          AND external_id IS NOT NULL
          AND external_id NOT LIKE 'seed-%'
          AND NOT (external_id = ANY($2::varchar[]))
          AND id NOT IN (SELECT ingredient_food_id FROM recipe_ingredients)
      `,
      [source, activeExternalIds]
    )
  }

  return { deletedCount: deletable, preservedUsedInRecipes: inRecipes }
}

/**
 * Idempotently imports normalized food items (strictly per 100g) and their household servings.
 * Supports dryRun simulation and household serving enrichment rules.
 */
export async function importNormalizedFoods(
  client: PoolClient | null,
  items: NormalizedFoodSeedItem[],
  options: {
    dryRun?: boolean
    householdServingsRules?: HouseholdServingRule[]
  } = {}
): Promise<ImportFoodsStats> {
  const dryRun = Boolean(options.dryRun)
  const rules = options.householdServingsRules ?? []

  let verifiedCount = 0
  let unverifiedCount = 0
  let servingsUpserted = 0
  let duplicateKeysSkipped = 0
  let discardedInvalid = 0

  const seenKeys = new Set<string>()

  for (const item of items) {
    if (!item.name?.trim() || !item.externalId?.trim()) {
      discardedInvalid += 1
      continue
    }

    const compositeKey = `${item.source}:${item.externalId}`
    if (seenKeys.has(compositeKey)) {
      duplicateKeysSkipped += 1
      continue
    }
    seenKeys.add(compositeKey)

    const coherence = checkCaloricCoherence({
      kcal: item.kcalPer100g,
      proteinG: item.proteinPer100g,
      carbsG: item.carbsPer100g,
      fatG: item.fatPer100g,
      fiberG: item.fiberPer100g ?? null
    })

    if (coherence.isCoherent) {
      verifiedCount += 1
    } else {
      unverifiedCount += 1
    }

    const servings = resolveHouseholdServings(item.name, item.servings, rules)

    if (dryRun) {
      servingsUpserted += servings.length
      continue
    }

    if (!client) {
      throw new Error('PoolClient is required when dryRun is false')
    }

    const foodRes = await client.query<{ id: string }>(
      `
        INSERT INTO foods (
          id,
          name,
          brand,
          barcode,
          source,
          external_id,
          is_recipe,
          is_verified,
          kcal_per_100g,
          protein_per_100g,
          carbs_per_100g,
          fat_per_100g,
          fiber_per_100g,
          extra_nutrients
        )
        VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7, $8, $9, $10, $11, $12, $13::jsonb)
        ON CONFLICT (source, external_id) WHERE external_id IS NOT NULL
        DO UPDATE SET
          name = EXCLUDED.name,
          brand = EXCLUDED.brand,
          barcode = EXCLUDED.barcode,
          is_verified = EXCLUDED.is_verified,
          kcal_per_100g = EXCLUDED.kcal_per_100g,
          protein_per_100g = EXCLUDED.protein_per_100g,
          carbs_per_100g = EXCLUDED.carbs_per_100g,
          fat_per_100g = EXCLUDED.fat_per_100g,
          fiber_per_100g = EXCLUDED.fiber_per_100g,
          extra_nutrients = EXCLUDED.extra_nutrients
        RETURNING id
      `,
      [
        randomUUID(),
        item.name.trim(),
        item.brand?.trim() ?? null,
        item.barcode?.trim() ?? null,
        item.source,
        item.externalId,
        coherence.isCoherent,
        item.kcalPer100g,
        item.proteinPer100g,
        item.carbsPer100g,
        item.fatPer100g,
        item.fiberPer100g ?? null,
        JSON.stringify(item.extraNutrients ?? {})
      ]
    )

    const foodId = foodRes.rows[0]?.id
    if (!foodId || servings.length === 0) {
      continue
    }

    for (const serving of servings) {
      await client.query(
        `
          INSERT INTO food_servings (id, food_id, label, grams)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (food_id, label)
          DO UPDATE SET grams = EXCLUDED.grams
        `,
        [randomUUID(), foodId, serving.label, serving.grams]
      )
      servingsUpserted += 1
    }
  }

  return {
    totalFoods: verifiedCount + unverifiedCount,
    verifiedCount,
    unverifiedCount,
    servingsUpserted,
    duplicateKeysSkipped,
    discardedInvalid,
    dryRun
  }
}
