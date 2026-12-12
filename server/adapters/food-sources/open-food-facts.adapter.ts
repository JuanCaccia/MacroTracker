import { checkCaloricCoherence, roundTo } from '../../../domain/nutrition'
import type { FoodServingInput } from '../../../domain/types'
import type { NormalizedFoodCandidate } from '../../utils/food-types'
import type { FoodSourceAdapter } from './types'

const KJ_PER_KCAL = 4.184
const REQUEST_TIMEOUT_MS = 6_000

export interface RawOffNutriments {
  'energy-kcal_100g'?: number | string
  'energy-kj_100g'?: number | string
  energy_100g?: number | string
  proteins_100g?: number | string
  carbohydrates_100g?: number | string
  fat_100g?: number | string
  fiber_100g?: number | string
  sugars_100g?: number | string
  'saturated-fat_100g'?: number | string
  sodium_100g?: number | string
  salt_100g?: number | string
}

export interface RawOffProduct {
  code?: string
  _id?: string
  product_name?: string
  product_name_es?: string
  generic_name?: string
  generic_name_es?: string
  brands?: string
  serving_size?: string
  serving_quantity?: number | string
  serving_quantity_unit?: string
  nutriments?: RawOffNutriments
}

function toFiniteNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'))
  return Number.isFinite(num) ? num : null
}

function parseServingFromOff(product: RawOffProduct): FoodServingInput[] {
  const unit = (product.serving_quantity_unit ?? '').toLowerCase().trim()
  const quantityNum = toFiniteNumber(product.serving_quantity)
  const rawServingSize = product.serving_size?.trim() ?? ''

  let grams: number | null = null
  if (quantityNum !== null && quantityNum > 0 && (unit === '' || unit === 'g' || unit === 'ml')) {
    grams = roundTo(quantityNum, 2)
  } else if (rawServingSize) {
    const match = /(\d+(?:[.,]\d+)?)\s*(?:g|gr|ml)\b/i.exec(rawServingSize)
    if (match?.[1]) {
      const parsed = toFiniteNumber(match[1])
      if (parsed !== null && parsed > 0) {
        grams = roundTo(parsed, 2)
      }
    }
  }

  if (grams === null || grams <= 0 || grams > 5000) {
    return []
  }

  const label = rawServingSize ? rawServingSize.slice(0, 100) : `1 porción (${grams} g)`
  return [{ label, grams }]
}

/**
 * Pure mapper translating an Open Food Facts raw product into our 100g-normalized candidate.
 * Exported for unit testing.
 */
export function mapOpenFoodFactsProduct(product: RawOffProduct): NormalizedFoodCandidate | null {
  const name = (
    product.product_name_es ||
    product.product_name ||
    product.generic_name_es ||
    product.generic_name ||
    ''
  ).trim()

  const code = (product.code || product._id || '').trim()
  if (!name || !code) return null

  const nutriments = product.nutriments
  if (!nutriments) return null

  let kcal = toFiniteNumber(nutriments['energy-kcal_100g'])
  if (kcal === null) {
    const kj = toFiniteNumber(nutriments['energy-kj_100g']) ?? toFiniteNumber(nutriments.energy_100g)
    if (kj !== null) {
      kcal = roundTo(kj / KJ_PER_KCAL, 2)
    }
  }

  const protein = toFiniteNumber(nutriments.proteins_100g)
  const carbs = toFiniteNumber(nutriments.carbohydrates_100g)
  const fat = toFiniteNumber(nutriments.fat_100g)

  if (kcal === null || protein === null || carbs === null || fat === null) {
    return null
  }
  if (kcal < 0 || protein < 0 || carbs < 0 || fat < 0) {
    return null
  }
  // Sanity bounds for per-100g macronutrients
  if (kcal > 1000 || protein > 100 || carbs > 100 || fat > 100) {
    return null
  }

  const fiberRaw = toFiniteNumber(nutriments.fiber_100g)
  const fiber = fiberRaw !== null && fiberRaw >= 0 && fiberRaw <= 100 ? roundTo(fiberRaw, 2) : null

  const extraNutrients: Record<string, number | string | null> = {}
  const sugars = toFiniteNumber(nutriments.sugars_100g)
  const saturatedFat = toFiniteNumber(nutriments['saturated-fat_100g'])
  const sodium = toFiniteNumber(nutriments.sodium_100g)
  if (sugars !== null && sugars >= 0) extraNutrients.sugars_g = roundTo(sugars, 2)
  if (saturatedFat !== null && saturatedFat >= 0) extraNutrients.saturated_fat_g = roundTo(saturatedFat, 2)
  if (sodium !== null && sodium >= 0) extraNutrients.sodium_mg = roundTo(sodium * 1000, 1)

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

  const brand = product.brands
    ? product.brands.split(',')[0]?.trim().slice(0, 150) || null
    : null

  const cleanBarcode = /^[0-9]{8,14}$/.test(code) ? code : null

  return {
    externalId: code.slice(0, 100),
    name: name.slice(0, 255),
    brand,
    barcode: cleanBarcode,
    source: 'OFF',
    isVerified: coherence.isCoherent,
    kcalPer100g: kcalRounded,
    proteinPer100g: proteinRounded,
    carbsPer100g: carbsRounded,
    fatPer100g: fatRounded,
    fiberPer100g: fiber,
    extraNutrients,
    servings: parseServingFromOff(product)
  }
}

export class OpenFoodFactsAdapter implements FoodSourceAdapter {
  readonly source = 'OFF' as const

  constructor(private readonly userAgent = process.env.OFF_USER_AGENT || 'MacroTracker/0.1 (personal-app)') {}

  isConfigured(): boolean {
    return true
  }

  async searchByText(query: string, limit = 10): Promise<NormalizedFoodCandidate[]> {
    const trimmed = query.trim()
    if (!trimmed) return []

    const params = new URLSearchParams({
      search_terms: trimmed,
      search_simple: '1',
      action: 'process',
      json: '1',
      page_size: String(Math.min(Math.max(limit * 2, 10), 40)),
      cc: 'ar',
      lc: 'es',
      fields:
        'code,product_name,product_name_es,generic_name,generic_name_es,brands,serving_size,serving_quantity,serving_quantity_unit,nutriments'
    })

    const url = `https://world.openfoodfacts.org/cgi/search.pl?${params.toString()}`
    const response = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })

    if (!response.ok) {
      throw new Error(`Open Food Facts search failed with status ${response.status}`)
    }

    const data = (await response.json()) as { products?: RawOffProduct[] }
    const candidates: NormalizedFoodCandidate[] = []

    for (const product of data.products ?? []) {
      const mapped = mapOpenFoodFactsProduct(product)
      if (mapped) {
        candidates.push(mapped)
      }
      if (candidates.length >= limit) break
    }

    return candidates
  }

  async lookupByBarcode(barcode: string): Promise<NormalizedFoodCandidate | null> {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code,product_name,product_name_es,generic_name,generic_name_es,brands,serving_size,serving_quantity,serving_quantity_unit,nutriments`
    const response = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })

    if (response.status === 404) {
      return null
    }
    if (!response.ok) {
      throw new Error(`Open Food Facts barcode lookup failed with status ${response.status}`)
    }

    const data = (await response.json()) as { status?: number; product?: RawOffProduct }
    if (data.status !== 1 || !data.product) {
      return null
    }

    return mapOpenFoodFactsProduct({ ...data.product, code: data.product.code || barcode })
  }
}
