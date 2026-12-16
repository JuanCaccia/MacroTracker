import { createRecipe } from '../../repositories/foods.repo'
import {
  assertJsonObjectBody,
  assertNonEmptyString,
  assertPositiveNumber,
  parseOptionalPositiveNumber,
  parseRecipeIngredients
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = assertJsonObjectBody(await readBody(event))

  const recipe = await createRecipe({
    name: assertNonEmptyString(body.name, 'name', 255),
    servingsCount: assertPositiveNumber(body.servingsCount, 'servingsCount', { min: 0.01, max: 1000 }),
    yieldWeightG: parseOptionalPositiveNumber(body.yieldWeightG, 'yieldWeightG', {
      min: 0.01,
      max: 99999.99
    }),
    ingredients: parseRecipeIngredients(body.ingredients)
  })

  setResponseStatus(event, 201)
  return { recipe }
})
