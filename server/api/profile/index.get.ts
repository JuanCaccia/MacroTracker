import { getUserProfile } from '../../repositories/profile-goals.repo'
import { DEFAULT_MEAL_SLOTS } from '../../utils/tracker-types'

export default defineEventHandler(async () => {
  const profile = await getUserProfile()

  return {
    profile,
    needsOnboarding: profile === null,
    defaultMealSlots: [...DEFAULT_MEAL_SLOTS]
  }
})
