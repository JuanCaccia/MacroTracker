import { Pool, types, type PoolClient, type QueryResult, type QueryResultRow } from 'pg'

// Keep PostgreSQL DATE columns (OID 1082) as pure YYYY-MM-DD strings without JS timezone shifts
const PG_DATE_OID = 1082
types.setTypeParser(PG_DATE_OID, (value: string) => value)

let pool: Pool | null = null

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback
  return ['1', 'true', 'yes', 'require'].includes(value.toLowerCase())
}

function parsePositiveInt(value: string | undefined, fallback: number, maxAllowed: number): number {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback
  return Math.min(parsed, maxAllowed)
}

function readRuntimeDbConfig(): { databaseUrl?: string; databaseSsl?: string } {
  try {
    const config = useRuntimeConfig()
    return {
      databaseUrl: typeof config.databaseUrl === 'string' ? config.databaseUrl : undefined,
      databaseSsl: typeof config.databaseSsl === 'string' ? config.databaseSsl : undefined
    }
  } catch {
    return {}
  }
}

export function buildPoolConfig(env: NodeJS.ProcessEnv = process.env) {
  const runtime = env === process.env ? readRuntimeDbConfig() : {}
  const connectionString = env.DATABASE_URL || runtime.databaseUrl
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required to connect to PostgreSQL.')
  }

  const sslRaw = env.DATABASE_SSL !== undefined && env.DATABASE_SSL !== '' ? env.DATABASE_SSL : runtime.databaseSsl
  const useSsl = parseBoolean(sslRaw, env.NODE_ENV === 'production')
  const rejectUnauthorized = parseBoolean(env.DATABASE_SSL_REJECT_UNAUTHORIZED, true)
  const max = parsePositiveInt(env.DATABASE_POOL_MAX, 5, 20)
  const connectionTimeoutMillis = parsePositiveInt(env.DATABASE_CONNECT_TIMEOUT_MS, 10_000, 30_000)

  return {
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis,
    ssl: useSsl ? { rejectUnauthorized } : undefined
  }
}

export function getDbPool(): Pool {
  if (!pool) {
    pool = new Pool(buildPoolConfig())
    // Prevent unhandled 'error' events when a serverless PostgreSQL backend scales to zero
    pool.on('error', (error) => {
      console.error('[db] Unexpected idle PostgreSQL client error:', error)
    })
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
    console.error('[db/health] PostgreSQL health check failed:', error)
    return {
      connected: false,
      serverTime: null,
      pgTrgmEnabled: false,
      unaccentEnabled: false,
      foodsCount: null,
      error: 'Database connection unavailable'
    }
  }
}
