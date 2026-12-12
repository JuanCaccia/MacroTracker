import { deleteFood } from '../../repositories/foods.repo'
import { assertUuid } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'food id')
  await deleteFood(id)

  setResponseStatus(event, 204)
  return null
})
