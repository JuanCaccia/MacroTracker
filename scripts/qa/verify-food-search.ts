import { buildTokenizedFoodSearchSql } from '../../server/utils/food-search'
import { createScriptPool } from '../db/connection'

const QA_TERMS = [
  'pasta de mani',
  'arroz blanco crudo',
  'atun',
  'pechuga',
  'pollo',
  'pan',
  'leche',
  'huevo',
  'dulce de leche',
  'jamon',
  'banana',
  'avena',
  'whey'
]

interface SearchQaRow {
  name: string
  source: string
  is_recipe: boolean
  is_verified: boolean
  kcal_per_100g: string
  servings_count: string
  rank_score: string
}

async function main() {
  const pool = createScriptPool()
  const client = await pool.connect()

  try {
    const extRes = await client.query<{ pg_trgm: boolean; unaccent: boolean }>(`
      SELECT
        EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS pg_trgm,
        EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'unaccent') AS unaccent
    `)

    const countRes = await client.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM foods')
    const bySourceRes = await client.query<{ source: string; count: string }>(
      'SELECT source, COUNT(*)::text AS count FROM foods GROUP BY source ORDER BY COUNT(*) DESC'
    )
    const breakdown = bySourceRes.rows.map((r) => `${r.source}=${r.count}`).join(', ')

    console.log(
      `=== Search QA (${countRes.rows[0]?.count ?? 0} foods [${breakdown}] | pg_trgm=${extRes.rows[0]?.pg_trgm} | unaccent=${extRes.rows[0]?.unaccent}) ===`
    )

    for (const term of QA_TERMS) {
      const searchSql = buildTokenizedFoodSearchSql(term, 'f', 1)
      if (!searchSql) continue

      const res = await client.query<SearchQaRow>(
        `
          SELECT
            f.name,
            f.source,
            f.is_recipe,
            f.is_verified,
            f.kcal_per_100g::text,
            (SELECT COUNT(*)::text FROM food_servings fs WHERE fs.food_id = f.id) AS servings_count,
            ROUND((${searchSql.rankScoreExpr})::numeric, 3)::text AS rank_score
          FROM foods f
          WHERE ${searchSql.whereClause}
          ORDER BY
            ${searchSql.exactPrefixExpr} DESC,
            ${searchSql.rankScoreExpr} DESC,
            LENGTH(f.name) ASC,
            f.name ASC
          LIMIT 5
        `,
        searchSql.params
      )

      console.log(`\nQuery: "${term}" (${res.rows.length} shown)`)
      if (res.rows.length === 0) {
        console.log('  (no matches)')
        continue
      }
      for (const [idx, row] of res.rows.entries()) {
        const badge = row.is_verified ? 'OK' : 'UNVERIFIED'
        console.log(
          `  ${idx + 1}. ${row.name} [${row.source}] ${Math.round(Number(row.kcal_per_100g))} kcal | ${row.servings_count} servings | ${badge} | score=${row.rank_score}`
        )
      }
    }
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((error) => {
  console.error('Search QA failed:', error)
  process.exit(1)
})
