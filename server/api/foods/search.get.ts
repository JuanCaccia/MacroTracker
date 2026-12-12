import { searchLocalFoods } from '../../repositories/foods.repo'
import { parsePositiveIntQuery } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const q = typeof queryParams.q === 'string' ? queryParams.q : ''
  const limit = parsePositiveIntQuery(queryParams.limit, 20, 50)
  const excludeRecipes = queryParams.excludeRecipes === 'true' || queryParams.excludeRecipes === '1'

  const items = await searchLocalFoods(q, { limit, excludeRecipes })

  return {
    query: q.trim(),
    source: 'LOCAL',
    items
  }
})
