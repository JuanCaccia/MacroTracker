import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { checkCaloricCoherence } from '../../../domain/nutrition'
import type { NormalizedFoodSeedItem } from '../../../domain/types'

export interface ImportFoodsStats {
  totalFoods: number
  servingsUpserted: number
  unverifiedCount: number
}

/**
 * Idempotently imports normalized food items (strictly per 100g) and their household servings.
 * Designed to be reused by both the development seed and future Argenfoods UNLu / ENNyS 2 importers.
 */
export async function importNormalizedFoods(
  client: PoolClient,
  items: NormalizedFoodSeedItem[]
): Promise<ImportFoodsStats> {
  let servingsUpserted = 0
  let unverifiedCount = 0

  for (const item of items) {
    const coherence = checkCaloricCoherence({
      kcal: item.kcalPer100g,
      proteinG: item.proteinPer100g,
      carbsG: item.carbsPer100g,
      fatG: item.fatPer100g,
      fiberG: item.fiberPer100g ?? null
    })

    if (!coherence.isCoherent) {
      unverifiedCount += 1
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
    if (!foodId || !item.servings?.length) {
      continue
    }

    for (const serving of item.servings) {
      await client.query(
        `
          INSERT INTO food_servings (id, food_id, label, grams)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (food_id, label)
          DO UPDATE SET grams = EXCLUDED.grams
        `,
        [randomUUID(), foodId, serving.label.trim(), serving.grams]
      )
      servingsUpserted += 1
    }
  }

  return {
    totalFoods: items.length,
    servingsUpserted,
    unverifiedCount
  }
}
