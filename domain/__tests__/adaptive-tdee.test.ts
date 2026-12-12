import { describe, expect, it } from 'vitest'
import { calculateAdaptiveTdee } from '../adaptive-tdee'
import { addDays } from '../date'
import type { DailyCalorieEntry, WeightEntry } from '../types'

function buildDailySeries(
  startDate: string,
  days: number,
  weightFn: (dayIndex: number) => number,
  kcalFn: (dayIndex: number) => number
): { weightEntries: WeightEntry[]; calorieEntries: DailyCalorieEntry[] } {
  const weightEntries: WeightEntry[] = []
  const calorieEntries: DailyCalorieEntry[] = []

  for (let i = 0; i < days; i += 1) {
    const date = addDays(startDate, i)
    weightEntries.push({ date, weightKg: weightFn(i) })
    calorieEntries.push({ date, kcal: kcalFn(i) })
  }

  return { weightEntries, calorieEntries }
}

describe('domain/adaptive-tdee', () => {
  it('estimates real TDEE accurately and returns 0 adjustment when within deadband', () => {
    // 21 days ending 2026-03-21, losing exactly 0.5 kg/week while eating 2000 kcal/day
    // Real TDEE = 2000 - (-0.5 * 1100) = 2550 kcal/day; desired target for -0.5 kg/week = 2000 kcal
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-01',
      21,
      (i) => Number((82 - (0.5 / 7) * i).toFixed(2)),
      () => 2000
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 2000,
      bmrKcal: 1750,
      goalType: 'CUT',
      targetWeeklyRateKg: -0.5,
      referenceDate: '2026-03-21'
    })

    expect(result.status).toBe('READY')
    if (result.status !== 'READY') return

    expect(result.avgDailyIntakeKcal).toBe(2000)
    expect(result.observedWeeklyWeightChangeKg).toBeCloseTo(-0.5, 1)
    expect(result.estimatedTdeeKcal).toBeGreaterThanOrEqual(2540)
    expect(result.estimatedTdeeKcal).toBeLessThanOrEqual(2560)
    expect(result.suggestedKcalAdjustment).toBe(0)
    expect(result.suggestedTargetKcal).toBe(2000)
  })

  it('suggests a capped calorie reduction when weight stalls during a CUT', () => {
    // Weight stays flat at 80 kg while eating 2200 kcal/day -> real TDEE = 2200
    // Goal is CUT -0.5 kg/week -> ideal = 1650 (delta = -550), capped at -250 -> 1950
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-01',
      21,
      () => 80,
      () => 2200
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 2200,
      bmrKcal: 1750,
      goalType: 'CUT',
      targetWeeklyRateKg: -0.5,
      referenceDate: '2026-03-21'
    })

    expect(result.status).toBe('READY')
    if (result.status !== 'READY') return

    expect(result.estimatedTdeeKcal).toBe(2200)
    expect(result.suggestedKcalAdjustment).toBe(-250)
    expect(result.suggestedTargetKcal).toBe(1950)
  })

  it('filters out incomplete days (0 kcal or < 50% BMR) so forgotten meals do not skew TDEE', () => {
    // Real intake is 2400 kcal/day and weight is stable at 80 kg -> real TDEE = 2400
    // Two days have incomplete logs (800 kcal forgotten dinner and 0 kcal forgotten day)
    // BMR = 1800 -> threshold = 900 kcal -> both incomplete days must be excluded!
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-01',
      21,
      () => 80,
      (i) => {
        if (i === 10) return 800 // incomplete day in week 1
        if (i === 17) return 0 // empty day in week 2
        return 2400
      }
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 2400,
      bmrKcal: 1800,
      goalType: 'MAINTAIN',
      targetWeeklyRateKg: 0,
      referenceDate: '2026-03-21'
    })

    expect(result.status).toBe('READY')
    if (result.status !== 'READY') return

    expect(result.diagnostics.excludedIncompleteCalorieDays).toBe(2)
    expect(result.diagnostics.week1ValidCalorieDays).toBe(6)
    expect(result.diagnostics.week2ValidCalorieDays).toBe(6)
    expect(result.avgDailyIntakeKcal).toBe(2400)
    expect(result.estimatedTdeeKcal).toBe(2400)
    expect(result.suggestedKcalAdjustment).toBe(0)
  })

  it('returns INSUFFICIENT_CALORIE_DAYS when too many days in a week are incomplete or missing', () => {
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-01',
      21,
      () => 80,
      (i) => {
        // In week 2 (indices 14..20), only 3 days meet the >= 900 kcal threshold
        if (i >= 17) return 700
        return 2200
      }
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 2200,
      bmrKcal: 1800,
      goalType: 'CUT',
      targetWeeklyRateKg: -0.5,
      referenceDate: '2026-03-21'
    })

    expect(result.status).toBe('INSUFFICIENT_DATA')
    if (result.status !== 'INSUFFICIENT_DATA') return

    expect(result.reason).toBe('INSUFFICIENT_CALORIE_DAYS')
    expect(result.diagnostics.week2ValidCalorieDays).toBe(3)
    expect(result.diagnostics.excludedIncompleteCalorieDays).toBe(4)
    expect(result.estimatedTdeeKcal).toBeNull()
  })

  it('returns INSUFFICIENT_WEIGHT_DATA when fewer than 14 days / weekly minimum weights exist', () => {
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-15',
      7,
      () => 80,
      () => 2200
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 2200,
      bmrKcal: 1800,
      goalType: 'MAINTAIN',
      targetWeeklyRateKg: 0,
      referenceDate: '2026-03-21'
    })

    expect(result.status).toBe('INSUFFICIENT_DATA')
    if (result.status !== 'INSUFFICIENT_DATA') return

    expect(result.reason).toBe('INSUFFICIENT_WEIGHT_DATA')
    expect(result.diagnostics.week1WeightDays).toBe(0)
    expect(result.diagnostics.week2WeightDays).toBe(7)
  })

  it('suggests an upward adjustment when gaining too slowly during a BULK', () => {
    // Eating 2700 kcal/day, weight stable -> real TDEE = 2700; BULK +0.25 kg/week needs 2975 -> +250 (capped)
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-01',
      21,
      () => 75,
      () => 2700
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 2700,
      bmrKcal: 1700,
      goalType: 'BULK',
      targetWeeklyRateKg: 0.25,
      referenceDate: '2026-03-21'
    })

    expect(result.status).toBe('READY')
    if (result.status !== 'READY') return

    expect(result.estimatedTdeeKcal).toBe(2700)
    expect(result.suggestedKcalAdjustment).toBe(250)
    expect(result.suggestedTargetKcal).toBe(2950)
  })

  it('respects minKcalFloor and keeps adjustment reconciled with suggestedTargetKcal', () => {
    const { weightEntries, calorieEntries } = buildDailySeries(
      '2026-03-01',
      21,
      () => 60,
      () => 1300
    )

    const result = calculateAdaptiveTdee({
      weightEntries,
      calorieEntries,
      currentTargetKcal: 1300,
      bmrKcal: 1300,
      goalType: 'CUT',
      targetWeeklyRateKg: -0.5,
      referenceDate: '2026-03-21',
      options: { minKcalFloor: 1200 }
    })

    expect(result.status).toBe('READY')
    if (result.status !== 'READY') return

    expect(result.suggestedTargetKcal).toBe(1200)
    expect(result.suggestedKcalAdjustment).toBe(-100)
  })
})
