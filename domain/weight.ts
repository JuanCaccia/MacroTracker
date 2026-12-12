import { assertCalendarDate, compareCalendarDates, diffCalendarDays } from './date'
import { roundTo } from './nutrition'
import type { WeightEntry, WeightMovingAveragePoint } from './types'

const MOVING_AVERAGE_WINDOW_DAYS = 7

/**
 * Computes the 7-calendar-day trailing moving average over weight logs.
 * Handles missing days naturally by averaging all available records within [date - 6d, date].
 */
export function calculateWeightMovingAverage7d(entries: WeightEntry[]): WeightMovingAveragePoint[] {
  if (entries.length === 0) return []

  const deduped = new Map<string, WeightEntry>()
  for (const entry of entries) {
    const validDate = assertCalendarDate(entry.date, 'weight entry date')
    if (!Number.isFinite(entry.weightKg) || entry.weightKg <= 0) {
      throw new RangeError(`weightKg must be a finite positive number (date: ${validDate})`)
    }
    deduped.set(validDate, { date: validDate, weightKg: entry.weightKg })
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => compareCalendarDates(a.date, b.date))

  return sorted.map((current, index) => {
    let sum = 0
    let count = 0

    for (let j = index; j >= 0; j -= 1) {
      const candidate = sorted[j]!
      const deltaDays = diffCalendarDays(candidate.date, current.date)
      if (deltaDays >= MOVING_AVERAGE_WINDOW_DAYS) {
        break
      }
      sum += candidate.weightKg
      count += 1
    }

    return {
      date: current.date,
      weightKg: roundTo(current.weightKg, 2),
      movingAvg7d: roundTo(sum / count, 2),
      sampleSize: count
    }
  })
}

export function getLatestMovingAverage(
  series: WeightMovingAveragePoint[]
): WeightMovingAveragePoint | null {
  if (series.length === 0) return null
  return series[series.length - 1] ?? null
}
