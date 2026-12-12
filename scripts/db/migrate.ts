import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createScriptPool } from './connection'

const MIGRATIONS_DIR = resolve(process.cwd(), 'database/migrations')

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

async function runMigrations() {
  const pool = createScriptPool()
  const client = await pool.connect()

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     VARCHAR(255) PRIMARY KEY,
        checksum    VARCHAR(64) NOT NULL,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `)

    const appliedResult = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations ORDER BY version ASC'
    )
    const applied = new Map(appliedResult.rows.map((row) => [row.version, row.checksum]))

    const files = (await readdir(MIGRATIONS_DIR))
      .filter((file) => file.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b))

    let executedCount = 0

    for (const file of files) {
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8')
      const checksum = sha256(sql)
      const existingChecksum = applied.get(file)

      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration "${file}". Create a new migration file instead of editing applied ones.`
          )
        }
        console.log(`[skip] ${file} (already applied)`)
        continue
      }

      console.log(`[apply] ${file}...`)
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
          [file, checksum]
        )
        await client.query('COMMIT')
        executedCount += 1
        console.log(`[ok] ${file}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }

    if (executedCount === 0) {
      console.log('Database schema is already up to date.')
    } else {
      console.log(`Applied ${executedCount} migration(s) successfully.`)
    }
  } finally {
    client.release()
    await pool.end()
  }
}

runMigrations().catch((error) => {
  console.error('Migration failed:', error)
  process.exit(1)
})
