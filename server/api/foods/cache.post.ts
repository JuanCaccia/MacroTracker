import { cacheExternalCandidate } from '../../services/food-catalog.service'
import {
  assertJsonObjectBody,
  assertNonEmptyString,
  assertNonNegativeNumber,
  badRequest,
  parseExtraNutrients,
  parseOptionalBarcode,
  parseOptionalNonNegativeNumber,
  parseOptionalString,
  parseServingsList
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = assertJsonObjectBody(await readBody(event))

  const rawSource = typeof body.source === 'string' ? body.source.toUpperCase() : ''
  if (rawSource !== 'OFF' && rawSource !== 'USDA' && rawSource !== 'FATSECRET') {
    throw badRequest('source must be OFF, USDA, or FATSECRET')
  }

  const food = await cacheExternalCandidate({
    externalId: assertNonEmptyString(body.externalId, 'externalId', 100),
    name: assertNonEmptyString(body.name, 'name', 255),
    brand: parseOptionalString(body.brand, 'brand', 150),
    barcode: parseOptionalBarcode(body.barcode),
    source: rawSource,
    isVerified: body.isVerified !== false,
    kcalPer100g: assertNonNegativeNumber(body.kcalPer100g, 'kcalPer100g', 9999.99),
    proteinPer100g: assertNonNegativeNumber(body.proteinPer100g, 'proteinPer100g', 999.99),
    carbsPer100g: assertNonNegativeNumber(body.carbsPer100g, 'carbsPer100g', 999.99),
    fatPer100g: assertNonNegativeNumber(body.fatPer100g, 'fatPer100g', 999.99),
    fiberPer100g: parseOptionalNonNegativeNumber(body.fiberPer100g, 'fiberPer100g', 999.99),
    extraNutrients: parseExtraNutrients(body.extraNutrients),
    servings: parseServingsList(body.servings)
  })

  return { food }
})
