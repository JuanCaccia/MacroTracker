import { randomUUID } from 'node:crypto'
import { calculateMacrosForGrams, roundTo } from '../../domain/nutrition'
import type { CalendarDate } from '../../domain/types'
import { query, withTransaction } from '../utils/db'
import type { DailyAdherencePointDTO, FoodLogDTO } from '../utils/tracker-types'
import { badRequest, notFound } from '../utils/validation'

interface FoodLogRow {
  id: string
  logged_date: CalendarDate
  meal_slot: string
  food_id: string | null
  food_name_snapshot: string
  quantity_g: string
  kcal_snapshot: string
  protein_snapshot: string
  carbs_snapshot: string
  fat_snapshot: string
  logged_at: Date | string
}

interface FoodNutritionRow {
  id: string
  name: string
  brand: string | null
  kcal_per_100g: string
  protein_per_100g: string
  carbs_per_100g: string
  fat_per_100g: string
  fiber_per_100g: string | null
}

interface DailyTotalRow {
  logged_date: CalendarDate
  kcal: string
  protein_g: string
  carbs_g: string
  fat_g: string
}

function mapFoodLogRow(row: FoodLogRow): FoodLogDTO {
  return {
    id: row.id,
    loggedDate: row.logged_date,
    mealSlot: row.meal_slot,
    foodId: row.food_id,
    foodNameSnapshot: row.food_name_snapshot,
    quantityG: Number(row.quantity_g),
    kcalSnapshot: Number(row.kcal_snapshot),
    proteinSnapshot: Number(row.protein_snapshot),
    carbsSnapshot: Number(row.carbs_snapshot),
    fatSnapshot: Number(row.fat_snapshot),
    loggedAt: row.logged_at instanceof Date ? row.logged_at.toISOString() : String(row.logged_at)
  }
}

export async function listFoodLogsByDate(date: CalendarDate): Promise<FoodLogDTO[]> {
  const res = await query<FoodLogRow>(
    `
      SELECT *
      FROM food_logs
      WHERE logged_date = $1
      ORDER BY logged_at ASC, id ASC
    `,
    [date]
  )
  return res.rows.map(mapFoodLogRow)
}

export async function listDailyNutritionTotals(
  fromDate: CalendarDate,
  toDate: CalendarDate
): Promise<DailyAdherencePointDTO[]> {
  const res = await query<DailyTotalRow>(
    `
      SELECT
        logged_date,
        ROUND(SUM(kcal_snapshot)::numeric, 2)::text AS kcal,
        ROUND(SUM(protein_snapshot)::numeric, 2)::text AS protein_g,
        ROUND(SUM(carbs_snapshot)::numeric, 2)::text AS carbs_g,
        ROUND(SUM(fat_snapshot)::numeric, 2)::text AS fat_g
      FROM food_logs
      WHERE logged_date >= $1 AND logged_date <= $2
      GROUP BY logged_date
      ORDER BY logged_date ASC
    `,
    [fromDate, toDate]
  )

  return res.rows.map((row) => ({
    date: row.logged_date,
    kcal: Number(row.kcal),
    proteinG: Number(row.protein_g),
    carbsG: Number(row.carbs_g),
    fatG: Number(row.fat_g)
  }))
}

export interface CreateFoodLogInput {
  loggedDate: CalendarDate
  mealSlot: string
  foodId: string
  quantityG?: number
  servingId?: string
  servingsCount?: number
}

/**
 * Logs a food entry with immutable name & macro snapshots calculated at log time.
 */
export async function createFoodLog(input: CreateFoodLogInput): Promise<FoodLogDTO> {
  return withTransaction(async (client) => {
    const foodRes = await client.query<FoodNutritionRow>(
      `
        SELECT id, name, brand, kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g
        FROM foods
        WHERE id = $1
      `,
      [input.foodId]
    )

    const food = foodRes.rows[0]
    if (!food) {
      throw notFound('Food not found')
    }

    let resolvedQuantityG: number
    if (input.servingId) {
      const servingRes = await client.query<{ grams: string }>(
        'SELECT grams FROM food_servings WHERE id = $1 AND food_id = $2',
        [input.servingId, input.foodId]
      )
      const serving = servingRes.rows[0]
      if (!serving) {
        throw badRequest('Selected serving does not belong to this food')
      }
      const multiplier = input.servingsCount ?? 1
      resolvedQuantityG = roundTo(Number(serving.grams) * multiplier, 2)
    } else if (input.quantityG !== undefined) {
      resolvedQuantityG = roundTo(input.quantityG, 2)
    } else {
      throw badRequest('Either quantityG or servingId must be provided')
    }

    if (resolvedQuantityG <= 0 || resolvedQuantityG > 99999.99) {
      throw badRequest('Resolved quantityG must be between 0.01 and 99999.99')
    }

    const macros = calculateMacrosForGrams(
      {
        kcal: Number(food.kcal_per_100g),
        proteinG: Number(food.protein_per_100g),
        carbsG: Number(food.carbs_per_100g),
        fatG: Number(food.fat_per_100g),
        fiberG: food.fiber_per_100g !== null ? Number(food.fiber_per_100g) : null
      },
      resolvedQuantityG
    )

    if (
      macros.kcal > 99999.99 ||
      macros.proteinG > 9999.99 ||
      macros.carbsG > 9999.99 ||
      macros.fatG > 9999.99
    ) {
      throw badRequest('Calculated nutritional values for this quantity exceed allowed limits')
    }

    const snapshotName = food.brand ? `${food.name} (${food.brand})` : food.name

    const inserted = await client.query<FoodLogRow>(
      `
        INSERT INTO food_logs (
          id,
          logged_date,
          meal_slot,
          food_id,
          food_name_snapshot,
          quantity_g,
          kcal_snapshot,
          protein_snapshot,
          carbs_snapshot,
          fat_snapshot
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *
      `,
      [
        randomUUID(),
        input.loggedDate,
        input.mealSlot,
        food.id,
        snapshotName.slice(0, 255),
        resolvedQuantityG,
        macros.kcal,
        macros.proteinG,
        macros.carbsG,
        macros.fatG
      ]
    )

    return mapFoodLogRow(inserted.rows[0]!)
  })
}

export interface CreateQuickFoodLogInput {
  loggedDate: CalendarDate
  mealSlot: string
  name: string
  kcal: number
  proteinG?: number
  carbsG?: number
  fatG?: number
  quantityG?: number
}

/**
 * Logs an ad-hoc estimated entry directly into food_logs with food_id = NULL
 * without adding a new item to the foods catalog.
 */
export async function createQuickFoodLog(input: CreateQuickFoodLogInput): Promise<FoodLogDTO> {
  const quantityG = roundTo(input.quantityG ?? 100, 2)
  if (quantityG <= 0) {
    throw badRequest('quantityG must be positive')
  }

  const inserted = await query<FoodLogRow>(
    `
      INSERT INTO food_logs (
        id,
        logged_date,
        meal_slot,
        food_id,
        food_name_snapshot,
        quantity_g,
        kcal_snapshot,
        protein_snapshot,
        carbs_snapshot,
        fat_snapshot
      )
      VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `,
    [
      randomUUID(),
      input.loggedDate,
      input.mealSlot,
      input.name.trim().slice(0, 255),
      quantityG,
      roundTo(input.kcal, 2),
      roundTo(input.proteinG ?? 0, 2),
      roundTo(input.carbsG ?? 0, 2),
      roundTo(input.fatG ?? 0, 2)
    ]
  )

  return mapFoodLogRow(inserted.rows[0]!)
}

export interface UpdateFoodLogInput {
  mealSlot?: string
  quantityG?: number
}

/**
 * Updates meal_slot and/or quantity_g while strictly preserving the historical snapshot ratios
 * (so editing a food in the catalog never retroactively alters past diary logs).
 */
export async function updateFoodLog(id: string, input: UpdateFoodLogInput): Promise<FoodLogDTO> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<FoodLogRow>(
      'SELECT * FROM food_logs WHERE id = $1 FOR UPDATE',
      [id]
    )
    const existing = existingRes.rows[0]
    if (!existing) {
      throw notFound('Food log entry not found')
    }

    const nextMealSlot = input.mealSlot ?? existing.meal_slot
    const currentQty = Number(existing.quantity_g)
    const nextQty = input.quantityG !== undefined ? roundTo(input.quantityG, 2) : currentQty

    let nextKcal = Number(existing.kcal_snapshot)
    let nextProtein = Number(existing.protein_snapshot)
    let nextCarbs = Number(existing.carbs_snapshot)
    let nextFat = Number(existing.fat_snapshot)

    if (input.quantityG !== undefined && currentQty > 0) {
      const scale = nextQty / currentQty
      nextKcal = roundTo(nextKcal * scale, 2)
      nextProtein = roundTo(nextProtein * scale, 2)
      nextCarbs = roundTo(nextCarbs * scale, 2)
      nextFat = roundTo(nextFat * scale, 2)

      if (
        nextKcal > 99999.99 ||
        nextProtein > 9999.99 ||
        nextCarbs > 9999.99 ||
        nextFat > 9999.99
      ) {
        throw badRequest('Scaled nutritional values for this quantity exceed allowed limits')
      }
    }

    const updated = await client.query<FoodLogRow>(
      `
        UPDATE food_logs
        SET
          meal_slot = $2,
          quantity_g = $3,
          kcal_snapshot = $4,
          protein_snapshot = $5,
          carbs_snapshot = $6,
          fat_snapshot = $7
        WHERE id = $1
        RETURNING *
      `,
      [id, nextMealSlot, nextQty, nextKcal, nextProtein, nextCarbs, nextFat]
    )

    return mapFoodLogRow(updated.rows[0]!)
  })
}

export async function deleteFoodLog(id: string): Promise<void> {
  const res = await query('DELETE FROM food_logs WHERE id = $1', [id])
  if (res.rowCount === 0) {
    throw notFound('Food log entry not found')
  }
}
