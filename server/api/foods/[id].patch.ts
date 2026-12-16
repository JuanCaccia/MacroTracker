import { updateCustomFood } from '../../repositories/foods.repo'
import {
  assertJsonObjectBody,
  assertNonEmptyString,
  assertNonNegativeNumber,
  assertUuid,
  parseOptionalBarcode,
  parseOptionalNonNegativeNumber,
  parseOptionalString,
  parseServingsList
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'food id')
  const body = assertJsonObjectBody(await readBody(event))

  const food = await updateCustomFood(id, {
    name: body.name !== undefined ? assertNonEmptyString(body.name, 'name', 255) : undefined,
    brand: body.brand !== undefined ? parseOptionalString(body.brand, 'brand', 150) : undefined,
    barcode: body.barcode !== undefined ? parseOptionalBarcode(body.barcode) : undefined,
    kcalPer100g:
      body.kcalPer100g !== undefined
        ? assertNonNegativeNumber(body.kcalPer100g, 'kcalPer100g', 9999.99)
        : undefined,
    proteinPer100g:
      body.proteinPer100g !== undefined
        ? assertNonNegativeNumber(body.proteinPer100g, 'proteinPer100g', 999.99)
        : undefined,
    carbsPer100g:
      body.carbsPer100g !== undefined
        ? assertNonNegativeNumber(body.carbsPer100g, 'carbsPer100g', 999.99)
        : undefined,
    fatPer100g:
      body.fatPer100g !== undefined
        ? assertNonNegativeNumber(body.fatPer100g, 'fatPer100g', 999.99)
        : undefined,
    fiberPer100g:
      body.fiberPer100g !== undefined
        ? parseOptionalNonNegativeNumber(body.fiberPer100g, 'fiberPer100g', 999.99)
        : undefined,
    servings: body.servings !== undefined ? parseServingsList(body.servings) : undefined
  })

  return { food }
})
