import { createCustomFood } from '../../repositories/foods.repo'
import {
  assertJsonObjectBody,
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
  const body = assertJsonObjectBody(await readBody(event))

  const rawMode = body.inputMode === undefined ? 'per100g' : body.inputMode
  if (rawMode !== 'per100g' && rawMode !== 'perServing') {
    throw badRequest('inputMode must be per100g or perServing')
  }

  const maxKcalInput = rawMode === 'per100g' ? 9999.99 : 99999.99
  const maxMacroInput = rawMode === 'per100g' ? 999.99 : 9999.99

  const food = await createCustomFood({
    name: assertNonEmptyString(body.name, 'name', 255),
    brand: parseOptionalString(body.brand, 'brand', 150),
    barcode: parseOptionalBarcode(body.barcode),
    inputMode: rawMode,
    servingGrams: parseOptionalPositiveNumber(body.servingGrams, 'servingGrams', {
      min: 0.01,
      max: 9999.99
    }),
    servingLabel: parseOptionalString(body.servingLabel, 'servingLabel', 100),
    kcal: assertNonNegativeNumber(body.kcal ?? body.kcalPer100g, 'kcal', maxKcalInput),
    proteinG: assertNonNegativeNumber(body.proteinG ?? body.proteinPer100g, 'proteinG', maxMacroInput),
    carbsG: assertNonNegativeNumber(body.carbsG ?? body.carbsPer100g, 'carbsG', maxMacroInput),
    fatG: assertNonNegativeNumber(body.fatG ?? body.fatPer100g, 'fatG', maxMacroInput),
    fiberG: parseOptionalNonNegativeNumber(body.fiberG ?? body.fiberPer100g, 'fiberG', maxMacroInput),
    servings: parseServingsList(body.servings)
  })

  setResponseStatus(event, 201)
  return { food }
})
