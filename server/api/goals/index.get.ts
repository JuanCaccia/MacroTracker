import { getActiveGoal, listGoalsHistory } from '../../repositories/profile-goals.repo'

export default defineEventHandler(async () => {
  const [activeGoal, history] = await Promise.all([getActiveGoal(), listGoalsHistory()])

  return {
    activeGoal,
    history
  }
})
