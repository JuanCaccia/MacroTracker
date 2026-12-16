import { checkCaloricCoherence, roundTo } from '../../../domain/nutrition'
import type { FoodServingInput } from '../../../domain/types'
import { getBarcodeVariants } from '../../utils/barcode'
import type { NormalizedFoodCandidate } from '../../utils/food-types'
import type { FoodSourceAdapter } from './types'

const KJ_PER_KCAL = 4.184
export const USDA_REQUEST_TIMEOUT_MS = 3_500
export const USDA_ALLOWED_DATA_TYPES = ['Foundation', 'SR Legacy'] as const

export interface RawUsdaFoodNutrient {
  nutrientId?: number
  nutrientNumber?: string
  unitName?: string
  value?: number
}

export interface RawUsdaFood {
  fdcId?: number
  dataType?: string
  description?: string
  brandName?: string
  brandOwner?: string
  gtinUpc?: string
  servingSize?: number
  servingSizeUnit?: string
  householdServingFullText?: string
  foodNutrients?: RawUsdaFoodNutrient[]
}

function findNutrientValue(nutrients: RawUsdaFoodNutrient[], ids: number[]): number | null {
  for (const id of ids) {
    const found = nutrients.find(
      (n) => n.nutrientId === id && typeof n.value === 'number' && Number.isFinite(n.value)
    )
    if (found && typeof found.value === 'number') {
      return found.value
    }
  }
  return null
}

function parseServingFromUsda(food: RawUsdaFood): FoodServingInput[] {
  const size = food.servingSize
  const unit = (food.servingSizeUnit ?? '').toLowerCase().trim()
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0 || size > 5000) {
    return []
  }
  if (unit !== 'g' && unit !== 'ml') {
    return []
  }

  const label = food.householdServingFullText?.trim()
    ? food.householdServingFullText.trim().slice(0, 100)
    : `1 porción (${roundTo(size, 2)} ${unit})`

  return [{ label, grams: roundTo(size, 2) }]
}

export function rankUsdaDataType(dataType: string | undefined): number {
  if (dataType === 'Foundation') return 0
  if (dataType === 'SR Legacy') return 1
  return 2
}

/**
 * Pure mapper translating a USDA FoodData Central item into our 100g-normalized candidate.
 * Uses standardized camelCase keys in extraNutrients shared across all sources.
 */
export function mapUsdaFood(food: RawUsdaFood): NormalizedFoodCandidate | null {
  if (!food.fdcId || !food.description?.trim() || !Array.isArray(food.foodNutrients)) {
    return null
  }

  const nutrients = food.foodNutrients

  // 1008 = Energy (kcal), 2047 = Atwater General (kcal), 2048 = Atwater Specific (kcal), 1062 = Energy (kJ)
  let kcal = findNutrientValue(nutrients, [1008, 2047, 2048])
  if (kcal === null) {
    const kj = findNutrientValue(nutrients, [1062])
    if (kj !== null) {
      kcal = roundTo(kj / KJ_PER_KCAL, 2)
    }
  }

  const protein = findNutrientValue(nutrients, [1003])
  const carbs = findNutrientValue(nutrients, [1005])
  const fat = findNutrientValue(nutrients, [1004])

  if (kcal === null || protein === null || carbs === null || fat === null) {
    return null
  }
  if (kcal < 0 || protein < 0 || carbs < 0 || fat < 0) {
    return null
  }
  if (kcal > 1000 || protein > 100 || carbs > 100 || fat > 100) {
    return null
  }

  const fiberRaw = findNutrientValue(nutrients, [1079])
  const fiber = fiberRaw !== null && fiberRaw >= 0 && fiberRaw <= 100 ? roundTo(fiberRaw, 2) : null

  const extraNutrients: Record<string, number | string | null> = {}
  const microMap: Array<[string, number]> = [
    ['sodiumMg', 1093],
    ['calciumMg', 1087],
    ['ironMg', 1089],
    ['potassiumMg', 1092],
    ['vitaminCMg', 1162],
    ['sugarsG', 2000],
    ['saturatedFatG', 1258],
    ['cholesterolMg', 1253],
    ['transFatG', 1257]
  ]

  for (const [key, nutrientId] of microMap) {
    const val = findNutrientValue(nutrients, [nutrientId])
    if (val !== null && val >= 0) {
      extraNutrients[key] = roundTo(val, 2)
    }
  }

  const kcalRounded = roundTo(kcal, 2)
  const proteinRounded = roundTo(protein, 2)
  const carbsRounded = roundTo(carbs, 2)
  const fatRounded = roundTo(fat, 2)

  const coherence = checkCaloricCoherence({
    kcal: kcalRounded,
    proteinG: proteinRounded,
    carbsG: carbsRounded,
    fatG: fatRounded,
    fiberG: fiber
  })

  const brand = (food.brandName || food.brandOwner || '').trim().slice(0, 150) || null
  const rawBarcode = (food.gtinUpc || '').replace(/[\s-]/g, '')
  const barcode = /^[0-9]{8,14}$/.test(rawBarcode) ? rawBarcode : null

  return {
    externalId: String(food.fdcId),
    name: food.description.trim().slice(0, 255),
    brand,
    barcode,
    source: 'USDA',
    isVerified: coherence.isCoherent,
    kcalPer100g: kcalRounded,
    proteinPer100g: proteinRounded,
    carbsPer100g: carbsRounded,
    fatPer100g: fatRounded,
    fiberPer100g: fiber,
    extraNutrients,
    servings: parseServingFromUsda(food)
  }
}

export class UsdaFdcAdapter implements FoodSourceAdapter {
  readonly source = 'USDA' as const

  constructor(private readonly apiKey = process.env.USDA_API_KEY || '') {}

  isConfigured(): boolean {
    return this.apiKey.trim().length > 0
  }

  async searchByText(query: string, limit = 10): Promise<NormalizedFoodCandidate[]> {
    if (!this.isConfigured()) {
      return []
    }

    const trimmed = query.trim()
    if (!trimmed) return []

    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(this.apiKey)}`
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        query: trimmed,
        pageSize: Math.min(Math.max(limit * 2, 10), 25),
        dataType: [...USDA_ALLOWED_DATA_TYPES]
      }),
      signal: AbortSignal.timeout(USDA_REQUEST_TIMEOUT_MS)
    })

    if (!response.ok) {
      throw new Error(`USDA FoodData Central search failed with status ${response.status}`)
    }

    const data = (await response.json()) as { foods?: RawUsdaFood[] }
    const sortedRaw = [...(data.foods ?? [])].sort(
      (a, b) => rankUsdaDataType(a.dataType) - rankUsdaDataType(b.dataType)
    )

    const candidates: NormalizedFoodCandidate[] = []
    for (const food of sortedRaw) {
      const mapped = mapUsdaFood(food)
      if (mapped) {
        candidates.push(mapped)
      }
      if (candidates.length >= limit) break
    }

    return candidates
  }

  async lookupByBarcode(barcode: string): Promise<NormalizedFoodCandidate | null> {
    if (!this.isConfigured()) {
      return null
    }

    const variants = getBarcodeVariants(barcode)
    if (variants.length === 0) return null
    const variantSet = new Set(variants)

    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(this.apiKey)}`

    for (const candidateCode of variants) {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          query: candidateCode,
          pageSize: 5,
          dataType: ['Branded']
        }),
        signal: AbortSignal.timeout(USDA_REQUEST_TIMEOUT_MS)
      })

      if (!response.ok) {
        throw new Error(`USDA FoodData Central barcode lookup failed with status ${response.status}`)
      }

      const data = (await response.json()) as { foods?: RawUsdaFood[] }
      const foods = data.foods ?? []

      const matched = foods.find((food) => {
        const cleanUpc = (food.gtinUpc ?? '').replace(/[\s-]/g, '')
        if (!cleanUpc) return false
        return getBarcodeVariants(cleanUpc).some((v) => variantSet.has(v))
      })

      if (matched) {
        const mapped = mapUsdaFood(matched)
        if (mapped) {
          return {
            ...mapped,
            barcode: mapped.barcode ?? barcode
          }
        }
      }
    }

    return null
  }
}
