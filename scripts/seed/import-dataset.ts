import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { NormalizedFoodSeedItem } from '../../domain/types'
import { createScriptPool } from '../db/connection'
import { importNormalizedFoods } from './lib/import-foods'

async function main() {
  const inputPath = process.argv[2]
  if (!inputPath) {
    console.error('Usage: pnpm tsx scripts/seed/import-dataset.ts <path-to-normalized-foods.json>')
    process.exit(1)
  }

  const absolutePath = resolve(process.cwd(), inputPath)
  const raw = await readFile(absolutePath, 'utf8')
  const items = JSON.parse(raw) as NormalizedFoodSeedItem[]

  if (!Array.isArray(items)) {
    throw new Error('Dataset JSON must be an array of NormalizedFoodSeedItem objects.')
  }

  const pool = createScriptPool()
  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    const stats = await importNormalizedFoods(client, items)
    await client.query('COMMIT')
    console.log(
      `Imported ${stats.totalFoods} foods and ${stats.servingsUpserted} servings from ${inputPath} (${stats.unverifiedCount} flagged unverified).`
    )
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
