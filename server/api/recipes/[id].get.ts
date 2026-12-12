import { findRecipeDetailById } from '../../repositories/foods.repo'
import { assertUuid, notFound } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'recipe id')
  const recipe = await findRecipeDetailById(id)

  if (!recipe) {
    throw notFound('Recipe not found')
  }

  return { recipe }
})
