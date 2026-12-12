import { describe, expect, it, vi } from 'vitest'
import {
  isArgentineOffProduct,
  mapOpenFoodFactsProduct,
  OpenFoodFactsAdapter
} from '../open-food-facts.adapter'
import {
  mapUsdaFood,
  rankUsdaDataType,
  USDA_ALLOWED_DATA_TYPES,
  UsdaFdcAdapter
} from '../usda-fdc.adapter'

describe('Open Food Facts adapter normalization', () => {
  it('normalizes an Argentine 779... product with camelCase extraNutrients and serving size', () => {
    const product = {
      code: '7790742351109',
      product_name_es: 'Leche Descremada Larga Vida',
      brands: 'La Serenísima, Mastellone',
      countries_tags: ['en:argentina'],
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
    }

    expect(isArgentineOffProduct(product)).toBe(true)

    const mapped = mapOpenFoodFactsProduct(product)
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
    expect(mapped?.extraNutrients).toEqual({
      sugarsG: 4.9,
      sodiumMg: 45
    })
  })

  it('normalizes from *_serving fallback when *_100g nutriments are empty', () => {
    const mapped = mapOpenFoodFactsProduct({
      code: '7791122334455',
      product_name_es: 'Galletitas de Avena',
      serving_size: '30 g (3 unidades)',
      serving_quantity: 30,
      serving_quantity_unit: 'g',
      nutriments: {
        'energy-kcal_serving': 135,
        proteins_serving: 3,
        carbohydrates_serving: 19.5,
        fat_serving: 4.8,
        fiber_serving: 1.5,
        sugars_serving: 4.5,
        sodium_serving: 0.09
      }
    })

    expect(mapped).not.toBeNull()
    expect(mapped).toMatchObject({
      kcalPer100g: 450,
      proteinPer100g: 10,
      carbsPer100g: 65,
      fatPer100g: 16,
      fiberPer100g: 5,
      isVerified: true
    })
    expect(mapped?.extraNutrients).toEqual({
      sugarsG: 15,
      sodiumMg: 300
    })
  })

  it('converts kJ to kcal when energy-kcal_100g is missing and flags incoherent labels', () => {
    const fromKj = mapOpenFoodFactsProduct({
      code: '7791234567890',
      product_name: 'Galletitas de Agua',
      serving_size: '30 g',
      nutriments: {
        'energy-kj_100g': 1757,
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

  it('sends identifying User-Agent and prioritizes Argentine products in text search', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          products: [
            {
              code: '3017620422003',
              product_name: 'Crema europea',
              countries_tags: ['en:france'],
              nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 }
            },
            {
              code: '7790742351109',
              product_name_es: 'Dulce de Leche Clásico',
              countries_tags: ['en:argentina'],
              nutriments: { 'energy-kcal_100g': 315, proteins_100g: 6.5, carbohydrates_100g: 56, fat_100g: 7.2 }
            }
          ]
        }),
        { status: 200 }
      )
    )

    const adapter = new OpenFoodFactsAdapter('MacroTrackerTest/1.0')
    const results = await adapter.searchByText('dulce de leche', 5)

    expect(fetchSpy).toHaveBeenCalledOnce()
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!
    expect(String(calledUrl)).toContain('countries_tags_en=argentina')
    expect((calledInit?.headers as Record<string, string>)['User-Agent']).toBe('MacroTrackerTest/1.0')
    expect(results[0]?.barcode).toBe('7790742351109')

    fetchSpy.mockRestore()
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
  it('maps USDA nutrient IDs, camelCase micronutrients, and serving size to 100g candidate', () => {
    const mapped = mapUsdaFood({
      fdcId: 171077,
      dataType: 'Foundation',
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
        sodiumMg: 45,
        potassiumMg: 334,
        ironMg: 0.37
      },
      servings: [{ label: '1 medium breast', grams: 150 }]
    })
  })

  it('restricts searches to Foundation and SR Legacy and prioritizes Foundation first', async () => {
    expect(USDA_ALLOWED_DATA_TYPES).toEqual(['Foundation', 'SR Legacy'])
    expect(rankUsdaDataType('Foundation')).toBeLessThan(rankUsdaDataType('SR Legacy'))

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 2,
              dataType: 'SR Legacy',
              description: 'Oats, SR Legacy',
              foodNutrients: [
                { nutrientId: 1008, value: 389 },
                { nutrientId: 1003, value: 16.9 },
                { nutrientId: 1005, value: 66.3 },
                { nutrientId: 1004, value: 6.9 }
              ]
            },
            {
              fdcId: 1,
              dataType: 'Foundation',
              description: 'Oats, Foundation',
              foodNutrients: [
                { nutrientId: 1008, value: 379 },
                { nutrientId: 1003, value: 13.2 },
                { nutrientId: 1005, value: 67.7 },
                { nutrientId: 1004, value: 6.5 }
              ]
            }
          ]
        }),
        { status: 200 }
      )
    )

    const adapter = new UsdaFdcAdapter('test-key')
    const results = await adapter.searchByText('oats', 5)
    expect(results[0]?.externalId).toBe('1')
    expect(results[1]?.externalId).toBe('2')

    const [, init] = fetchSpy.mock.calls[0]!
    expect(JSON.parse(String(init?.body)).dataType).toEqual(['Foundation', 'SR Legacy'])

    fetchSpy.mockRestore()
  })

  it('gracefully reports unconfigured when USDA_API_KEY is absent', async () => {
    const adapter = new UsdaFdcAdapter('')
    expect(adapter.isConfigured()).toBe(false)
    expect(await adapter.searchByText('oats')).toEqual([])
  })
})
