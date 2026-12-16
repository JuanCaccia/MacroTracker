import { describe, expect, it, vi } from 'vitest'

vi.mock('h3', () => ({
  createError: (input: { statusCode: number; statusMessage?: string; message?: string }) => {
    const err = new Error(input.statusMessage || input.message || 'Error') as Error & {
      statusCode: number
      statusMessage?: string
    }
    err.statusCode = input.statusCode
    err.statusMessage = input.statusMessage
    return err
  }
}))

import {
  assertCalendarDateParam,
  assertFiniteNumber,
  assertJsonObjectBody,
  assertNonEmptyString,
  assertNonNegativeNumber,
  assertPositiveNumber,
  parseExtraNutrients,
  parseRecipeIngredients,
  parseServingsList
} from '../validation'

describe('server/utils/validation hardening', () => {
  it('rejects non-object JSON bodies', () => {
    expect(assertJsonObjectBody(undefined)).toEqual({})
    expect(assertJsonObjectBody(null)).toEqual({})
    expect(assertJsonObjectBody({ ok: true })).toEqual({ ok: true })
    expect(() => assertJsonObjectBody([])).toThrow()
    expect(() => assertJsonObjectBody('text')).toThrow()
    expect(() => assertJsonObjectBody(42)).toThrow()
  })

  it('rejects booleans, null, arrays, and blank strings as numbers', () => {
    for (const invalid of [true, false, null, undefined, '', '   ', [], {}]) {
      expect(() => assertNonNegativeNumber(invalid, 'value')).toThrow()
      expect(() => assertPositiveNumber(invalid, 'value')).toThrow()
      expect(() => assertFiniteNumber(invalid, 'value')).toThrow()
    }
    expect(assertNonNegativeNumber(0, 'kcal', 9999)).toBe(0)
    expect(assertNonNegativeNumber('42.5', 'kcal', 9999)).toBe(42.5)
    expect(assertPositiveNumber('10', 'qty', { min: 1, max: 100 })).toBe(10)
  })

  it('enforces numeric range bounds to prevent PostgreSQL overflow', () => {
    expect(() => assertNonNegativeNumber(10000, 'kcal', 9999.99)).toThrow()
    expect(() => assertPositiveNumber(0.001, 'weightKg', { min: 0.01, max: 499.99 })).toThrow()
    expect(() => assertPositiveNumber(500, 'weightKg', { min: 0.01, max: 499.99 })).toThrow()
    expect(() => assertFiniteNumber(2.5, 'weeklyRateKg', { min: -2, max: 2 })).toThrow()
  })

  it('validates YYYY-MM-DD calendar dates strictly', () => {
    expect(assertCalendarDateParam('2026-02-28')).toBe('2026-02-28')
    expect(() => assertCalendarDateParam('2026-02-29')).toThrow()
    expect(() => assertCalendarDateParam('2026-13-01')).toThrow()
    expect(() => assertCalendarDateParam('2026/01/01')).toThrow()
    expect(() => assertCalendarDateParam(20260101)).toThrow()
  })

  it('enforces string max length limits', () => {
    expect(assertNonEmptyString('Arroz', 'name', 10)).toBe('Arroz')
    expect(() => assertNonEmptyString('a'.repeat(11), 'name', 10)).toThrow()
    expect(() => assertNonEmptyString('   ', 'name', 10)).toThrow()
  })

  it('sanitizes extraNutrients and blocks prototype pollution keys', () => {
    expect(parseExtraNutrients({ sodiumMg: 120, note: 'ok', missing: null })).toEqual({
      sodiumMg: 120,
      note: 'ok',
      missing: null
    })
    expect(() => parseExtraNutrients({ constructor: 'bad' })).toThrow()
    expect(() => parseExtraNutrients({ prototype: 'bad' })).toThrow()
    expect(() => parseExtraNutrients({ nested: { a: 1 } })).toThrow()
    expect(() => parseExtraNutrients(['not-an-object'])).toThrow()
  })

  it('caps servings and recipe ingredients arrays and validates ranges', () => {
    const tooManyServings = Array.from({ length: 51 }, (_, i) => ({
      label: `Porción ${i}`,
      grams: 10
    }))
    expect(() => parseServingsList(tooManyServings)).toThrow()
    expect(() => parseServingsList([{ label: 'Huge', grams: 10000 }])).toThrow()

    const validUuid = '11111111-1111-4111-8111-111111111111'
    const tooManyIngredients = Array.from({ length: 101 }, () => ({
      ingredientFoodId: validUuid,
      grams: 10
    }))
    expect(() => parseRecipeIngredients(tooManyIngredients)).toThrow()
    expect(() => parseRecipeIngredients([{ ingredientFoodId: validUuid, grams: 100000 }])).toThrow()
  })
})
