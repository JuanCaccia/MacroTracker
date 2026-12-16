import { searchLocalFoods } from '../../repositories/foods.repo'
import { parseOptionalString, parsePositiveIntQuery } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const q = parseOptionalString(queryParams.q, 'q', 120) ?? ''
  const limit = parsePositiveIntQuery(queryParams.limit, 20, 50)
  const excludeRecipes = queryParams.excludeRecipes === 'true' || queryParams.excludeRecipes === '1'

  const items = await searchLocalFoods(q, { limit, excludeRecipes })

  return {
    query: q,
    source: 'LOCAL',
    items
  }
})
