import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { NormalizedFoodSeedItem } from '../../domain/types'
import { createScriptPool } from '../db/connection'
import {
  cleanupDemoSeedFoods,
  type HouseholdServingRule,
  importNormalizedFoods,
  pruneStaleSourceFoods
} from './lib/import-foods'

const HOUSEHOLD_SERVINGS_PATH = resolve(process.cwd(), 'scripts/seed/data/household-servings.json')

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function loadHouseholdRules(): Promise<HouseholdServingRule[]> {
  if (!(await fileExists(HOUSEHOLD_SERVINGS_PATH))) return []
  const raw = await readFile(HOUSEHOLD_SERVINGS_PATH, 'utf8')
  return JSON.parse(raw) as HouseholdServingRule[]
}

async function resolveInputFiles(args: string[]): Promise<string[]> {
  const loadAll = args.includes('--all')
  const explicitPaths = args.filter((a) => !a.startsWith('--'))

  if (!loadAll && explicitPaths.length > 0) {
    return explicitPaths.map((p) => resolve(process.cwd(), p))
  }

  if (loadAll) {
    const candidates = [
      resolve(process.cwd(), 'scripts/seed/data/argentina-everyday.json'),
      resolve(process.cwd(), 'scripts/seed/data/argenfoods.json'),
      resolve(process.cwd(), 'scripts/seed/data/ennys2.json')
    ]
    const existing: string[] = []
    for (const candidate of candidates) {
      if (await fileExists(candidate)) existing.push(candidate)
    }

    if (existing.length > 0) {
      return existing
    }

    // Fallback to common-foods.json if official ETL JSONs haven't been generated yet
    const fallback = resolve(process.cwd(), 'scripts/seed/data/common-foods.json')
    return (await fileExists(fallback)) ? [fallback] : []
  }

  throw new Error(
    'Usage: pnpm db:import <path.json> [--dry-run] [--cleanup-demo-seed]\n   or: pnpm db:import --all [--dry-run] [--cleanup-demo-seed]'
  )
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const cleanupDemoSeed = args.includes('--cleanup-demo-seed')

  const files = await resolveInputFiles(args)
  if (files.length === 0) {
    console.log('No normalized dataset JSON files found to import.')
    return
  }

  const householdRules = await loadHouseholdRules()

  if (dryRun) {
    console.log('=== Dataset Import DRY-RUN (no database writes) ===')
    for (const file of files) {
      const raw = await readFile(file, 'utf8')
      const items = JSON.parse(raw) as NormalizedFoodSeedItem[]
      if (!Array.isArray(items)) {
        throw new Error(`File ${file} must contain a JSON array of NormalizedFoodSeedItem.`)
      }
      const stats = await importNormalizedFoods(null, items, {
        dryRun: true,
        householdServingsRules: householdRules
      })
      console.log(
        `[dry-run] ${file}: ${stats.totalFoods} foods (${stats.verifiedCount} verified, ${stats.unverifiedCount} unverified), ${stats.servingsUpserted} servings, ${stats.duplicateKeysSkipped} duplicate keys skipped, ${stats.discardedInvalid} invalid.`
      )
    }
    return
  }

  const pool = createScriptPool()
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    if (cleanupDemoSeed) {
      const cleanup = await cleanupDemoSeedFoods(client, false)
      console.log(
        `[cleanup] Removed ${cleanup.deletedCount} demo seed-* foods (${cleanup.preservedUsedInRecipes} preserved because used in recipes).`
      )
    }

    for (const file of files) {
      const raw = await readFile(file, 'utf8')
      const items = JSON.parse(raw) as NormalizedFoodSeedItem[]
      if (!Array.isArray(items)) {
        throw new Error(`File ${file} must contain a JSON array of NormalizedFoodSeedItem.`)
      }

      const stats = await importNormalizedFoods(client, items, {
        dryRun: false,
        householdServingsRules: householdRules
      })
      console.log(
        `[load] ${file}: ${stats.totalFoods} foods upserted (${stats.verifiedCount} verified, ${stats.unverifiedCount} unverified), ${stats.servingsUpserted} servings upserted.`
      )

      // Prune stale duplicates when reloading full official datasets (e.g. deduplicated Argenfoods)
      const uniqueSources = new Set(items.map((item) => item.source))
      if (uniqueSources.size === 1) {
        const [onlySource] = uniqueSources
        if (onlySource === 'ARGENFOODS' || onlySource === 'EVERYDAY') {
          const pruned = await pruneStaleSourceFoods(
            client,
            onlySource,
            items.map((item) => item.externalId)
          )
          if (pruned.deletedCount > 0 || pruned.preservedUsedInRecipes > 0) {
            console.log(
              `[prune] ${onlySource}: removed ${pruned.deletedCount} stale duplicate rows (${pruned.preservedUsedInRecipes} preserved for recipes).`
            )
          }
        }
      }
    }

    await client.query('COMMIT')
    console.log('Dataset import committed successfully.')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((error) => {
  console.error('Dataset import failed:', error)
  process.exit(1)
})
