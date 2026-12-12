import { calculateAgeYears } from './date'
import { KCAL_PER_GRAM, roundTo } from './nutrition'
import type {
  ActivityLevel,
  BiometricsEnergyResult,
  BiometricsInput,
  GoalCalculationInput,
  GoalType,
  NutritionGoalTargets,
  Sex
} from './types'

export const KCAL_PER_KG_BODY_WEIGHT = 7700

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  SEDENTARY: 1.2,
  LIGHT: 1.375,
  MODERATE: 1.55,
  ACTIVE: 1.725
}

export const DEFAULT_WEEKLY_RATE_BY_GOAL: Record<GoalType, number> = {
  CUT: -0.5,
  BULK: 0.25,
  MAINTAIN: 0,
  RECOMP: -0.1
}

export const DEFAULT_PROTEIN_G_PER_KG: Record<GoalType, number> = {
  CUT: 2.0,
  RECOMP: 2.0,
  MAINTAIN: 1.8,
  BULK: 1.8
}

export const DEFAULT_FAT_G_PER_KG = 0.8

export const DEFAULT_MIN_KCAL_FLOOR: Record<Sex, number> = {
  MALE: 1500,
  FEMALE: 1200
}

/**
 * Basal Metabolic Rate using Mifflin-St Jeor equation:
 * BMR = 10 * weight(kg) + 6.25 * height(cm) - 5 * age(years) + (male ? +5 : -161)
 */
export function calculateBmrMifflinStJeor(params: {
  sex: Sex
  weightKg: number
  heightCm: number
  ageYears: number
}): number {
  const { sex, weightKg, heightCm, ageYears } = params

  if (!Number.isFinite(weightKg) || weightKg <= 0) {
    throw new RangeError('weightKg must be a finite positive number')
  }
  if (!Number.isFinite(heightCm) || heightCm <= 0) {
    throw new RangeError('heightCm must be a finite positive number')
  }
  if (!Number.isFinite(ageYears) || ageYears < 0 || ageYears > 130) {
    throw new RangeError('ageYears must be a finite number between 0 and 130')
  }

  const sexOffset = sex === 'MALE' ? 5 : -161
  return Math.round(10 * weightKg + 6.25 * heightCm - 5 * ageYears + sexOffset)
}

/**
 * Initial Total Daily Energy Expenditure estimated from BMR and activity multiplier.
 */
export function calculateInitialTdee(bmrKcal: number, activityLevel: ActivityLevel): number {
  if (!Number.isFinite(bmrKcal) || bmrKcal <= 0) {
    throw new RangeError('bmrKcal must be a finite positive number')
  }
  return Math.round(bmrKcal * ACTIVITY_MULTIPLIERS[activityLevel])
}

/**
 * Computes age, BMR (Mifflin-St Jeor) and initial TDEE from user biometrics and a pure local referenceDate.
 */
export function calculateBiometricsEnergy(input: BiometricsInput): BiometricsEnergyResult {
  const ageYears = calculateAgeYears(input.birthDate, input.referenceDate)
  const bmrKcal = calculateBmrMifflinStJeor({
    sex: input.sex,
    weightKg: input.weightKg,
    heightCm: input.heightCm,
    ageYears
  })
  const tdeeKcal = calculateInitialTdee(bmrKcal, input.activityLevel)

  return {
    ageYears,
    bmrKcal,
    tdeeKcal
  }
}

function normalizeSignedWeeklyRate(goalType: GoalType, weeklyRateKg?: number): number {
  if (goalType === 'MAINTAIN') {
    return 0
  }

  if (weeklyRateKg === undefined) {
    return DEFAULT_WEEKLY_RATE_BY_GOAL[goalType]
  }

  if (!Number.isFinite(weeklyRateKg)) {
    throw new RangeError('weeklyRateKg must be a finite number')
  }

  const magnitude = roundTo(Math.abs(weeklyRateKg), 2)
  if (magnitude === 0) return 0

  if (goalType === 'CUT' || goalType === 'RECOMP') {
    return -magnitude
  }

  return magnitude
}

/**
 * Calculates daily calorie and macronutrient targets for CUT, BULK, MAINTAIN or RECOMP.
 * Uses ~7700 kcal/kg as energy equivalence and guards against unsafe calorie floors or negative carbs.
 */
export function calculateNutritionGoalTargets(input: GoalCalculationInput): NutritionGoalTargets {
  const { tdeeKcal, weightKg, sex, goalType } = input

  if (!Number.isFinite(tdeeKcal) || tdeeKcal <= 0) {
    throw new RangeError('tdeeKcal must be a finite positive number')
  }
  if (!Number.isFinite(weightKg) || weightKg <= 0) {
    throw new RangeError('weightKg must be a finite positive number')
  }

  const signedWeeklyRateKg = normalizeSignedWeeklyRate(goalType, input.weeklyRateKg)
  const rawDailyDelta = Math.round((signedWeeklyRateKg * KCAL_PER_KG_BODY_WEIGHT) / 7)
  const floor = input.minKcalFloor ?? DEFAULT_MIN_KCAL_FLOOR[sex]
  const rawTargetKcal = Math.round(tdeeKcal + rawDailyDelta)

  const wasClampedToFloor = rawTargetKcal < floor
  const targetKcal = wasClampedToFloor ? floor : rawTargetKcal
  const dailyCalorieDelta = targetKcal - Math.round(tdeeKcal)

  const proteinFactor = input.proteinGPerKg ?? DEFAULT_PROTEIN_G_PER_KG[goalType]
  const fatFactor = input.fatGPerKg ?? DEFAULT_FAT_G_PER_KG

  if (!Number.isFinite(proteinFactor) || proteinFactor < 0) {
    throw new RangeError('proteinGPerKg must be a finite non-negative number')
  }
  if (!Number.isFinite(fatFactor) || fatFactor < 0) {
    throw new RangeError('fatGPerKg must be a finite non-negative number')
  }

  let targetProteinG = roundTo(weightKg * proteinFactor, 1)
  let targetFatG = roundTo(weightKg * fatFactor, 1)

  const proteinKcal = targetProteinG * KCAL_PER_GRAM.protein
  const fatKcal = targetFatG * KCAL_PER_GRAM.fat

  if (proteinKcal + fatKcal > targetKcal) {
    // Protect against extreme low-calorie edge cases so carbs never go negative
    const remainingAfterProtein = Math.max(0, targetKcal - proteinKcal)
    if (remainingAfterProtein === 0) {
      targetProteinG = roundTo(targetKcal / KCAL_PER_GRAM.protein, 1)
      targetFatG = 0
    } else {
      targetFatG = roundTo(remainingAfterProtein / KCAL_PER_GRAM.fat, 1)
    }
  }

  const remainingForCarbsKcal = Math.max(
    0,
    targetKcal - targetProteinG * KCAL_PER_GRAM.protein - targetFatG * KCAL_PER_GRAM.fat
  )
  const targetCarbsG = roundTo(remainingForCarbsKcal / KCAL_PER_GRAM.carbs, 1)

  return {
    goalType,
    signedWeeklyRateKg,
    dailyCalorieDelta,
    wasClampedToFloor,
    targetKcal,
    targetProteinG,
    targetCarbsG,
    targetFatG
  }
}
