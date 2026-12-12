import { lookupOrCacheBarcode } from '../../../services/food-catalog.service'
import { normalizeBarcode, notFound } from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const code = normalizeBarcode(getRouterParam(event, 'code'))
  const result = await lookupOrCacheBarcode(code)

  if (!result.food) {
    throw notFound(`No food found for barcode ${code}`)
  }

  return result
})
