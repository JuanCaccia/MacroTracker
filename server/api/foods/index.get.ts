import { listCustomFoodsAndRecipes } from '../../repositories/foods.repo'
import { badRequest, parsePositiveIntQuery } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const rawType = typeof queryParams.type === 'string' ? queryParams.type.toLowerCase() : 'all'

  if (rawType !== 'all' && rawType !== 'custom' && rawType !== 'recipe') {
    throw badRequest('type must be one of: all, custom, recipe')
  }

  const search = typeof queryParams.q === 'string' ? queryParams.q : ''
  const limit = parsePositiveIntQuery(queryParams.limit, 100, 200)

  const items = await listCustomFoodsAndRecipes({
    type: rawType,
    search,
    limit
  })

  return { items }
})
