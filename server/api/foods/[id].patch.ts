import { updateCustomFood } from '../../repositories/foods.repo'
import {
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
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const food = await updateCustomFood(id, {
    name: body.name !== undefined ? assertNonEmptyString(body.name, 'name', 255) : undefined,
    brand: body.brand !== undefined ? parseOptionalString(body.brand, 'brand', 150) : undefined,
    barcode: body.barcode !== undefined ? parseOptionalBarcode(body.barcode) : undefined,
    kcalPer100g:
      body.kcalPer100g !== undefined
        ? assertNonNegativeNumber(body.kcalPer100g, 'kcalPer100g')
        : undefined,
    proteinPer100g:
      body.proteinPer100g !== undefined
        ? assertNonNegativeNumber(body.proteinPer100g, 'proteinPer100g')
        : undefined,
    carbsPer100g:
      body.carbsPer100g !== undefined
        ? assertNonNegativeNumber(body.carbsPer100g, 'carbsPer100g')
        : undefined,
    fatPer100g:
      body.fatPer100g !== undefined
        ? assertNonNegativeNumber(body.fatPer100g, 'fatPer100g')
        : undefined,
    fiberPer100g:
      body.fiberPer100g !== undefined
        ? parseOptionalNonNegativeNumber(body.fiberPer100g, 'fiberPer100g')
        : undefined,
    servings: body.servings !== undefined ? parseServingsList(body.servings) : undefined
  })

  return { food }
})
