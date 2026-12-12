import { findFoodById } from '../../repositories/foods.repo'
import { assertUuid, notFound } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'food id')
  const food = await findFoodById(id)

  if (!food) {
    throw notFound('Food not found')
  }

  return { food }
})
