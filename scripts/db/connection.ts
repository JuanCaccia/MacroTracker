import 'dotenv/config'
import { Pool, types } from 'pg'

// Keep PostgreSQL DATE columns (OID 1082) as pure YYYY-MM-DD strings without JS timezone shifts
const PG_DATE_OID = 1082
types.setTypeParser(PG_DATE_OID, (value: string) => value)

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback
  return ['1', 'true', 'yes', 'require'].includes(value.toLowerCase())
}

export function createScriptPool(): Pool {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error(
      'Missing DATABASE_URL. Copy .env.example to .env and configure your PostgreSQL connection.'
    )
  }

  const useSsl = parseBoolean(process.env.DATABASE_SSL, false)
  const rejectUnauthorized = parseBoolean(process.env.DATABASE_SSL_REJECT_UNAUTHORIZED, true)

  return new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10_000,
    ssl: useSsl ? { rejectUnauthorized } : undefined
  })
}
