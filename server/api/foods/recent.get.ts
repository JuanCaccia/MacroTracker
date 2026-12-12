import { listRecentAndFrequentFoods } from '../../repositories/foods.repo'
import { parsePositiveIntQuery } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const limit = parsePositiveIntQuery(queryParams.limit, 20, 50)
  const items = await listRecentAndFrequentFoods(limit)

  return { items }
})
