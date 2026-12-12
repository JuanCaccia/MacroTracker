import { checkCaloricCoherence, normalizeToPer100g, roundTo } from '../../../domain/nutrition'
import type { FoodServingInput } from '../../../domain/types'
import type { NormalizedFoodCandidate } from '../../utils/food-types'
import type { FoodSourceAdapter } from './types'

const KJ_PER_KCAL = 4.184
export const OFF_REQUEST_TIMEOUT_MS = 3_500
const DEFAULT_USER_AGENT = 'MacroTracker/1.0 (personal-nutrition-tracker)'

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
  // Per-serving fallback fields frequently present when *_100g is omitted
  'energy-kcal_serving'?: number | string
  'energy-kj_serving'?: number | string
  energy_serving?: number | string
  proteins_serving?: number | string
  carbohydrates_serving?: number | string
  fat_serving?: number | string
  fiber_serving?: number | string
  sugars_serving?: number | string
  'saturated-fat_serving'?: number | string
  sodium_serving?: number | string
}

export interface RawOffProduct {
  code?: string
  _id?: string
  product_name?: string
  product_name_es?: string
  generic_name?: string
  generic_name_es?: string
  brands?: string
  countries_tags?: string[]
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

function resolveEnergyFromNutriments(
  kcalVal: unknown,
  kjVal: unknown,
  genericEnergyVal: unknown
): number | null {
  const kcal = toFiniteNumber(kcalVal)
  if (kcal !== null) return kcal
  const kj = toFiniteNumber(kjVal) ?? toFiniteNumber(genericEnergyVal)
  return kj !== null ? roundTo(kj / KJ_PER_KCAL, 2) : null
}

export function isArgentineOffProduct(product: RawOffProduct): boolean {
  const code = (product.code || product._id || '').trim()
  if (code.startsWith('779')) return true
  return (product.countries_tags ?? []).some((tag) => tag.toLowerCase().includes('argentina'))
}

/**
 * Pure mapper translating an Open Food Facts raw product into our 100g-normalized candidate.
 * Supports automatic fallback from *_serving values when *_100g fields are absent.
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

  const servings = parseServingFromOff(product)
  const servingGrams = servings[0]?.grams ?? null

  let kcal = resolveEnergyFromNutriments(
    nutriments['energy-kcal_100g'],
    nutriments['energy-kj_100g'],
    nutriments.energy_100g
  )
  let protein = toFiniteNumber(nutriments.proteins_100g)
  let carbs = toFiniteNumber(nutriments.carbohydrates_100g)
  let fat = toFiniteNumber(nutriments.fat_100g)
  let fiberRaw = toFiniteNumber(nutriments.fiber_100g)

  // Fallback: normalize from per-serving fields if *_100g is incomplete and servingGrams is known
  const missingCore100g = kcal === null || protein === null || carbs === null || fat === null
  let usedServingFallback = false
  if (missingCore100g && servingGrams !== null && servingGrams > 0) {
    const kcalServ = resolveEnergyFromNutriments(
      nutriments['energy-kcal_serving'],
      nutriments['energy-kj_serving'],
      nutriments.energy_serving
    )
    const proteinServ = toFiniteNumber(nutriments.proteins_serving)
    const carbsServ = toFiniteNumber(nutriments.carbohydrates_serving)
    const fatServ = toFiniteNumber(nutriments.fat_serving)
    const fiberServ = toFiniteNumber(nutriments.fiber_serving)

    if (kcalServ !== null && proteinServ !== null && carbsServ !== null && fatServ !== null) {
      const normalized = normalizeToPer100g(
        {
          kcal: kcalServ,
          proteinG: proteinServ,
          carbsG: carbsServ,
          fatG: fatServ,
          fiberG: fiberServ
        },
        servingGrams
      )
      kcal = normalized.kcal
      protein = normalized.proteinG
      carbs = normalized.carbsG
      fat = normalized.fatG
      fiberRaw = normalized.fiberG ?? null
      usedServingFallback = true
    }
  }

  if (kcal === null || protein === null || carbs === null || fat === null) {
    return null
  }
  if (kcal < 0 || protein < 0 || carbs < 0 || fat < 0) {
    return null
  }
  if (kcal > 1000 || protein > 100 || carbs > 100 || fat > 100) {
    return null
  }

  const fiber = fiberRaw !== null && fiberRaw >= 0 && fiberRaw <= 100 ? roundTo(fiberRaw, 2) : null

  const extraNutrients: Record<string, number | string | null> = {}
  const sugars100 = toFiniteNumber(nutriments.sugars_100g)
  const satFat100 = toFiniteNumber(nutriments['saturated-fat_100g'])
  const sodium100 = toFiniteNumber(nutriments.sodium_100g)

  const scaleFactor = usedServingFallback && servingGrams ? 100 / servingGrams : 1
  const sugars =
    sugars100 ??
    (usedServingFallback && toFiniteNumber(nutriments.sugars_serving) !== null
      ? toFiniteNumber(nutriments.sugars_serving)! * scaleFactor
      : null)
  const saturatedFat =
    satFat100 ??
    (usedServingFallback && toFiniteNumber(nutriments['saturated-fat_serving']) !== null
      ? toFiniteNumber(nutriments['saturated-fat_serving'])! * scaleFactor
      : null)
  const sodium =
    sodium100 ??
    (usedServingFallback && toFiniteNumber(nutriments.sodium_serving) !== null
      ? toFiniteNumber(nutriments.sodium_serving)! * scaleFactor
      : null)

  if (sugars !== null && sugars >= 0) extraNutrients.sugarsG = roundTo(sugars, 2)
  if (saturatedFat !== null && saturatedFat >= 0) extraNutrients.saturatedFatG = roundTo(saturatedFat, 2)
  if (sodium !== null && sodium >= 0) extraNutrients.sodiumMg = roundTo(sodium * 1000, 1)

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
    servings
  }
}

export class OpenFoodFactsAdapter implements FoodSourceAdapter {
  readonly source = 'OFF' as const
  private readonly userAgent: string

  constructor(userAgent?: string) {
    const trimmed = (userAgent ?? process.env.OFF_USER_AGENT ?? '').trim()
    this.userAgent = trimmed || DEFAULT_USER_AGENT
  }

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
      page_size: String(Math.min(Math.max(limit * 2, 10), 30)),
      cc: 'ar',
      lc: 'es',
      countries_tags_en: 'argentina',
      fields:
        'code,product_name,product_name_es,generic_name,generic_name_es,brands,countries_tags,serving_size,serving_quantity,serving_quantity_unit,nutriments'
    })

    const url = `https://world.openfoodfacts.org/cgi/search.pl?${params.toString()}`
    const response = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(OFF_REQUEST_TIMEOUT_MS)
    })

    if (!response.ok) {
      throw new Error(`Open Food Facts search failed with status ${response.status}`)
    }

    const data = (await response.json()) as { products?: RawOffProduct[] }
    const sortedRaw = [...(data.products ?? [])].sort((a, b) => {
      const aAr = isArgentineOffProduct(a) ? 1 : 0
      const bAr = isArgentineOffProduct(b) ? 1 : 0
      return bAr - aAr
    })

    const candidates: NormalizedFoodCandidate[] = []
    for (const product of sortedRaw) {
      const mapped = mapOpenFoodFactsProduct(product)
      if (mapped) {
        candidates.push(mapped)
      }
      if (candidates.length >= limit) break
    }

    return candidates
  }

  async lookupByBarcode(barcode: string): Promise<NormalizedFoodCandidate | null> {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code,product_name,product_name_es,generic_name,generic_name_es,brands,countries_tags,serving_size,serving_quantity,serving_quantity_unit,nutriments`
    const response = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(OFF_REQUEST_TIMEOUT_MS)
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
