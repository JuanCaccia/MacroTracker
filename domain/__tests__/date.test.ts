import { describe, expect, it } from 'vitest'
import {
  addDays,
  assertCalendarDate,
  calculateAgeYears,
  compareCalendarDates,
  diffCalendarDays,
  isValidCalendarDate
} from '../date'

describe('domain/date', () => {
  it('validates real Gregorian YYYY-MM-DD dates and rejects invalid ones', () => {
    expect(isValidCalendarDate('2026-12-11')).toBe(true)
    expect(isValidCalendarDate('2024-02-29')).toBe(true) // leap year

    expect(isValidCalendarDate('2025-02-29')).toBe(false) // non-leap year
    expect(isValidCalendarDate('2026-02-30')).toBe(false)
    expect(isValidCalendarDate('2026-13-01')).toBe(false)
    expect(isValidCalendarDate('2026-1-5')).toBe(false)
    expect(isValidCalendarDate('2026-12-11T22:00:00Z')).toBe(false)
    expect(() => assertCalendarDate('invalid')).toThrow(RangeError)
  })

  it('adds and subtracts days across month, leap-year, and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01')
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01')
    expect(addDays('2026-03-15', -13)).toBe('2026-03-02')
  })

  it('computes exact calendar day differences', () => {
    expect(diffCalendarDays('2026-03-01', '2026-03-01')).toBe(0)
    expect(diffCalendarDays('2026-03-01', '2026-03-08')).toBe(7)
    expect(diffCalendarDays('2026-03-08', '2026-03-01')).toBe(-7)
    expect(diffCalendarDays('2024-02-28', '2024-03-01')).toBe(2)
  })

  it('compares calendar dates lexicographically and validates inputs', () => {
    expect(compareCalendarDates('2026-01-01', '2026-01-02')).toBe(-1)
    expect(compareCalendarDates('2026-01-02', '2026-01-02')).toBe(0)
    expect(compareCalendarDates('2026-01-03', '2026-01-02')).toBe(1)
  })

  it('calculates exact completed age in years on pure calendar dates', () => {
    expect(calculateAgeYears('1995-05-15', '2026-05-14')).toBe(30)
    expect(calculateAgeYears('1995-05-15', '2026-05-15')).toBe(31)
    expect(calculateAgeYears('1995-05-15', '2026-12-11')).toBe(31)
    expect(calculateAgeYears('2000-02-29', '2025-02-28')).toBe(24)
    expect(calculateAgeYears('2000-02-29', '2025-03-01')).toBe(25)
    expect(() => calculateAgeYears('2027-01-01', '2026-12-11')).toThrow(RangeError)
  })
})
