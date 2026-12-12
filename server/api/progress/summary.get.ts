import { calculateAdaptiveTdee } from '../../../domain/adaptive-tdee'
import { addDays } from '../../../domain/date'
import { calculateBiometricsEnergy } from '../../../domain/energy'
import { roundTo } from '../../../domain/nutrition'
import { calculateWeightMovingAverage7d } from '../../../domain/weight'
import { listDailyNutritionTotals } from '../../repositories/diary.repo'
import { getActiveGoal, getUserProfile } from '../../repositories/profile-goals.repo'
import { getLatestWeight, listWeightLogs } from '../../repositories/weight.repo'
import type { ProgressSummaryDTO } from '../../utils/tracker-types'
import { assertCalendarDateParam, parsePositiveIntQuery } from '../../utils/validation'

export default defineEventHandler(async (event): Promise<ProgressSummaryDTO> => {
  const queryParams = getQuery(event)
  const today = assertCalendarDateParam(queryParams.today, 'today')
  const rangeDays = parsePositiveIntQuery(queryParams.rangeDays, 30, 365)

  const rangeStart = addDays(today, -(rangeDays - 1))
  const weekStart = addDays(today, -6)
  const adaptiveWindowStart = addDays(today, -13)

  // Fetch extra history for accurate 7d moving averages at the start of both the chart and adaptive window
  const earliestNeededDate =
    rangeStart < adaptiveWindowStart ? addDays(rangeStart, -6) : addDays(adaptiveWindowStart, -6)

  const [profile, activeGoal, latestWeight, weightLogs, nutritionTotals14d] = await Promise.all([
    getUserProfile(),
    getActiveGoal(),
    getLatestWeight(today),
    listWeightLogs({ fromDate: earliestNeededDate, toDate: today }),
    listDailyNutritionTotals(adaptiveWindowStart, today)
  ])

  const fullWeightSeries = calculateWeightMovingAverage7d(
    weightLogs.map((log) => ({ date: log.loggedDate, weightKg: log.weightKg }))
  )
  const weightSeries = fullWeightSeries.filter((point) => point.date >= rangeStart)

  // Weekly adherence over the last 7 calendar days [today - 6, today]
  const weeklyTotals = nutritionTotals14d.filter((day) => day.date >= weekStart)
  const daysLogged = weeklyTotals.length
  const avgKcal =
    daysLogged > 0
      ? Math.round(weeklyTotals.reduce((sum, day) => sum + day.kcal, 0) / daysLogged)
      : 0
  const avgProteinG =
    daysLogged > 0
      ? roundTo(weeklyTotals.reduce((sum, day) => sum + day.proteinG, 0) / daysLogged, 1)
      : 0

  const targetKcal = activeGoal?.targetKcal ?? null
  const targetProteinG = activeGoal?.targetProteinG ?? null

  const kcalAdherencePct =
    targetKcal && targetKcal > 0 && daysLogged > 0
      ? roundTo((avgKcal / targetKcal) * 100, 1)
      : null
  const proteinAdherencePct =
    targetProteinG && targetProteinG > 0 && daysLogged > 0
      ? roundTo((avgProteinG / targetProteinG) * 100, 1)
      : null

  let bmrKcal: number | null = null
  let initialTdeeKcal: number | null = null
  let adaptiveTdee = null
  let adaptiveTdeeUnavailableReason: ProgressSummaryDTO['adaptiveTdeeUnavailableReason'] = null

  if (!profile) {
    adaptiveTdeeUnavailableReason = 'MISSING_PROFILE'
  } else if (!latestWeight) {
    adaptiveTdeeUnavailableReason = 'MISSING_WEIGHT'
  } else {
    const energy = calculateBiometricsEnergy({
      sex: profile.sex,
      birthDate: profile.birthDate,
      heightCm: profile.heightCm,
      weightKg: latestWeight.weightKg,
      activityLevel: profile.activityLevel,
      referenceDate: today
    })
    bmrKcal = energy.bmrKcal
    initialTdeeKcal = energy.tdeeKcal

    if (!activeGoal) {
      adaptiveTdeeUnavailableReason = 'MISSING_ACTIVE_GOAL'
    } else {
      adaptiveTdee = calculateAdaptiveTdee({
        weightEntries: weightLogs.map((log) => ({
          date: log.loggedDate,
          weightKg: log.weightKg
        })),
        calorieEntries: nutritionTotals14d.map((day) => ({
          date: day.date,
          kcal: day.kcal
        })),
        currentTargetKcal: activeGoal.targetKcal,
        bmrKcal,
        goalType: activeGoal.goalType,
        targetWeeklyRateKg: activeGoal.weeklyRateKg,
        referenceDate: today
      })
    }
  }

  return {
    today,
    rangeDays,
    profile,
    activeGoal,
    latestWeight,
    weightSeries,
    weeklyAdherence: {
      fromDate: weekStart,
      toDate: today,
      daysLogged,
      avgKcal,
      avgProteinG,
      targetKcal,
      targetProteinG,
      kcalAdherencePct,
      proteinAdherencePct,
      daily: weeklyTotals
    },
    bmrKcal,
    initialTdeeKcal,
    adaptiveTdee,
    adaptiveTdeeUnavailableReason
  }
})
