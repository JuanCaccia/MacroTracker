import { createFoodLog, createQuickFoodLog } from '../../../repositories/diary.repo'
import {
  assertCalendarDateParam,
  assertJsonObjectBody,
  assertNonEmptyString,
  assertNonNegativeNumber,
  assertPositiveNumber,
  assertUuid,
  badRequest,
  parseOptionalNonNegativeNumber,
  parseOptionalPositiveNumber,
  parseOptionalString
} from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const body = assertJsonObjectBody(await readBody(event))

  const loggedDate = assertCalendarDateParam(body.loggedDate, 'loggedDate')
  const mealSlot = assertNonEmptyString(body.mealSlot, 'mealSlot', 50)

  const isQuickAdd =
    body.quickAdd === true || body.foodId === null || body.foodId === undefined || body.foodId === ''

  if (isQuickAdd) {
    const name = parseOptionalString(body.name ?? body.foodNameSnapshot, 'name', 255) ?? 'Carga rápida'
    const kcal = assertNonNegativeNumber(body.kcal, 'kcal', 99999.99)
    const proteinG = parseOptionalNonNegativeNumber(body.proteinG, 'proteinG', 9999.99) ?? 0
    const carbsG = parseOptionalNonNegativeNumber(body.carbsG, 'carbsG', 9999.99) ?? 0
    const fatG = parseOptionalNonNegativeNumber(body.fatG, 'fatG', 9999.99) ?? 0
    const quantityG =
      parseOptionalPositiveNumber(body.quantityG, 'quantityG', { min: 0.01, max: 99999.99 }) ?? 100

    const log = await createQuickFoodLog({
      loggedDate,
      mealSlot,
      name,
      kcal,
      proteinG,
      carbsG,
      fatG,
      quantityG
    })

    setResponseStatus(event, 201)
    return { log }
  }

  const foodId = assertUuid(body.foodId, 'foodId')

  const servingId =
    body.servingId !== undefined && body.servingId !== null && body.servingId !== ''
      ? assertUuid(body.servingId, 'servingId')
      : undefined
  const servingsCount =
    parseOptionalPositiveNumber(body.servingsCount, 'servingsCount', { min: 0.01, max: 1000 }) ??
    undefined
  const quantityG =
    parseOptionalPositiveNumber(body.quantityG, 'quantityG', { min: 0.01, max: 99999.99 }) ??
    undefined

  if (!servingId && quantityG === undefined) {
    throw badRequest('Either quantityG or servingId is required')
  }
  if (servingId && servingsCount !== undefined) {
    assertPositiveNumber(servingsCount, 'servingsCount', { min: 0.01, max: 1000 })
  }

  const log = await createFoodLog({
    loggedDate,
    mealSlot,
    foodId,
    quantityG,
    servingId,
    servingsCount
  })

  setResponseStatus(event, 201)
  return { log }
})
