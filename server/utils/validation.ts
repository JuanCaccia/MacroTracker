import { createError } from 'h3'
import { isValidCalendarDate } from '../../domain/date'
import type { ActivityLevel, CalendarDate, FoodServingInput, GoalType, Sex } from '../../domain/types'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BARCODE_REGEX = /^[0-9]{8,14}$/
const VALID_SEXES: ReadonlySet<string> = new Set(['MALE', 'FEMALE'])
const VALID_ACTIVITY_LEVELS: ReadonlySet<string> = new Set(['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE'])
const VALID_GOAL_TYPES: ReadonlySet<string> = new Set(['CUT', 'BULK', 'MAINTAIN', 'RECOMP'])

export function badRequest(message: string) {
  return createError({ statusCode: 400, statusMessage: message })
}

export function notFound(message: string) {
  return createError({ statusCode: 404, statusMessage: message })
}

export function conflict(message: string) {
  return createError({ statusCode: 409, statusMessage: message })
}

export function assertUuid(value: unknown, label = 'id'): string {
  if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
    throw badRequest(`${label} must be a valid UUID`)
  }
  return value
}

export function assertNonEmptyString(value: unknown, label: string, maxLength = 255): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw badRequest(`${label} is required`)
  }
  const trimmed = value.trim()
  if (trimmed.length > maxLength) {
    throw badRequest(`${label} cannot exceed ${maxLength} characters`)
  }
  return trimmed
}

export function parseOptionalString(
  value: unknown,
  label: string,
  maxLength = 150
): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') {
    throw badRequest(`${label} must be a string`)
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > maxLength) {
    throw badRequest(`${label} cannot exceed ${maxLength} characters`)
  }
  return trimmed
}

export function assertNonNegativeNumber(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw badRequest(`${label} must be a finite non-negative number`)
  }
  return parsed
}

export function assertPositiveNumber(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw badRequest(`${label} must be a finite positive number`)
  }
  return parsed
}

export function parseOptionalNonNegativeNumber(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null
  return assertNonNegativeNumber(value, label)
}

export function parseOptionalPositiveNumber(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null
  return assertPositiveNumber(value, label)
}

export function normalizeBarcode(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw badRequest('barcode must be a string')
  }
  const cleaned = raw.replace(/[\s-]/g, '')
  if (!BARCODE_REGEX.test(cleaned)) {
    throw badRequest('barcode must contain between 8 and 14 digits')
  }
  return cleaned
}

export function parseOptionalBarcode(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null
  return normalizeBarcode(raw)
}

export function parseServingsList(raw: unknown): FoodServingInput[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    throw badRequest('servings must be an array')
  }

  const seen = new Set<string>()
  const result: FoodServingInput[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw badRequest('Each serving must be an object with label and grams')
    }
    const candidate = item as Record<string, unknown>
    const label = assertNonEmptyString(candidate.label, 'serving.label', 100)
    const grams = assertPositiveNumber(candidate.grams, 'serving.grams')
    const key = label.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      result.push({ label, grams })
    }
  }

  return result
}

export function parsePositiveIntQuery(raw: unknown, fallback: number, max: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return fallback
  }
  return Math.min(parsed, max)
}

export function assertCalendarDateParam(raw: unknown, label = 'date'): CalendarDate {
  if (typeof raw !== 'string' || !isValidCalendarDate(raw)) {
    throw badRequest(`${label} must be a valid calendar date in YYYY-MM-DD format`)
  }
  return raw
}

export function parseOptionalCalendarDateQuery(raw: unknown, label: string): CalendarDate | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  return assertCalendarDateParam(raw, label)
}

export function assertSex(raw: unknown): Sex {
  if (typeof raw !== 'string' || !VALID_SEXES.has(raw.toUpperCase())) {
    throw badRequest('sex must be MALE or FEMALE')
  }
  return raw.toUpperCase() as Sex
}

export function assertActivityLevel(raw: unknown): ActivityLevel {
  if (typeof raw !== 'string' || !VALID_ACTIVITY_LEVELS.has(raw.toUpperCase())) {
    throw badRequest('activityLevel must be SEDENTARY, LIGHT, MODERATE, or ACTIVE')
  }
  return raw.toUpperCase() as ActivityLevel
}

export function assertGoalType(raw: unknown): GoalType {
  if (typeof raw !== 'string' || !VALID_GOAL_TYPES.has(raw.toUpperCase())) {
    throw badRequest('goalType must be CUT, BULK, MAINTAIN, or RECOMP')
  }
  return raw.toUpperCase() as GoalType
}

export function assertMealSlots(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw badRequest('mealSlots must be a non-empty array of meal names')
  }
  if (raw.length > 12) {
    throw badRequest('mealSlots cannot have more than 12 slots')
  }

  const seen = new Set<string>()
  const slots: string[] = []
  for (const item of raw) {
    const label = assertNonEmptyString(item, 'mealSlot', 50)
    const key = label.toLowerCase()
    if (seen.has(key)) {
      throw badRequest(`Duplicate mealSlot "${label}" is not allowed`)
    }
    seen.add(key)
    slots.push(label)
  }
  return slots
}

export function assertFiniteNumber(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) {
    throw badRequest(`${label} must be a finite number`)
  }
  return parsed
}

