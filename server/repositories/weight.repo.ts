import { randomUUID } from 'node:crypto'
import { roundTo } from '../../domain/nutrition'
import type { CalendarDate } from '../../domain/types'
import { query } from '../utils/db'
import type { WeightLogDTO } from '../utils/tracker-types'
import { notFound } from '../utils/validation'

interface WeightLogRow {
  id: string
  logged_date: CalendarDate
  weight_kg: string
  notes: string | null
}

function mapWeightRow(row: WeightLogRow): WeightLogDTO {
  return {
    id: row.id,
    loggedDate: row.logged_date,
    weightKg: Number(row.weight_kg),
    notes: row.notes
  }
}

export async function getWeightByDate(date: CalendarDate): Promise<WeightLogDTO | null> {
  const res = await query<WeightLogRow>('SELECT * FROM weight_logs WHERE logged_date = $1', [date])
  return res.rows[0] ? mapWeightRow(res.rows[0]) : null
}

export async function getLatestWeight(upToDate?: CalendarDate): Promise<WeightLogDTO | null> {
  const res = upToDate
    ? await query<WeightLogRow>(
        'SELECT * FROM weight_logs WHERE logged_date <= $1 ORDER BY logged_date DESC LIMIT 1',
        [upToDate]
      )
    : await query<WeightLogRow>('SELECT * FROM weight_logs ORDER BY logged_date DESC LIMIT 1')

  return res.rows[0] ? mapWeightRow(res.rows[0]) : null
}

export async function listWeightLogs(options: {
  fromDate?: CalendarDate
  toDate?: CalendarDate
} = {}): Promise<WeightLogDTO[]> {
  const conditions: string[] = []
  const params: unknown[] = []

  if (options.fromDate) {
    params.push(options.fromDate)
    conditions.push(`logged_date >= $${params.length}`)
  }
  if (options.toDate) {
    params.push(options.toDate)
    conditions.push(`logged_date <= $${params.length}`)
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const res = await query<WeightLogRow>(
    `SELECT * FROM weight_logs ${whereClause} ORDER BY logged_date ASC`,
    params
  )

  return res.rows.map(mapWeightRow)
}

export async function upsertWeightLog(
  loggedDate: CalendarDate,
  weightKg: number,
  notes: string | null = null
): Promise<WeightLogDTO> {
  const res = await query<WeightLogRow>(
    `
      INSERT INTO weight_logs (id, logged_date, weight_kg, notes)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (logged_date)
      DO UPDATE SET
        weight_kg = EXCLUDED.weight_kg,
        notes = EXCLUDED.notes
      RETURNING *
    `,
    [randomUUID(), loggedDate, roundTo(weightKg, 2), notes]
  )

  return mapWeightRow(res.rows[0]!)
}

export async function deleteWeightLog(loggedDate: CalendarDate): Promise<void> {
  const res = await query('DELETE FROM weight_logs WHERE logged_date = $1', [loggedDate])
  if (res.rowCount === 0) {
    throw notFound(`No weight log found for ${loggedDate}`)
  }
}
