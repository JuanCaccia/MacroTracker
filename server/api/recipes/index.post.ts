import { createRecipe } from '../../repositories/foods.repo'
import type { RecipeIngredientPayload } from '../../utils/food-types'
import {
  assertNonEmptyString,
  assertPositiveNumber,
  assertUuid,
  badRequest,
  parseOptionalPositiveNumber
} from '../../utils/validation'

function parseRecipeIngredients(raw: unknown): RecipeIngredientPayload[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw badRequest('ingredients must be a non-empty array')
  }

  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw badRequest(`ingredients[${idx}] must be an object`)
    }
    const obj = item as Record<string, unknown>
    return {
      ingredientFoodId: assertUuid(obj.ingredientFoodId, `ingredients[${idx}].ingredientFoodId`),
      grams: assertPositiveNumber(obj.grams, `ingredients[${idx}].grams`)
    }
  })
}

export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const recipe = await createRecipe({
    name: assertNonEmptyString(body.name, 'name', 255),
    servingsCount: assertPositiveNumber(body.servingsCount, 'servingsCount'),
    yieldWeightG: parseOptionalPositiveNumber(body.yieldWeightG, 'yieldWeightG'),
    ingredients: parseRecipeIngredients(body.ingredients)
  })

  setResponseStatus(event, 201)
  return { recipe }
})
