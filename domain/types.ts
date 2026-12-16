/**
 * Pure calendar date string in YYYY-MM-DD format (never converted through UTC/local timestamps).
 */
export type CalendarDate = string

export type Sex = 'MALE' | 'FEMALE'

export type ActivityLevel = 'SEDENTARY' | 'LIGHT' | 'MODERATE' | 'ACTIVE'

export type GoalType = 'CUT' | 'BULK' | 'MAINTAIN' | 'RECOMP'

export type FoodSource = 'ARGENFOODS' | 'ENNYS2' | 'EVERYDAY' | 'OFF' | 'USDA' | 'FATSECRET' | 'CUSTOM'

export interface MacrosPer100g {
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG?: number | null
}

export interface CalculatedMacros {
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number | null
}

export interface FoodServingInput {
  label: string
  grams: number
}

export interface NormalizedFoodSeedItem {
  externalId: string
  name: string
  brand?: string | null
  barcode?: string | null
  source: FoodSource
  kcalPer100g: number
  proteinPer100g: number
  carbsPer100g: number
  fatPer100g: number
  fiberPer100g?: number | null
  extraNutrients?: Record<string, number | string | null>
  servings?: FoodServingInput[]
}

export interface RecipeIngredientInput {
  name?: string
  grams: number
  macrosPer100g: MacrosPer100g
  /** Must be false/undefined in the MVP (nested recipes are disallowed). */
  isRecipe?: boolean
}

export interface RecipeCalculationOptions {
  servingsCount: number
  /** Optional cooked/prepared final weight in grams. Falls back to sum of ingredient grams. */
  yieldWeightG?: number | null
}

export interface RecipeNutritionResult {
  totalRawWeightG: number
  effectiveWeightG: number
  servingsCount: number
  servingGrams: number
  totals: CalculatedMacros
  per100g: MacrosPer100g
  perServing: CalculatedMacros
}

export interface MacroTarget {
  targetKcal: number
  targetProteinG: number
  targetCarbsG: number
  targetFatG: number
}

export interface MacroProgress {
  consumed: number
  target: number
  remaining: number
  percentage: number
}

export interface DailyNutritionSummary {
  totals: CalculatedMacros
  progress: {
    kcal: MacroProgress
    proteinG: MacroProgress
    carbsG: MacroProgress
    fatG: MacroProgress
  } | null
}

export interface BiometricsInput {
  sex: Sex
  birthDate: CalendarDate
  heightCm: number
  weightKg: number
  activityLevel: ActivityLevel
  referenceDate: CalendarDate
}

export interface BiometricsEnergyResult {
  ageYears: number
  bmrKcal: number
  tdeeKcal: number
}

export interface GoalCalculationInput {
  tdeeKcal: number
  weightKg: number
  sex: Sex
  goalType: GoalType
  /** Weekly weight change magnitude or signed value in kg/week. */
  weeklyRateKg?: number
  proteinGPerKg?: number
  fatGPerKg?: number
  minKcalFloor?: number
}

export interface NutritionGoalTargets extends MacroTarget {
  goalType: GoalType
  signedWeeklyRateKg: number
  dailyCalorieDelta: number
  wasClampedToFloor: boolean
}

export interface WeightEntry {
  date: CalendarDate
  weightKg: number
}

export interface WeightMovingAveragePoint {
  date: CalendarDate
  weightKg: number
  movingAvg7d: number
  sampleSize: number
}

export interface DailyCalorieEntry {
  date: CalendarDate
  kcal: number
}

export interface AdaptiveTdeeOptions {
  /** Minimum ratio of BMR required to treat a logged day as complete (default 0.5). */
  minBmrRatio?: number
  /** Minimum complete calorie days required in each 7-day half of the 14-day window (default 5). */
  minValidCalorieDaysPerWeek?: number
  /** Minimum weight logs required in each 7-day half of the 14-day window (default 3). */
  minWeightEntriesPerWeek?: number
  /** Cap for any single suggested calorie adjustment in kcal/day (default 250). */
  maxAdjustmentKcal?: number
  /** Ignore tiny adjustments within ±deadbandKcal (default 75). */
  deadbandKcal?: number
  /** Minimum safe target kcal floor (default 1200). */
  minKcalFloor?: number
}

export interface AdaptiveTdeeInput {
  weightEntries: WeightEntry[]
  calorieEntries: DailyCalorieEntry[]
  currentTargetKcal: number
  bmrKcal: number
  goalType: GoalType
  /** Signed desired weekly rate in kg/week (e.g. -0.5 for CUT, +0.25 for BULK, 0 for MAINTAIN). */
  targetWeeklyRateKg: number
  /** Pure YYYY-MM-DD local date representing the end of the evaluation window. */
  referenceDate: CalendarDate
  options?: AdaptiveTdeeOptions
}

export type AdaptiveTdeeInsufficientReason =
  | 'INSUFFICIENT_WEIGHT_DATA'
  | 'INSUFFICIENT_CALORIE_DAYS'

export interface AdaptiveTdeeDiagnostics {
  windowStartDate: CalendarDate
  windowEndDate: CalendarDate
  minValidKcalThreshold: number
  week1WeightDays: number
  week2WeightDays: number
  week1ValidCalorieDays: number
  week2ValidCalorieDays: number
  excludedIncompleteCalorieDays: number
}

export interface AdaptiveTdeeInsufficientResult {
  status: 'INSUFFICIENT_DATA'
  reason: AdaptiveTdeeInsufficientReason
  diagnostics: AdaptiveTdeeDiagnostics
  estimatedTdeeKcal: null
  suggestedKcalAdjustment: null
  suggestedTargetKcal: null
}

export interface AdaptiveTdeeReadyResult {
  status: 'READY'
  diagnostics: AdaptiveTdeeDiagnostics
  avgDailyIntakeKcal: number
  startTrendWeightKg: number
  endTrendWeightKg: number
  observedWeeklyWeightChangeKg: number
  estimatedTdeeKcal: number
  suggestedKcalAdjustment: number
  suggestedTargetKcal: number
}

export type AdaptiveTdeeResult = AdaptiveTdeeInsufficientResult | AdaptiveTdeeReadyResult
