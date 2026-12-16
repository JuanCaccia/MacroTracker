import { createNewGoal } from '../../repositories/profile-goals.repo'
import {
  assertCalendarDateParam,
  assertFiniteNumber,
  assertGoalType,
  assertJsonObjectBody,
  assertNonNegativeNumber,
  assertPositiveNumber
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = assertJsonObjectBody(await readBody(event))

  const weeklyRateKg =
    body.weeklyRateKg !== undefined
      ? assertFiniteNumber(body.weeklyRateKg, 'weeklyRateKg', { min: -2, max: 2 })
      : 0

  const goal = await createNewGoal({
    goalType: assertGoalType(body.goalType),
    weeklyRateKg,
    targetKcal: assertPositiveNumber(body.targetKcal, 'targetKcal', { min: 1, max: 25000 }),
    targetProteinG: assertNonNegativeNumber(body.targetProteinG, 'targetProteinG', 2000),
    targetCarbsG: assertNonNegativeNumber(body.targetCarbsG, 'targetCarbsG', 3000),
    targetFatG: assertNonNegativeNumber(body.targetFatG, 'targetFatG', 1000),
    effectiveDate: assertCalendarDateParam(body.effectiveDate, 'effectiveDate')
  })

  setResponseStatus(event, 201)
  return { goal }
})
