import { randomUUID } from 'node:crypto'
import { addDays, compareCalendarDates } from '../../domain/date'
import { roundTo } from '../../domain/nutrition'
import type { ActivityLevel, CalendarDate, GoalType, Sex } from '../../domain/types'
import { query, withTransaction } from '../utils/db'
import {
  DEFAULT_MEAL_SLOTS,
  type CreateNutritionGoalInput,
  type NutritionGoalDTO,
  type UpsertUserProfileInput,
  type UserProfileDTO
} from '../utils/tracker-types'
import { badRequest } from '../utils/validation'

interface UserProfileRow {
  id: string
  sex: Sex
  birth_date: CalendarDate
  height_cm: number
  activity_level: ActivityLevel
  meal_slots: string[]
  updated_at: Date | string
}

interface NutritionGoalRow {
  id: string
  goal_type: GoalType
  weekly_rate_kg: string
  target_kcal: number
  target_protein_g: string
  target_carbs_g: string
  target_fat_g: string
  start_date: CalendarDate
  end_date: CalendarDate | null
}

function mapProfileRow(row: UserProfileRow): UserProfileDTO {
  const slots =
    Array.isArray(row.meal_slots) && row.meal_slots.length > 0
      ? row.meal_slots.map((s) => String(s))
      : [...DEFAULT_MEAL_SLOTS]

  return {
    id: row.id,
    sex: row.sex,
    birthDate: row.birth_date,
    heightCm: Number(row.height_cm),
    activityLevel: row.activity_level,
    mealSlots: slots,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at)
  }
}

function mapGoalRow(row: NutritionGoalRow): NutritionGoalDTO {
  return {
    id: row.id,
    goalType: row.goal_type,
    weeklyRateKg: Number(row.weekly_rate_kg),
    targetKcal: Number(row.target_kcal),
    targetProteinG: Number(row.target_protein_g),
    targetCarbsG: Number(row.target_carbs_g),
    targetFatG: Number(row.target_fat_g),
    startDate: row.start_date,
    endDate: row.end_date
  }
}

export async function getUserProfile(): Promise<UserProfileDTO | null> {
  const res = await query<UserProfileRow>(
    'SELECT * FROM user_profile ORDER BY updated_at DESC LIMIT 1'
  )
  const row = res.rows[0]
  return row ? mapProfileRow(row) : null
}

export async function upsertUserProfile(input: UpsertUserProfileInput): Promise<UserProfileDTO> {
  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM user_profile ORDER BY updated_at DESC LIMIT 1'
    )

    if (existing.rows[0]) {
      const updated = await client.query<UserProfileRow>(
        `
          UPDATE user_profile
          SET
            sex = $2,
            birth_date = $3,
            height_cm = $4,
            activity_level = $5,
            meal_slots = $6::jsonb,
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [
          existing.rows[0].id,
          input.sex,
          input.birthDate,
          Math.round(input.heightCm),
          input.activityLevel,
          JSON.stringify(input.mealSlots)
        ]
      )
      return mapProfileRow(updated.rows[0]!)
    }

    const inserted = await client.query<UserProfileRow>(
      `
        INSERT INTO user_profile (id, sex, birth_date, height_cm, activity_level, meal_slots)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        RETURNING *
      `,
      [
        randomUUID(),
        input.sex,
        input.birthDate,
        Math.round(input.heightCm),
        input.activityLevel,
        JSON.stringify(input.mealSlots)
      ]
    )
    return mapProfileRow(inserted.rows[0]!)
  })
}

export async function getActiveGoal(): Promise<NutritionGoalDTO | null> {
  const res = await query<NutritionGoalRow>(
    'SELECT * FROM nutrition_goals WHERE end_date IS NULL LIMIT 1'
  )
  const row = res.rows[0]
  return row ? mapGoalRow(row) : null
}

export async function getGoalForDate(date: CalendarDate): Promise<NutritionGoalDTO | null> {
  const matching = await query<NutritionGoalRow>(
    `
      SELECT *
      FROM nutrition_goals
      WHERE start_date <= $1
        AND (end_date IS NULL OR end_date >= $1)
      ORDER BY start_date DESC, (end_date IS NULL) DESC
      LIMIT 1
    `,
    [date]
  )

  if (matching.rows[0]) {
    return mapGoalRow(matching.rows[0])
  }

  // Fallback for dates earlier than the very first recorded goal
  return getActiveGoal()
}

export async function listGoalsHistory(): Promise<NutritionGoalDTO[]> {
  const res = await query<NutritionGoalRow>(
    `
      SELECT *
      FROM nutrition_goals
      ORDER BY (end_date IS NULL) DESC, start_date DESC, end_date DESC NULLS FIRST
    `
  )
  return res.rows.map(mapGoalRow)
}

/**
 * Preserves immutable goal history: closes any currently active goal's end_date
 * and inserts a new active goal row inside a single transaction.
 */
export async function createNewGoal(input: CreateNutritionGoalInput): Promise<NutritionGoalDTO> {
  return withTransaction(async (client) => {
    const activeRes = await client.query<NutritionGoalRow>(
      'SELECT * FROM nutrition_goals WHERE end_date IS NULL FOR UPDATE'
    )
    const active = activeRes.rows[0]

    if (active) {
      const cmp = compareCalendarDates(input.effectiveDate, active.start_date)
      if (cmp < 0) {
        throw badRequest(
          `effectiveDate (${input.effectiveDate}) cannot be earlier than the active goal start_date (${active.start_date})`
        )
      }

      const closeDate = cmp === 0 ? active.start_date : addDays(input.effectiveDate, -1)
      await client.query('UPDATE nutrition_goals SET end_date = $2 WHERE id = $1', [
        active.id,
        closeDate
      ])
    }

    const inserted = await client.query<NutritionGoalRow>(
      `
        INSERT INTO nutrition_goals (
          id,
          goal_type,
          weekly_rate_kg,
          target_kcal,
          target_protein_g,
          target_carbs_g,
          target_fat_g,
          start_date,
          end_date
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)
        RETURNING *
      `,
      [
        randomUUID(),
        input.goalType,
        roundTo(input.weeklyRateKg, 2),
        Math.round(input.targetKcal),
        roundTo(input.targetProteinG, 1),
        roundTo(input.targetCarbsG, 1),
        roundTo(input.targetFatG, 1),
        input.effectiveDate
      ]
    )

    return mapGoalRow(inserted.rows[0]!)
  })
}
