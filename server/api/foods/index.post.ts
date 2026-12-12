import { createCustomFood } from '../../repositories/foods.repo'
import {
  assertNonEmptyString,
  assertNonNegativeNumber,
  badRequest,
  parseOptionalBarcode,
  parseOptionalNonNegativeNumber,
  parseOptionalPositiveNumber,
  parseOptionalString,
  parseServingsList
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const rawMode = body.inputMode === undefined ? 'per100g' : body.inputMode
  if (rawMode !== 'per100g' && rawMode !== 'perServing') {
    throw badRequest('inputMode must be per100g or perServing')
  }

  const food = await createCustomFood({
    name: assertNonEmptyString(body.name, 'name', 255),
    brand: parseOptionalString(body.brand, 'brand', 150),
    barcode: parseOptionalBarcode(body.barcode),
    inputMode: rawMode,
    servingGrams: parseOptionalPositiveNumber(body.servingGrams, 'servingGrams'),
    servingLabel: parseOptionalString(body.servingLabel, 'servingLabel', 100),
    kcal: assertNonNegativeNumber(body.kcal ?? body.kcalPer100g, 'kcal'),
    proteinG: assertNonNegativeNumber(body.proteinG ?? body.proteinPer100g, 'proteinG'),
    carbsG: assertNonNegativeNumber(body.carbsG ?? body.carbsPer100g, 'carbsG'),
    fatG: assertNonNegativeNumber(body.fatG ?? body.fatPer100g, 'fatG'),
    fiberG: parseOptionalNonNegativeNumber(body.fiberG ?? body.fiberPer100g, 'fiberG'),
    servings: parseServingsList(body.servings)
  })

  setResponseStatus(event, 201)
  return { food }
})
