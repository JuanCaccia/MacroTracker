import { addDays } from '../../../domain/date'
import { calculateWeightMovingAverage7d } from '../../../domain/weight'
import { listWeightLogs } from '../../repositories/weight.repo'
import { badRequest, parseOptionalCalendarDateQuery } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)
  const fromDate = parseOptionalCalendarDateQuery(queryParams.from, 'from')
  const toDate = parseOptionalCalendarDateQuery(queryParams.to, 'to')

  if (fromDate && toDate && fromDate > toDate) {
    throw badRequest('from date cannot be later than to date')
  }

  // Fetch 6 extra prior days so the 7-day moving average at `fromDate` is accurate
  const fetchFrom = fromDate ? addDays(fromDate, -6) : undefined
  const allLogs = await listWeightLogs({ fromDate: fetchFrom, toDate })

  const fullSeries = calculateWeightMovingAverage7d(
    allLogs.map((log) => ({ date: log.loggedDate, weightKg: log.weightKg }))
  )

  const logs = fromDate ? allLogs.filter((log) => log.loggedDate >= fromDate) : allLogs
  const series = fromDate ? fullSeries.filter((point) => point.date >= fromDate) : fullSeries

  return {
    logs,
    series
  }
})
