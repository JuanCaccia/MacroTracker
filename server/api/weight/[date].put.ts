import { upsertWeightLog } from '../../repositories/weight.repo'
import {
  assertCalendarDateParam,
  assertPositiveNumber,
  badRequest,
  parseOptionalString
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const loggedDate = assertCalendarDateParam(getRouterParam(event, 'date'), 'date')
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}

  const weightKg = assertPositiveNumber(body.weightKg, 'weightKg')
  if (weightKg >= 500) {
    throw badRequest('weightKg must be less than 500')
  }

  const notes = parseOptionalString(body.notes, 'notes', 500)
  const weightLog = await upsertWeightLog(loggedDate, weightKg, notes)

  return { weightLog }
})
