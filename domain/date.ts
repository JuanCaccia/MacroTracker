import type { CalendarDate } from './types'

const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000

export interface CalendarDateParts {
  year: number
  month: number
  day: number
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function pad4(value: number): string {
  return String(value).padStart(4, '0')
}

/**
 * Validates that a string is a real Gregorian calendar date in strict YYYY-MM-DD format.
 */
export function isValidCalendarDate(value: string): value is CalendarDate {
  const match = CALENDAR_DATE_REGEX.exec(value)
  if (!match) return false

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  if (month < 1 || month > 12 || day < 1 || day > 31) return false

  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

export function assertCalendarDate(value: string, label = 'date'): CalendarDate {
  if (!isValidCalendarDate(value)) {
    throw new RangeError(`${label} must be a valid calendar date in YYYY-MM-DD format (received "${value}")`)
  }
  return value
}

export function parseCalendarDateParts(date: CalendarDate): CalendarDateParts {
  assertCalendarDate(date)
  const [yearStr, monthStr, dayStr] = date.split('-')
  return {
    year: Number(yearStr),
    month: Number(monthStr),
    day: Number(dayStr)
  }
}

export function formatCalendarDateParts(year: number, month: number, day: number): CalendarDate {
  const formatted = `${pad4(year)}-${pad2(month)}-${pad2(day)}`
  return assertCalendarDate(formatted)
}

function toUtcDayEpochMs(date: CalendarDate): number {
  const { year, month, day } = parseCalendarDateParts(date)
  return Date.UTC(year, month - 1, day)
}

/**
 * Adds (or subtracts) whole calendar days without local timezone or DST drift.
 */
export function addDays(date: CalendarDate, deltaDays: number): CalendarDate {
  if (!Number.isInteger(deltaDays)) {
    throw new RangeError('deltaDays must be an integer')
  }
  const { year, month, day } = parseCalendarDateParts(date)
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return formatCalendarDateParts(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  )
}

/**
 * Exact integer number of calendar days from fromDate to toDate (toDate - fromDate).
 */
export function diffCalendarDays(fromDate: CalendarDate, toDate: CalendarDate): number {
  return Math.round((toUtcDayEpochMs(toDate) - toUtcDayEpochMs(fromDate)) / MS_PER_DAY)
}

export function compareCalendarDates(a: CalendarDate, b: CalendarDate): -1 | 0 | 1 {
  assertCalendarDate(a, 'a')
  assertCalendarDate(b, 'b')
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/**
 * Computes completed age in years on a pure calendar referenceDate.
 */
export function calculateAgeYears(birthDate: CalendarDate, referenceDate: CalendarDate): number {
  const birth = parseCalendarDateParts(birthDate)
  const ref = parseCalendarDateParts(referenceDate)

  if (compareCalendarDates(birthDate, referenceDate) > 0) {
    throw new RangeError('birthDate cannot be after referenceDate')
  }

  let age = ref.year - birth.year
  const hasHadBirthdayThisYear =
    ref.month > birth.month || (ref.month === birth.month && ref.day >= birth.day)

  if (!hasHadBirthdayThisYear) {
    age -= 1
  }

  return age
}
