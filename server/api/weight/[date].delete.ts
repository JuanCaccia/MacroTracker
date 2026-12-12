import { deleteWeightLog } from '../../repositories/weight.repo'
import { assertCalendarDateParam } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const loggedDate = assertCalendarDateParam(getRouterParam(event, 'date'), 'date')
  await deleteWeightLog(loggedDate)

  setResponseStatus(event, 204)
  return null
})
