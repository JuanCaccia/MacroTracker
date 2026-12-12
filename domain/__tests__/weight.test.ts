import { describe, expect, it } from 'vitest'
import { calculateWeightMovingAverage7d, getLatestMovingAverage } from '../weight'

describe('domain/weight', () => {
  it('returns an empty list for empty input', () => {
    expect(calculateWeightMovingAverage7d([])).toEqual([])
    expect(getLatestMovingAverage([])).toBeNull()
  })

  it('sorts unsorted entries, deduplicates same-day entries, and computes 7-day rolling averages', () => {
    const series = calculateWeightMovingAverage7d([
      { date: '2026-03-03', weightKg: 79.6 },
      { date: '2026-03-01', weightKg: 80.5 },
      { date: '2026-03-01', weightKg: 80.0 }, // latest duplicate overrides
      { date: '2026-03-02', weightKg: 79.8 },
      { date: '2026-03-08', weightKg: 79.0 } // 7 days after 03-01 -> 03-01 falls outside [03-02, 03-08]
    ])

    expect(series).toEqual([
      { date: '2026-03-01', weightKg: 80, movingAvg7d: 80, sampleSize: 1 },
      { date: '2026-03-02', weightKg: 79.8, movingAvg7d: 79.9, sampleSize: 2 },
      { date: '2026-03-03', weightKg: 79.6, movingAvg7d: 79.8, sampleSize: 3 },
      { date: '2026-03-08', weightKg: 79, movingAvg7d: 79.47, sampleSize: 3 }
    ])

    expect(getLatestMovingAverage(series)).toEqual({
      date: '2026-03-08',
      weightKg: 79,
      movingAvg7d: 79.47,
      sampleSize: 3
    })
  })

  it('handles missing days across long gaps without leaking old weights into the 7-day window', () => {
    const series = calculateWeightMovingAverage7d([
      { date: '2026-03-01', weightKg: 82.0 },
      { date: '2026-03-15', weightKg: 80.0 },
      { date: '2026-03-17', weightKg: 79.6 }
    ])

    expect(series[1]).toEqual({
      date: '2026-03-15',
      weightKg: 80,
      movingAvg7d: 80,
      sampleSize: 1
    })
    expect(series[2]).toEqual({
      date: '2026-03-17',
      weightKg: 79.6,
      movingAvg7d: 79.8,
      sampleSize: 2
    })
  })

  it('rejects invalid dates or non-positive weights', () => {
    expect(() =>
      calculateWeightMovingAverage7d([{ date: '2026-02-30', weightKg: 80 }])
    ).toThrow(RangeError)
    expect(() =>
      calculateWeightMovingAverage7d([{ date: '2026-03-01', weightKg: 0 }])
    ).toThrow(RangeError)
  })
})
