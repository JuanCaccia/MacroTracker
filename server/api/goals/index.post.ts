import { createNewGoal } from '../../repositories/profile-goals.repo'
import {
  assertCalendarDateParam,
  assertFiniteNumber,
  assertGoalType,
  assertNonNegativeNumber,
  assertPositiveNumber,
  badRequest
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const weeklyRateKg =
    body.weeklyRateKg !== undefined ? assertFiniteNumber(body.weeklyRateKg, 'weeklyRateKg') : 0
  if (weeklyRateKg < -2 || weeklyRateKg > 2) {
    throw badRequest('weeklyRateKg must be between -2.00 and 2.00')
  }

  const goal = await createNewGoal({
    goalType: assertGoalType(body.goalType),
    weeklyRateKg,
    targetKcal: assertPositiveNumber(body.targetKcal, 'targetKcal'),
    targetProteinG: assertNonNegativeNumber(body.targetProteinG, 'targetProteinG'),
    targetCarbsG: assertNonNegativeNumber(body.targetCarbsG, 'targetCarbsG'),
    targetFatG: assertNonNegativeNumber(body.targetFatG, 'targetFatG'),
    effectiveDate: assertCalendarDateParam(body.effectiveDate, 'effectiveDate')
  })

  setResponseStatus(event, 201)
  return { goal }
})
