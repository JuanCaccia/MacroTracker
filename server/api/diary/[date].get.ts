import { calculateDailyNutritionSummary, sumMacros } from '../../../domain/nutrition'
import { listFoodLogsByDate } from '../../repositories/diary.repo'
import { getGoalForDate, getUserProfile } from '../../repositories/profile-goals.repo'
import { getWeightByDate } from '../../repositories/weight.repo'
import {
  DEFAULT_MEAL_SLOTS,
  type DiaryDayDTO,
  type DiaryMealBlockDTO,
  type FoodLogDTO
} from '../../utils/tracker-types'
import { assertCalendarDateParam } from '../../utils/validation'

function toCalculatedMacro(log: FoodLogDTO) {
  return {
    kcal: log.kcalSnapshot,
    proteinG: log.proteinSnapshot,
    carbsG: log.carbsSnapshot,
    fatG: log.fatSnapshot,
    fiberG: null
  }
}

export default defineEventHandler(async (event): Promise<DiaryDayDTO> => {
  const date = assertCalendarDateParam(getRouterParam(event, 'date'), 'date')

  const [profile, activeGoal, logs, weightLog] = await Promise.all([
    getUserProfile(),
    getGoalForDate(date),
    listFoodLogsByDate(date),
    getWeightByDate(date)
  ])

  const configuredSlots = profile?.mealSlots ?? [...DEFAULT_MEAL_SLOTS]

  // Preserve any historical logs whose slot was later renamed or removed from meal_slots
  const allSlots = [...configuredSlots]
  for (const log of logs) {
    if (!allSlots.includes(log.mealSlot)) {
      allSlots.push(log.mealSlot)
    }
  }

  const logsBySlot = new Map<string, FoodLogDTO[]>()
  for (const log of logs) {
    const bucket = logsBySlot.get(log.mealSlot) ?? []
    bucket.push(log)
    logsBySlot.set(log.mealSlot, bucket)
  }

  const blocks: DiaryMealBlockDTO[] = allSlots.map((mealSlot) => {
    const items = logsBySlot.get(mealSlot) ?? []
    return {
      mealSlot,
      items,
      subtotal: sumMacros(items.map(toCalculatedMacro))
    }
  })

  const summary = calculateDailyNutritionSummary(
    logs.map(toCalculatedMacro),
    activeGoal
      ? {
          targetKcal: activeGoal.targetKcal,
          targetProteinG: activeGoal.targetProteinG,
          targetCarbsG: activeGoal.targetCarbsG,
          targetFatG: activeGoal.targetFatG
        }
      : null
  )

  return {
    date,
    needsOnboarding: profile === null || activeGoal === null,
    profile,
    activeGoal,
    mealSlots: configuredSlots,
    blocks,
    summary,
    weightLog
  }
})
