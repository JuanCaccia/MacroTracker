import { searchExternalFoods } from '../../../services/food-catalog.service'
import { assertNonEmptyString, badRequest, parsePositiveIntQuery } from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const q = assertNonEmptyString(queryParams.q, 'q', 120)
  const limit = parsePositiveIntQuery(queryParams.limit, 10, 25)
  const rawSource = typeof queryParams.source === 'string' ? queryParams.source.toUpperCase() : 'ALL'

  if (rawSource !== 'ALL' && rawSource !== 'OFF' && rawSource !== 'USDA') {
    throw badRequest('source must be one of: all, OFF, USDA')
  }

  const source = rawSource === 'ALL' ? 'all' : rawSource
  const result = await searchExternalFoods(q, { source, limit })

  return {
    query: q,
    ...result
  }
})
