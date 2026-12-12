import { Pool, types, type PoolClient, type QueryResult, type QueryResultRow } from 'pg'

// Keep PostgreSQL DATE columns (OID 1082) as pure YYYY-MM-DD strings without JS timezone shifts
const PG_DATE_OID = 1082
types.setTypeParser(PG_DATE_OID, (value: string) => value)

let pool: Pool | null = null

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback
  return ['1', 'true', 'yes', 'require'].includes(value.toLowerCase())
}

function buildPoolConfig() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required to connect to PostgreSQL.')
  }

  const useSsl = parseBoolean(process.env.DATABASE_SSL, process.env.NODE_ENV === 'production')
  const rejectUnauthorized = parseBoolean(process.env.DATABASE_SSL_REJECT_UNAUTHORIZED, true)
  const max = Number(process.env.DATABASE_POOL_MAX ?? 10)

  return {
    connectionString,
    max: Number.isFinite(max) && max > 0 ? max : 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: useSsl ? { rejectUnauthorized } : undefined
  }
}

export function getDbPool(): Pool {
  if (!pool) {
    pool = new Pool(buildPoolConfig())
  }
  return pool
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return getDbPool().query<T>(text, params)
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getDbPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function checkDbHealth(): Promise<{
  connected: boolean
  serverTime: string | null
  pgTrgmEnabled: boolean
  unaccentEnabled: boolean
  foodsCount: number | null
  error?: string
}> {
  try {
    const timeRes = await query<{ now: string }>('SELECT NOW()::text AS now')
    const extRes = await query<{ pg_trgm: boolean; unaccent: boolean }>(
      `
        SELECT
          EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS pg_trgm,
          EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'unaccent') AS unaccent
      `
    )
    const foodsRes = await query<{ count: string }>(
      "SELECT CASE WHEN to_regclass('public.foods') IS NOT NULL THEN (SELECT COUNT(*)::text FROM foods) ELSE NULL END AS count"
    )

    const countRaw = foodsRes.rows[0]?.count
    return {
      connected: true,
      serverTime: timeRes.rows[0]?.now ?? null,
      pgTrgmEnabled: Boolean(extRes.rows[0]?.pg_trgm),
      unaccentEnabled: Boolean(extRes.rows[0]?.unaccent),
      foodsCount: countRaw !== null && countRaw !== undefined ? Number(countRaw) : null
    }
  } catch (error) {
    return {
      connected: false,
      serverTime: null,
      pgTrgmEnabled: false,
      unaccentEnabled: false,
      foodsCount: null,
      error: error instanceof Error ? error.message : 'Unknown database error'
    }
  }
}
