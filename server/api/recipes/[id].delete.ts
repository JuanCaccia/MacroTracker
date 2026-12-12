import { deleteRecipe } from '../../repositories/foods.repo'
import { assertUuid } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'recipe id')
  await deleteRecipe(id)

  setResponseStatus(event, 204)
  return null
})
