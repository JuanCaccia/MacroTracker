import { describe, expect, it } from 'vitest'
import {
  calculateBiometricsEnergy,
  calculateBmrMifflinStJeor,
  calculateInitialTdee,
  calculateNutritionGoalTargets
} from '../energy'

describe('domain/energy', () => {
  it('calculates Mifflin-St Jeor BMR accurately for MALE and FEMALE', () => {
    // Male: 10*80 + 6.25*178 - 5*30 + 5 = 800 + 1112.5 - 150 + 5 = 1767.5 -> 1768
    expect(
      calculateBmrMifflinStJeor({ sex: 'MALE', weightKg: 80, heightCm: 178, ageYears: 30 })
    ).toBe(1768)

    // Female: 10*60 + 6.25*165 - 5*28 - 161 = 600 + 1031.25 - 140 - 161 = 1330.25 -> 1330
    expect(
      calculateBmrMifflinStJeor({ sex: 'FEMALE', weightKg: 60, heightCm: 165, ageYears: 28 })
    ).toBe(1330)
  })

  it('computes initial TDEE across activity levels and biometrics', () => {
    expect(calculateInitialTdee(1768, 'SEDENTARY')).toBe(2122)
    expect(calculateInitialTdee(1768, 'LIGHT')).toBe(2431)
    expect(calculateInitialTdee(1768, 'MODERATE')).toBe(2740)
    expect(calculateInitialTdee(1768, 'ACTIVE')).toBe(3050)

    const result = calculateBiometricsEnergy({
      sex: 'MALE',
      birthDate: '1995-05-15',
      heightCm: 178,
      weightKg: 80,
      activityLevel: 'MODERATE',
      referenceDate: '2026-05-15'
    })

    expect(result).toEqual({
      ageYears: 31,
      bmrKcal: 1763,
      tdeeKcal: 2733
    })
  })

  it('calculates goal targets for CUT, BULK, MAINTAIN, and RECOMP using 7700 kcal/kg', () => {
    const cut = calculateNutritionGoalTargets({
      tdeeKcal: 2600,
      weightKg: 80,
      sex: 'MALE',
      goalType: 'CUT',
      weeklyRateKg: 0.5 // accepts positive magnitude and applies deficit sign
    })
    expect(cut.signedWeeklyRateKg).toBe(-0.5)
    expect(cut.dailyCalorieDelta).toBe(-550)
    expect(cut.targetKcal).toBe(2050)
    expect(cut.targetProteinG).toBe(160) // 2.0 g/kg
    expect(cut.targetFatG).toBe(64) // 0.8 g/kg
    // Remaining kcal = 2050 - (160*4 + 64*9) = 2050 - 1216 = 834 -> 208.5g carbs
    expect(cut.targetCarbsG).toBe(208.5)
    expect(cut.wasClampedToFloor).toBe(false)

    const bulk = calculateNutritionGoalTargets({
      tdeeKcal: 2600,
      weightKg: 80,
      sex: 'MALE',
      goalType: 'BULK',
      weeklyRateKg: 0.25
    })
    expect(bulk.signedWeeklyRateKg).toBe(0.25)
    expect(bulk.dailyCalorieDelta).toBe(275)
    expect(bulk.targetKcal).toBe(2875)
    expect(bulk.targetProteinG).toBe(144)

    const maintain = calculateNutritionGoalTargets({
      tdeeKcal: 2600,
      weightKg: 80,
      sex: 'MALE',
      goalType: 'MAINTAIN',
      weeklyRateKg: 0.5 // ignored for MAINTAIN
    })
    expect(maintain.signedWeeklyRateKg).toBe(0)
    expect(maintain.targetKcal).toBe(2600)

    const recomp = calculateNutritionGoalTargets({
      tdeeKcal: 2600,
      weightKg: 80,
      sex: 'MALE',
      goalType: 'RECOMP'
    })
    expect(recomp.signedWeeklyRateKg).toBe(-0.1)
    expect(recomp.dailyCalorieDelta).toBe(-110)
    expect(recomp.targetKcal).toBe(2490)
    expect(recomp.targetProteinG).toBe(160)
  })

  it('clamps aggressive cuts to the safety calorie floor and never returns negative carbs', () => {
    const aggressiveCut = calculateNutritionGoalTargets({
      tdeeKcal: 1800,
      weightKg: 95,
      sex: 'FEMALE',
      goalType: 'CUT',
      weeklyRateKg: 1.0
    })

    expect(aggressiveCut.wasClampedToFloor).toBe(true)
    expect(aggressiveCut.targetKcal).toBe(1200)
    expect(aggressiveCut.targetCarbsG).toBeGreaterThanOrEqual(0)
    expect(aggressiveCut.targetFatG).toBeGreaterThanOrEqual(0)
    expect(
      aggressiveCut.targetProteinG * 4 +
        aggressiveCut.targetCarbsG * 4 +
        aggressiveCut.targetFatG * 9
    ).toBeCloseTo(aggressiveCut.targetKcal, 0)
  })

  it('rejects invalid biometric or energy inputs', () => {
    expect(() =>
      calculateBmrMifflinStJeor({ sex: 'MALE', weightKg: 0, heightCm: 175, ageYears: 25 })
    ).toThrow(RangeError)
    expect(() => calculateInitialTdee(-100, 'MODERATE')).toThrow(RangeError)
    expect(() =>
      calculateNutritionGoalTargets({ tdeeKcal: 0, weightKg: 70, sex: 'MALE', goalType: 'CUT' })
    ).toThrow(RangeError)
  })
})
