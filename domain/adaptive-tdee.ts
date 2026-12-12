import { addDays, assertCalendarDate, compareCalendarDates, diffCalendarDays } from './date'
import { KCAL_PER_KG_BODY_WEIGHT } from './energy'
import { roundTo } from './nutrition'
import type {
  AdaptiveTdeeDiagnostics,
  AdaptiveTdeeInput,
  AdaptiveTdeeResult,
  CalendarDate,
  DailyCalorieEntry
} from './types'
import { calculateWeightMovingAverage7d } from './weight'

const DEFAULT_MIN_BMR_RATIO = 0.5
const DEFAULT_MIN_VALID_CALORIE_DAYS_PER_WEEK = 5
const DEFAULT_MIN_WEIGHT_ENTRIES_PER_WEEK = 3
const DEFAULT_MAX_ADJUSTMENT_KCAL = 250
const DEFAULT_DEADBAND_KCAL = 75
const DEFAULT_MIN_KCAL_FLOOR = 1200
const MIN_TREND_SPAN_DAYS = 3

function isWithinRange(date: CalendarDate, start: CalendarDate, end: CalendarDate): boolean {
  return compareCalendarDates(date, start) >= 0 && compareCalendarDates(date, end) <= 0
}

/**
 * Estimates real TDEE and suggests a bounded calorie adjustment over a 14-day window
 * by comparing 7-day moving average weight trend changes against valid logged calorie intake.
 *
 * Safeguards:
 * - Excludes incomplete calorie days (0 kcal or below minBmrRatio * BMR, default 50% BMR).
 * - Requires a minimum number of valid calorie days and weight logs in both weeks.
 * - Applies deadband and caps per-iteration adjustments to prevent abrupt swings.
 */
export function calculateAdaptiveTdee(input: AdaptiveTdeeInput): AdaptiveTdeeResult {
  const referenceDate = assertCalendarDate(input.referenceDate, 'referenceDate')

  if (!Number.isFinite(input.currentTargetKcal) || input.currentTargetKcal <= 0) {
    throw new RangeError('currentTargetKcal must be a finite positive number')
  }
  if (!Number.isFinite(input.bmrKcal) || input.bmrKcal <= 0) {
    throw new RangeError('bmrKcal must be a finite positive number')
  }
  if (!Number.isFinite(input.targetWeeklyRateKg)) {
    throw new RangeError('targetWeeklyRateKg must be a finite number')
  }

  const minBmrRatio = input.options?.minBmrRatio ?? DEFAULT_MIN_BMR_RATIO
  const minValidCalorieDaysPerWeek =
    input.options?.minValidCalorieDaysPerWeek ?? DEFAULT_MIN_VALID_CALORIE_DAYS_PER_WEEK
  const minWeightEntriesPerWeek =
    input.options?.minWeightEntriesPerWeek ?? DEFAULT_MIN_WEIGHT_ENTRIES_PER_WEEK
  const maxAdjustmentKcal = input.options?.maxAdjustmentKcal ?? DEFAULT_MAX_ADJUSTMENT_KCAL
  const deadbandKcal = input.options?.deadbandKcal ?? DEFAULT_DEADBAND_KCAL
  const minKcalFloor = input.options?.minKcalFloor ?? DEFAULT_MIN_KCAL_FLOOR

  const windowEndDate = referenceDate
  const windowStartDate = addDays(referenceDate, -13)
  const week1EndDate = addDays(referenceDate, -7)
  const week2StartDate = addDays(referenceDate, -6)

  const minValidKcalThreshold = Math.round(input.bmrKcal * minBmrRatio)

  // Compute 7d moving average on all weight entries up to referenceDate
  const historicalWeights = input.weightEntries.filter(
    (entry) => compareCalendarDates(assertCalendarDate(entry.date, 'weight entry date'), referenceDate) <= 0
  )
  const weightSeries = calculateWeightMovingAverage7d(historicalWeights)

  const week1Weights = weightSeries.filter((point) =>
    isWithinRange(point.date, windowStartDate, week1EndDate)
  )
  const week2Weights = weightSeries.filter((point) =>
    isWithinRange(point.date, week2StartDate, windowEndDate)
  )

  // Deduplicate calorie logs by date within the 14-day window
  const caloriesByDate = new Map<CalendarDate, DailyCalorieEntry>()
  for (const entry of input.calorieEntries) {
    const validDate = assertCalendarDate(entry.date, 'calorie entry date')
    if (!Number.isFinite(entry.kcal) || entry.kcal < 0) {
      throw new RangeError(`kcal must be a finite non-negative number (date: ${validDate})`)
    }
    if (isWithinRange(validDate, windowStartDate, windowEndDate)) {
      caloriesByDate.set(validDate, { date: validDate, kcal: entry.kcal })
    }
  }

  const validCalories: DailyCalorieEntry[] = []
  let week1ValidCalorieDays = 0
  let week2ValidCalorieDays = 0
  let excludedIncompleteCalorieDays = 0

  for (const entry of caloriesByDate.values()) {
    const isComplete = entry.kcal > 0 && entry.kcal >= minValidKcalThreshold
    if (!isComplete) {
      excludedIncompleteCalorieDays += 1
      continue
    }

    validCalories.push(entry)
    if (isWithinRange(entry.date, windowStartDate, week1EndDate)) {
      week1ValidCalorieDays += 1
    } else {
      week2ValidCalorieDays += 1
    }
  }

  const diagnostics: AdaptiveTdeeDiagnostics = {
    windowStartDate,
    windowEndDate,
    minValidKcalThreshold,
    week1WeightDays: week1Weights.length,
    week2WeightDays: week2Weights.length,
    week1ValidCalorieDays,
    week2ValidCalorieDays,
    excludedIncompleteCalorieDays
  }

  const startTrendPoint = week1Weights[week1Weights.length - 1]
  const endTrendPoint = week2Weights[week2Weights.length - 1]
  const trendSpanDays =
    startTrendPoint && endTrendPoint
      ? diffCalendarDays(startTrendPoint.date, endTrendPoint.date)
      : 0

  if (
    week1Weights.length < minWeightEntriesPerWeek ||
    week2Weights.length < minWeightEntriesPerWeek ||
    !startTrendPoint ||
    !endTrendPoint ||
    trendSpanDays < MIN_TREND_SPAN_DAYS
  ) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'INSUFFICIENT_WEIGHT_DATA',
      diagnostics,
      estimatedTdeeKcal: null,
      suggestedKcalAdjustment: null,
      suggestedTargetKcal: null
    }
  }

  if (
    week1ValidCalorieDays < minValidCalorieDaysPerWeek ||
    week2ValidCalorieDays < minValidCalorieDaysPerWeek
  ) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'INSUFFICIENT_CALORIE_DAYS',
      diagnostics,
      estimatedTdeeKcal: null,
      suggestedKcalAdjustment: null,
      suggestedTargetKcal: null
    }
  }

  const totalValidKcal = validCalories.reduce((sum, entry) => sum + entry.kcal, 0)
  const avgDailyIntakeKcal = Math.round(totalValidKcal / validCalories.length)

  const trendWeightDiffKg = endTrendPoint.movingAvg7d - startTrendPoint.movingAvg7d
  const observedWeeklyWeightChangeKg = roundTo((trendWeightDiffKg * 7) / trendSpanDays, 3)

  // Daily energy imbalance implied by weight trend: weeklyWeightChangeKg * 7700 / 7 = weeklyWeightChangeKg * 1100
  const impliedDailyEnergyBalanceKcal =
    (observedWeeklyWeightChangeKg * KCAL_PER_KG_BODY_WEIGHT) / 7
  const estimatedTdeeKcal = Math.round(avgDailyIntakeKcal - impliedDailyEnergyBalanceKcal)

  const effectiveTargetWeeklyRateKg =
    input.goalType === 'MAINTAIN' ? 0 : input.targetWeeklyRateKg
  const desiredDailyDeltaKcal =
    (effectiveTargetWeeklyRateKg * KCAL_PER_KG_BODY_WEIGHT) / 7

  const idealTargetKcal = Math.round(estimatedTdeeKcal + desiredDailyDeltaKcal)
  const rawAdjustment = idealTargetKcal - Math.round(input.currentTargetKcal)

  let boundedAdjustment = 0
  if (Math.abs(rawAdjustment) >= deadbandKcal) {
    boundedAdjustment = Math.max(-maxAdjustmentKcal, Math.min(maxAdjustmentKcal, rawAdjustment))
  }

  const currentRounded = Math.round(input.currentTargetKcal)
  const suggestedTargetKcal = Math.max(minKcalFloor, currentRounded + boundedAdjustment)
  const suggestedKcalAdjustment = suggestedTargetKcal - currentRounded

  return {
    status: 'READY',
    diagnostics,
    avgDailyIntakeKcal,
    startTrendWeightKg: startTrendPoint.movingAvg7d,
    endTrendWeightKg: endTrendPoint.movingAvg7d,
    observedWeeklyWeightChangeKg,
    estimatedTdeeKcal,
    suggestedKcalAdjustment,
    suggestedTargetKcal
  }
}
