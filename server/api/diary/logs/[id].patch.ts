import { updateFoodLog } from '../../../repositories/diary.repo'
import {
  assertJsonObjectBody,
  assertNonEmptyString,
  assertPositiveNumber,
  assertUuid,
  badRequest
} from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const id = assertUuid(getRouterParam(event, 'id'), 'log id')
  const body = assertJsonObjectBody(await readBody(event))

  const mealSlot =
    body.mealSlot !== undefined ? assertNonEmptyString(body.mealSlot, 'mealSlot', 50) : undefined
  const quantityG =
    body.quantityG !== undefined
      ? assertPositiveNumber(body.quantityG, 'quantityG', { min: 0.01, max: 99999.99 })
      : undefined

  if (mealSlot === undefined && quantityG === undefined) {
    throw badRequest('Provide mealSlot and/or quantityG to update')
  }

  const log = await updateFoodLog(id, { mealSlot, quantityG })
  return { log }
})
