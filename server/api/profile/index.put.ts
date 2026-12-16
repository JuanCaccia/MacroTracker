import { upsertUserProfile } from '../../repositories/profile-goals.repo'
import { DEFAULT_MEAL_SLOTS } from '../../utils/tracker-types'
import {
  assertActivityLevel,
  assertCalendarDateParam,
  assertJsonObjectBody,
  assertMealSlots,
  assertPositiveNumber,
  assertSex,
  badRequest
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = assertJsonObjectBody(await readBody(event))

  const heightCm = Math.round(
    assertPositiveNumber(body.heightCm, 'heightCm', { min: 100, max: 250 })
  )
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
