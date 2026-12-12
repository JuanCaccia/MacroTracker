import { upsertUserProfile } from '../../repositories/profile-goals.repo'
import { DEFAULT_MEAL_SLOTS } from '../../utils/tracker-types'
import {
  assertActivityLevel,
  assertCalendarDateParam,
  assertMealSlots,
  assertPositiveNumber,
  assertSex,
  badRequest
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const heightCm = Math.round(assertPositiveNumber(body.heightCm, 'heightCm'))
  if (heightCm < 100 || heightCm > 250) {
    throw badRequest('heightCm must be between 100 and 250')
  }

  const mealSlots =
    body.mealSlots !== undefined ? assertMealSlots(body.mealSlots) : [...DEFAULT_MEAL_SLOTS]

  const profile = await upsertUserProfile({
    sex: assertSex(body.sex),
    birthDate: assertCalendarDateParam(body.birthDate, 'birthDate'),
    heightCm,
    activityLevel: assertActivityLevel(body.activityLevel),
    mealSlots
  })

  return { profile }
})
