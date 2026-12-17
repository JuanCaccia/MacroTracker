import { deleteFoodLog } from '../../../repositories/diary.repo'
import { assertUuid } from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'log id')
  await deleteFoodLog(id)

  setResponseStatus(event, 204)
  return null
})
