import { cacheExternalCandidate } from '../../services/food-catalog.service'
import {
  assertNonEmptyString,
  assertNonNegativeNumber,
  badRequest,
  parseOptionalBarcode,
  parseOptionalNonNegativeNumber,
  parseOptionalString,
  parseServingsList
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const rawSource = typeof body.source === 'string' ? body.source.toUpperCase() : ''
  if (rawSource !== 'OFF' && rawSource !== 'USDA' && rawSource !== 'FATSECRET') {
    throw badRequest('source must be OFF, USDA, or FATSECRET')
  }

  const extraNutrients =
    body.extraNutrients && typeof body.extraNutrients === 'object' && !Array.isArray(body.extraNutrients)
      ? (body.extraNutrients as Record<string, number | string | null>)
      : {}

  const food = await cacheExternalCandidate({
    externalId: assertNonEmptyString(body.externalId, 'externalId', 100),
    name: assertNonEmptyString(body.name, 'name', 255),
    brand: parseOptionalString(body.brand, 'brand', 150),
    barcode: parseOptionalBarcode(body.barcode),
    source: rawSource,
    isVerified: body.isVerified !== false,
    kcalPer100g: assertNonNegativeNumber(body.kcalPer100g, 'kcalPer100g'),
    proteinPer100g: assertNonNegativeNumber(body.proteinPer100g, 'proteinPer100g'),
    carbsPer100g: assertNonNegativeNumber(body.carbsPer100g, 'carbsPer100g'),
    fatPer100g: assertNonNegativeNumber(body.fatPer100g, 'fatPer100g'),
    fiberPer100g: parseOptionalNonNegativeNumber(body.fiberPer100g, 'fiberPer100g'),
    extraNutrients,
    servings: parseServingsList(body.servings)
  })

  return { food }
})
