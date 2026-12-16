import { randomUUID } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { NormalizedFoodSeedItem } from '../../domain/types'
import { createScriptPool } from '../db/connection'
import {
  type HouseholdServingRule,
  importNormalizedFoods,
  pruneStaleSourceFoods
} from './lib/import-foods'

const COMMON_FOODS_PATH = resolve(process.cwd(), 'scripts/seed/data/common-foods.json')
const EVERYDAY_FOODS_PATH = resolve(process.cwd(), 'scripts/seed/data/argentina-everyday.json')
const ARGENFOODS_PATH = resolve(process.cwd(), 'scripts/seed/data/argenfoods.json')
const HOUSEHOLD_SERVINGS_PATH = resolve(process.cwd(), 'scripts/seed/data/household-servings.json')

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function runSeed() {
  const pool = createScriptPool()
  const client = await pool.connect()

  try {
    const datasetPaths: string[] = []
    if (await fileExists(EVERYDAY_FOODS_PATH)) datasetPaths.push(EVERYDAY_FOODS_PATH)
    if (await fileExists(ARGENFOODS_PATH)) datasetPaths.push(ARGENFOODS_PATH)
    if (datasetPaths.length === 0) datasetPaths.push(COMMON_FOODS_PATH)

    const householdRules: HouseholdServingRule[] = (await fileExists(HOUSEHOLD_SERVINGS_PATH))
      ? (JSON.parse(await readFile(HOUSEHOLD_SERVINGS_PATH, 'utf8')) as HouseholdServingRule[])
      : []

    await client.query('BEGIN')

    // 1. Seed default single-user profile if table is empty
    const profileCount = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM user_profile'
    )
    if (Number(profileCount.rows[0]?.count ?? 0) === 0) {
      await client.query(
        `
          INSERT INTO user_profile (id, sex, birth_date, height_cm, activity_level, meal_slots)
          VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        `,
        [
          randomUUID(),
          'MALE',
          '1995-05-15',
          178,
          'MODERATE',
          JSON.stringify(['Desayuno', 'Almuerzo', 'Merienda', 'Cena'])
        ]
      )
      console.log('[seed] Created default user_profile')
    } else {
      console.log('[skip] user_profile already exists')
    }

    // 2. Seed initial active nutrition goal if none is active
    const activeGoalCount = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM nutrition_goals WHERE end_date IS NULL'
    )
    if (Number(activeGoalCount.rows[0]?.count ?? 0) === 0) {
      await client.query(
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
          VALUES ($1, 'MAINTAIN', 0.00, 2400, 160.0, 260.0, 80.0, CURRENT_DATE, NULL)
        `,
        [randomUUID()]
      )
      console.log('[seed] Created initial active nutrition_goals')
    } else {
      console.log('[skip] Active nutrition_goals already exists')
    }

    // 3. Upsert catalog datasets + household servings
    let totalFoods = 0
    let servingsUpserted = 0
    let unverifiedCount = 0

    for (const datasetPath of datasetPaths) {
      const rawJson = await readFile(datasetPath, 'utf8')
      const foods = JSON.parse(rawJson) as NormalizedFoodSeedItem[]
      const stats = await importNormalizedFoods(client, foods, {
        householdServingsRules: householdRules
      })
      totalFoods += stats.totalFoods
      servingsUpserted += stats.servingsUpserted
      unverifiedCount += stats.unverifiedCount

      const uniqueSources = new Set(foods.map((f) => f.source))
      if (uniqueSources.size === 1) {
        const [onlySource] = uniqueSources
        if (onlySource === 'ARGENFOODS' || onlySource === 'EVERYDAY') {
          await pruneStaleSourceFoods(
            client,
            onlySource,
            foods.map((f) => f.externalId)
          )
        }
      }
    }

    await client.query('COMMIT')
    console.log(
      `[seed] Done: ${totalFoods} foods processed, ${servingsUpserted} servings upserted (${unverifiedCount} flagged unverified).`
    )
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

runSeed().catch((error) => {
  console.error('Seed failed:', error)
  process.exit(1)
})
