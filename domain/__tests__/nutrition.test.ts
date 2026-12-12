import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  calculateDailyNutritionSummary,
  calculateMacroProgress,
  calculateMacrosForGrams,
  calculateMacrosForServing,
  calculateRecipeMacros,
  checkCaloricCoherence,
  estimateKcalFromMacros,
  normalizeToPer100g,
  sumMacros
} from '../nutrition'
import type { NormalizedFoodSeedItem } from '../types'

describe('domain/nutrition', () => {
  it('estimates kcal from macros using 4/4/9 Atwater factors', () => {
    expect(estimateKcalFromMacros(20, 30, 10)).toBe(290)
    expect(estimateKcalFromMacros(23.1, 0, 2.1)).toBe(111.3)
  })

  it('validates caloric coherence and flags significant discrepancies', () => {
    const coherent = checkCaloricCoherence({
      kcal: 114,
      proteinG: 23.1,
      carbsG: 0,
      fatG: 2.1
    })
    expect(coherent.isCoherent).toBe(true)

    const incoherent = checkCaloricCoherence({
      kcal: 500,
      proteinG: 10,
      carbsG: 20,
      fatG: 5
    })
    expect(incoherent.expectedKcal).toBe(165)
    expect(incoherent.isCoherent).toBe(false)
  })

  it('calculates macros for arbitrary gram quantities and household servings', () => {
    const eggPer100g = {
      kcal: 143,
      proteinG: 12.6,
      carbsG: 0.7,
      fatG: 9.5,
      fiberG: 0
    }

    expect(calculateMacrosForGrams(eggPer100g, 63)).toEqual({
      kcal: 90.09,
      proteinG: 7.94,
      carbsG: 0.44,
      fatG: 5.99,
      fiberG: 0
    })

    expect(calculateMacrosForServing(eggPer100g, 63, 2)).toEqual({
      kcal: 180.18,
      proteinG: 15.88,
      carbsG: 0.88,
      fatG: 11.97,
      fiberG: 0
    })
  })

  it('normalizes nutrition facts from a serving size to per-100g', () => {
    const per100g = normalizeToPer100g(
      {
        kcal: 120,
        proteinG: 6,
        carbsG: 18,
        fatG: 2.4,
        fiberG: 3
      },
      40
    )

    expect(per100g).toEqual({
      kcal: 300,
      proteinG: 15,
      carbsG: 45,
      fatG: 6,
      fiberG: 7.5
    })
  })

  it('calculates recipe macros using raw weight when yieldWeightG is omitted', () => {
    const result = calculateRecipeMacros(
      [
        {
          name: 'Pechuga de pollo',
          grams: 300,
          macrosPer100g: { kcal: 114, proteinG: 23.1, carbsG: 0, fatG: 2.1, fiberG: 0 }
        },
        {
          name: 'Aceite de oliva',
          grams: 20,
          macrosPer100g: { kcal: 884, proteinG: 0, carbsG: 0, fatG: 100, fiberG: 0 }
        }
      ],
      { servingsCount: 2 }
    )

    expect(result.totalRawWeightG).toBe(320)
    expect(result.effectiveWeightG).toBe(320)
    expect(result.servingGrams).toBe(160)
    expect(result.totals.kcal).toBe(518.8)
    expect(result.totals.proteinG).toBe(69.3)
    expect(result.totals.fatG).toBe(26.3)
    expect(result.per100g.kcal).toBe(162.13)
    expect(result.perServing.kcal).toBe(259.41)
  })

  it('calculates recipe macros using optional cooked yieldWeightG (water absorption / evaporation)', () => {
    // 100g dry rice absorbs water -> 280g cooked
    const result = calculateRecipeMacros(
      [
        {
          name: 'Arroz blanco crudo',
          grams: 100,
          macrosPer100g: { kcal: 360, proteinG: 7, carbsG: 79.5, fatG: 0.6, fiberG: 1.3 }
        }
      ],
      { servingsCount: 2, yieldWeightG: 280 }
    )

    expect(result.totalRawWeightG).toBe(100)
    expect(result.effectiveWeightG).toBe(280)
    expect(result.servingGrams).toBe(140)
    expect(result.totals.kcal).toBe(360)
    expect(result.per100g.kcal).toBe(128.57)
    expect(result.per100g.carbsG).toBe(28.39)
    expect(result.perServing.kcal).toBe(180)
  })

  it('rejects nested recipes, empty recipes, and invalid weights', () => {
    expect(() => calculateRecipeMacros([], { servingsCount: 1 })).toThrow(RangeError)
    expect(() =>
      calculateRecipeMacros(
        [
          {
            name: 'Salsa casera',
            grams: 100,
            isRecipe: true,
            macrosPer100g: { kcal: 80, proteinG: 2, carbsG: 10, fatG: 3 }
          }
        ],
        { servingsCount: 1 }
      )
    ).toThrow(/Nested recipes are not allowed/)

    expect(() =>
      calculateRecipeMacros(
        [{ grams: 100, macrosPer100g: { kcal: 100, proteinG: 10, carbsG: 10, fatG: 2 } }],
        { servingsCount: 2, yieldWeightG: 0 }
      )
    ).toThrow(RangeError)

    expect(() => calculateMacrosForGrams({ kcal: 100, proteinG: 10, carbsG: 10, fatG: 2 }, -5)).toThrow(
      RangeError
    )
    expect(() => normalizeToPer100g({ kcal: 100, proteinG: 10, carbsG: 10, fatG: 2 }, 0)).toThrow(
      RangeError
    )
  })

  it('sums macros and calculates safe progress without division by zero when goal is missing or zero', () => {
    const entries = [
      { kcal: 400, proteinG: 35, carbsG: 40, fatG: 10, fiberG: 5 },
      { kcal: 600, proteinG: 45, carbsG: 60, fatG: 20, fiberG: null }
    ]

    expect(sumMacros(entries)).toEqual({
      kcal: 1000,
      proteinG: 80,
      carbsG: 100,
      fatG: 30,
      fiberG: 5
    })

    // Zero or missing target must never produce NaN or Infinity
    expect(calculateMacroProgress(500, 0)).toEqual({
      consumed: 500,
      target: 0,
      remaining: 0,
      percentage: 0
    })
    expect(calculateMacroProgress(500, null)).toEqual({
      consumed: 500,
      target: 0,
      remaining: 0,
      percentage: 0
    })

    const summaryWithoutGoal = calculateDailyNutritionSummary(entries, null)
    expect(summaryWithoutGoal.totals.kcal).toBe(1000)
    expect(summaryWithoutGoal.progress).toBeNull()

    const summaryWithGoal = calculateDailyNutritionSummary(entries, {
      targetKcal: 2000,
      targetProteinG: 160,
      targetCarbsG: 200,
      targetFatG: 60
    })
    expect(summaryWithGoal.progress?.kcal).toEqual({
      consumed: 1000,
      target: 2000,
      remaining: 1000,
      percentage: 50
    })
  })

  it('ensures all seeded common foods are normalized and calorically coherent', () => {
    const seedPath = resolve(process.cwd(), 'scripts/seed/data/common-foods.json')
    const items = JSON.parse(readFileSync(seedPath, 'utf8')) as NormalizedFoodSeedItem[]

    expect(items.length).toBeGreaterThanOrEqual(20)

    const seenExternalIds = new Set<string>()
    for (const item of items) {
      expect(seenExternalIds.has(item.externalId)).toBe(false)
      seenExternalIds.add(item.externalId)

      const coherence = checkCaloricCoherence({
        kcal: item.kcalPer100g,
        proteinG: item.proteinPer100g,
        carbsG: item.carbsPer100g,
        fatG: item.fatPer100g,
        fiberG: item.fiberPer100g
      })

      expect(coherence.isCoherent, `Food "${item.name}" failed caloric coherence`).toBe(true)

      for (const serving of item.servings ?? []) {
        expect(serving.label.trim().length).toBeGreaterThan(0)
        expect(serving.grams).toBeGreaterThan(0)
      }
    }
  })
})
