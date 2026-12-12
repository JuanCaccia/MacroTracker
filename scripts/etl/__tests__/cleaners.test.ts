import { describe, expect, it } from 'vitest'
import {
  buildDeterministicExternalId,
  cleanFoodDisplayName,
  normalizeEnergyKcal,
  parseArgentineNumber,
  transformRawFoodRecord
} from '../lib/cleaners'

describe('scripts/etl/lib/cleaners', () => {
  it('parses Argentine comma decimals, thousand separators, traces, and missing tokens', () => {
    expect(parseArgentineNumber('12,5')).toBe(12.5)
    expect(parseArgentineNumber('1.900,9')).toBe(1900.9)
    expect(parseArgentineNumber('tr')).toBe(0)
    expect(parseArgentineNumber('trazas')).toBe(0)
    expect(parseArgentineNumber('...')).toBe(0)
    expect(parseArgentineNumber('<0,1')).toBe(0)
    expect(parseArgentineNumber('nd')).toBeNull()
    expect(parseArgentineNumber('n/d')).toBeNull()
    expect(parseArgentineNumber('-')).toBeNull()
    expect(parseArgentineNumber('')).toBeNull()
  })

  it('normalizes energy from kcal or falls back to kJ / 4.184', () => {
    expect(normalizeEnergyKcal('339', '1419')).toBe(339)
    expect(normalizeEnergyKcal('', '1419')).toBeCloseTo(339.15, 2)
    expect(normalizeEnergyKcal('nd', 'nd')).toBeNull()
  })

  it('cleans ALL CAPS names, stray spaces, and common Argentine abbreviations', () => {
    expect(cleanFoodDisplayName('CARNE VACUNA, NALGA, S/SAL, CRUD.')).toBe(
      'Carne vacuna, nalga, sin sal, crudo'
    )
    expect(cleanFoodDisplayName('LECHE UHT DESCREM. S/AZUCAR')).toBe(
      'Leche UHT descremada sin azúcar'
    )
    expect(cleanFoodDisplayName('Avena , grano,  arrollada, s/p')).toBe(
      'Avena, grano, arrollada, sin piel'
    )
  })

  it('generates stable deterministic external IDs with or without official codes', () => {
    expect(buildDeterministicExternalId('ARGENFOODS', '218', 'Cerdo, chorizo')).toBe('AF-218')
    const h1 = buildDeterministicExternalId('ENNYS2', null, 'Empanada de carne al horno')
    const h2 = buildDeterministicExternalId('ENNYS2', null, 'empanada de carne al horno')
    expect(h1).toBe(h2)
    expect(h1.startsWith('EN2-H')).toBe(true)
  })

  it('estimates missing kcal using 4P+4C+9G when core macros exist and maps camelCase extras', () => {
    const res = transformRawFoodRecord(
      {
        officialCode: '42',
        rawName: 'POLLO, PECHUGA S/P',
        kcal: '',
        proteinG: '23,1',
        carbsG: '...',
        fatG: '2,1',
        fiberG: 'tr',
        extra: {
          sodiumMg: '65',
          ironMg: '0,9',
          calciumMg: 'nd'
        }
      },
      'ARGENFOODS'
    )

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.kcalEstimated).toBe(true)
    expect(res.isVerified).toBe(true)
    expect(res.item).toMatchObject({
      externalId: 'AF-42',
      name: 'Pollo, pechuga sin piel',
      kcalPer100g: 111.3,
      proteinPer100g: 23.1,
      carbsPer100g: 0,
      fatPer100g: 2.1,
      fiberPer100g: 0,
      extraNutrients: {
        sodiumMg: 65,
        ironMg: 0.9
      }
    })
  })

  it('discards rows missing core macros when kcal are unexplained, but recovers zero-carb meats proven by kcal', () => {
    const missingMacro = transformRawFoodRecord(
      { rawName: 'Alimento incompleto', kcal: 250, proteinG: 'nd', carbsG: 10, fatG: 2 },
      'ARGENFOODS'
    )
    expect(missingMacro).toEqual({
      ok: false,
      reason: 'MISSING_CORE_MACROS',
      rawName: 'Alimento incompleto'
    })

    const meatWithBlankCarbs = transformRawFoodRecord(
      { rawName: 'Carne vacuna asada', kcal: 150, proteinG: 22, carbsG: '', fatG: 6.9 },
      'ARGENFOODS'
    )
    expect(meatWithBlankCarbs.ok).toBe(true)
    if (meatWithBlankCarbs.ok) {
      expect(meatWithBlankCarbs.item.carbsPer100g).toBe(0)
      expect(meatWithBlankCarbs.isVerified).toBe(true)
    }

    const outOfBounds = transformRawFoodRecord(
      { rawName: 'Valor roto', kcal: 1400, proteinG: 10, carbsG: 10, fatG: 10 },
      'ENNYS2'
    )
    expect(outOfBounds).toEqual({
      ok: false,
      reason: 'OUT_OF_BOUNDS',
      rawName: 'Valor roto'
    })
  })
})
