import { updateRecipe } from '../../repositories/foods.repo'
import {
  assertJsonObjectBody,
  assertNonEmptyString,
  assertPositiveNumber,
  assertUuid,
  parseOptionalPositiveNumber,
  parseRecipeIngredients
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'recipe id')
  const body = assertJsonObjectBody(await readBody(event))

  const recipe = await updateRecipe(id, {
    name: assertNonEmptyString(body.name, 'name', 255),
    servingsCount: assertPositiveNumber(body.servingsCount, 'servingsCount', { min: 0.01, max: 1000 }),
    yieldWeightG: parseOptionalPositiveNumber(body.yieldWeightG, 'yieldWeightG', {
      min: 0.01,
      max: 99999.99
    }),
    ingredients: parseRecipeIngredients(body.ingredients)
  })

  return { recipe }
})
