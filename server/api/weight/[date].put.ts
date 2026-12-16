import { upsertWeightLog } from '../../repositories/weight.repo'
import {
  assertCalendarDateParam,
  assertJsonObjectBody,
  assertPositiveNumber,
  parseOptionalString
} from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const loggedDate = assertCalendarDateParam(getRouterParam(event, 'date'), 'date')
  const body = assertJsonObjectBody(await readBody(event))

  const weightKg = assertPositiveNumber(body.weightKg, 'weightKg', { min: 0.01, max: 499.99 })

  const notes = parseOptionalString(body.notes, 'notes', 500)
  const weightLog = await upsertWeightLog(loggedDate, weightKg, notes)

  return { weightLog }
})
