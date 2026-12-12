import { describe, expect, it } from 'vitest'
import { mapOpenFoodFactsProduct } from '../open-food-facts.adapter'
import { mapUsdaFood, UsdaFdcAdapter } from '../usda-fdc.adapter'

describe('Open Food Facts adapter normalization', () => {
  it('normalizes an Argentine 779... product with serving size and extra nutrients', () => {
    const mapped = mapOpenFoodFactsProduct({
      code: '7790742351109',
      product_name_es: 'Leche Descremada Larga Vida',
      brands: 'La Serenísima, Mastellone',
      serving_size: '200 ml (1 vaso)',
      serving_quantity: 200,
      serving_quantity_unit: 'ml',
      nutriments: {
        'energy-kcal_100g': 35,
        proteins_100g: 3.1,
        carbohydrates_100g: 4.9,
        fat_100g: 0.3,
        fiber_100g: 0,
        sugars_100g: 4.9,
        sodium_100g: 0.045
      }
    })

    expect(mapped).not.toBeNull()
    expect(mapped).toMatchObject({
      externalId: '7790742351109',
      name: 'Leche Descremada Larga Vida',
      brand: 'La Serenísima',
      barcode: '7790742351109',
      source: 'OFF',
      isVerified: true,
      kcalPer100g: 35,
      proteinPer100g: 3.1,
      carbsPer100g: 4.9,
      fatPer100g: 0.3,
      fiberPer100g: 0,
      servings: [{ label: '200 ml (1 vaso)', grams: 200 }]
    })
    expect(mapped?.extraNutrients.sodium_mg).toBe(45)
  })

  it('converts kJ to kcal when energy-kcal_100g is missing and flags incoherent labels', () => {
    const fromKj = mapOpenFoodFactsProduct({
      code: '7791234567890',
      product_name: 'Galletitas de Agua',
      serving_size: '30 g',
      nutriments: {
        'energy-kj_100g': 1757, // ~419.93 kcal
        proteins_100g: 10,
        carbohydrates_100g: 72,
        fat_100g: 10
      }
    })

    expect(fromKj?.kcalPer100g).toBeCloseTo(419.93, 1)
    expect(fromKj?.isVerified).toBe(true)
    expect(fromKj?.servings).toEqual([{ label: '30 g', grams: 30 }])

    const incoherent = mapOpenFoodFactsProduct({
      code: '7799999999999',
      product_name: 'Producto con etiqueta errónea',
      nutriments: {
        'energy-kcal_100g': 650,
        proteins_100g: 5,
        carbohydrates_100g: 10,
        fat_100g: 2
      }
    })

    expect(incoherent?.isVerified).toBe(false)
  })

  it('rejects incomplete or out-of-bounds OFF records', () => {
    expect(
      mapOpenFoodFactsProduct({
        code: '7790000000001',
        product_name: 'Sin macros',
        nutriments: { 'energy-kcal_100g': 120 }
      })
    ).toBeNull()

    expect(
      mapOpenFoodFactsProduct({
        code: '7790000000002',
        product_name: 'Proteína imposible',
        nutriments: {
          'energy-kcal_100g': 400,
          proteins_100g: 150,
          carbohydrates_100g: 10,
          fat_100g: 5
        }
      })
    ).toBeNull()
  })
})

describe('USDA FoodData Central adapter normalization', () => {
  it('maps USDA nutrient IDs, micronutrients, and serving size to 100g candidate', () => {
    const mapped = mapUsdaFood({
      fdcId: 171077,
      description: 'Chicken, broilers or fryers, breast, meat only, raw',
      servingSize: 150,
      servingSizeUnit: 'g',
      householdServingFullText: '1 medium breast',
      foodNutrients: [
        { nutrientId: 1008, value: 120 },
        { nutrientId: 1003, value: 22.5 },
        { nutrientId: 1005, value: 0 },
        { nutrientId: 1004, value: 2.6 },
        { nutrientId: 1079, value: 0 },
        { nutrientId: 1093, value: 45 },
        { nutrientId: 1092, value: 334 },
        { nutrientId: 1089, value: 0.37 }
      ]
    })

    expect(mapped).toEqual({
      externalId: '171077',
      name: 'Chicken, broilers or fryers, breast, meat only, raw',
      brand: null,
      barcode: null,
      source: 'USDA',
      isVerified: true,
      kcalPer100g: 120,
      proteinPer100g: 22.5,
      carbsPer100g: 0,
      fatPer100g: 2.6,
      fiberPer100g: 0,
      extraNutrients: {
        sodium_mg: 45,
        potassium_mg: 334,
        iron_mg: 0.37
      },
      servings: [{ label: '1 medium breast', grams: 150 }]
    })
  })

  it('gracefully reports unconfigured when USDA_API_KEY is absent', async () => {
    const adapter = new UsdaFdcAdapter('')
    expect(adapter.isConfigured()).toBe(false)
    expect(await adapter.searchByText('oats')).toEqual([])
  })
})
