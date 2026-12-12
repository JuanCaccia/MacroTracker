import { createScriptPool } from '../db/connection'

const QA_TERMS = [
  'pollo',
  'arroz',
  'leche',
  'huevo',
  'dulce de leche',
  'atun',
  'jamon',
  'pan',
  'banana',
  'avena'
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
    console.log(
      `=== Search QA (${countRes.rows[0]?.count ?? 0} foods | pg_trgm=${extRes.rows[0]?.pg_trgm} | unaccent=${extRes.rows[0]?.unaccent}) ===`
    )

    for (const term of QA_TERMS) {
      const res = await client.query<SearchQaRow>(
        `
          SELECT
            f.name,
            f.source,
            f.is_recipe,
            f.is_verified,
            f.kcal_per_100g::text,
            (SELECT COUNT(*)::text FROM food_servings fs WHERE fs.food_id = f.id) AS servings_count,
            ROUND((
              GREATEST(
                similarity(immutable_unaccent(f.name), immutable_unaccent($1)),
                similarity(immutable_unaccent(COALESCE(f.brand, '')), immutable_unaccent($1))
              )
              + CASE
                  WHEN f.is_recipe = TRUE OR f.source = 'CUSTOM' THEN 0.35
                  WHEN f.source = 'ARGENFOODS' THEN 0.25
                  WHEN f.source = 'ENNYS2' THEN 0.20
                  WHEN f.source = 'OFF' THEN 0.10
                  ELSE 0.00
                END
              + CASE WHEN f.is_verified = TRUE THEN 0.05 ELSE 0.00 END
            )::numeric, 3) AS rank_score
          FROM foods f
          WHERE (
            immutable_unaccent(f.name) ILIKE '%' || immutable_unaccent($1) || '%'
            OR immutable_unaccent(COALESCE(f.brand, '')) ILIKE '%' || immutable_unaccent($1) || '%'
            OR similarity(immutable_unaccent(f.name), immutable_unaccent($1)) > 0.15
          )
          ORDER BY
            (immutable_unaccent(f.name) ILIKE immutable_unaccent($1) || '%') DESC,
            rank_score DESC,
            LENGTH(f.name) ASC,
            f.name ASC
          LIMIT 5
        `,
        [term]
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
