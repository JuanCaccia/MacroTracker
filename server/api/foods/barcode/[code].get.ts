import { createError } from 'h3'
import { lookupOrCacheBarcode } from '../../../services/food-catalog.service'
import { normalizeBarcode } from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const code = normalizeBarcode(getRouterParam(event, 'code'))
  const result = await lookupOrCacheBarcode(code)

  if (!result.food) {
    throw createError({
      statusCode: 404,
      statusMessage: `No food found for barcode ${code}`,
      data: {
        code: 'BARCODE_NOT_FOUND',
        barcode: code,
        variants: result.variants,
        attemptedSources: result.attemptedSources
      }
    })
  }

  return result
})
