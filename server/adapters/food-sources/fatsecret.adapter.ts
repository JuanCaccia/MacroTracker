import { checkCaloricCoherence, normalizeToPer100g, roundTo } from '../../../domain/nutrition'
import type { FoodServingInput } from '../../../domain/types'
import { toGtin13 } from '../../utils/barcode'
import type { NormalizedFoodCandidate } from '../../utils/food-types'
import type { FoodSourceAdapter } from './types'

export const FATSECRET_REQUEST_TIMEOUT_MS = 5_000

export interface RawFatSecretServing {
  serving_description?: string
  metric_serving_amount?: number | string
  metric_serving_unit?: string
  calories?: number | string
  protein?: number | string
  carbohydrate?: number | string
  fat?: number | string
  fiber?: number | string
  sugar?: number | string
  saturated_fat?: number | string
  sodium?: number | string
  cholesterol?: number | string
  potassium?: number | string
  calcium?: number | string
  iron?: number | string
}

export interface RawFatSecretFood {
  food_id?: string | number
  food_name?: string
  brand_name?: string
  servings?: {
    serving?: RawFatSecretServing | RawFatSecretServing[]
  }
}

function toFiniteNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'))
  return Number.isFinite(num) ? num : null
}

function normalizeServingsArray(food: RawFatSecretFood): RawFatSecretServing[] {
  const raw = food.servings?.serving
  if (!raw) return []
  return Array.isArray(raw) ? raw : [raw]
}

/**
 * Pure mapper translating a FatSecret food record into our 100g-normalized candidate.
 */
export function mapFatSecretFood(
  food: RawFatSecretFood,
  barcode: string | null = null
): NormalizedFoodCandidate | null {
  const id = food.food_id !== undefined && food.food_id !== null ? String(food.food_id).trim() : ''
  const name = (food.food_name ?? '').trim()
  if (!id || !name) return null

  const rawServings = normalizeServingsArray(food)
  if (rawServings.length === 0) return null

  // Prefer a 100g/100ml serving if present, otherwise any serving with valid metric grams/ml
  const metricServings = rawServings.filter((s) => {
    const unit = (s.metric_serving_unit ?? '').toLowerCase().trim()
    const amount = toFiniteNumber(s.metric_serving_amount)
    return (unit === 'g' || unit === 'ml') && amount !== null && amount > 0 && amount <= 5000
  })

  if (metricServings.length === 0) return null

  const baseServing =
    metricServings.find((s) => toFiniteNumber(s.metric_serving_amount) === 100) ??
    metricServings[0]!

  const baseGrams = toFiniteNumber(baseServing.metric_serving_amount)
  const kcalRaw = toFiniteNumber(baseServing.calories)
  const proteinRaw = toFiniteNumber(baseServing.protein)
  const carbsRaw = toFiniteNumber(baseServing.carbohydrate)
  const fatRaw = toFiniteNumber(baseServing.fat)
  const fiberRaw = toFiniteNumber(baseServing.fiber)

  if (baseGrams === null || baseGrams <= 0 || kcalRaw === null) return null

  const presentMacros =
    (proteinRaw !== null ? 1 : 0) + (carbsRaw !== null ? 1 : 0) + (fatRaw !== null ? 1 : 0)
  if (presentMacros < 2) return null

  const filledMissingMacro = presentMacros === 2

  const per100g = normalizeToPer100g(
    {
      kcal: kcalRaw,
      proteinG: proteinRaw ?? 0,
      carbsG: carbsRaw ?? 0,
      fatG: fatRaw ?? 0,
      fiberG: fiberRaw
    },
    baseGrams
  )

  if (
    per100g.kcal < 0 ||
    per100g.proteinG < 0 ||
    per100g.carbsG < 0 ||
    per100g.fatG < 0 ||
    per100g.kcal > 1000 ||
    per100g.proteinG > 100 ||
    per100g.carbsG > 100 ||
    per100g.fatG > 100
  ) {
    return null
  }

  const fiber =
    per100g.fiberG !== null && per100g.fiberG !== undefined && per100g.fiberG >= 0 && per100g.fiberG <= 100
      ? roundTo(per100g.fiberG, 2)
      : null

  const scale = 100 / baseGrams
  const extraNutrients: Record<string, number | string | null> = {}
  const sugars = toFiniteNumber(baseServing.sugar)
  const satFat = toFiniteNumber(baseServing.saturated_fat)
  const sodium = toFiniteNumber(baseServing.sodium)
  const chol = toFiniteNumber(baseServing.cholesterol)
  const potassium = toFiniteNumber(baseServing.potassium)
  const calcium = toFiniteNumber(baseServing.calcium)
  const iron = toFiniteNumber(baseServing.iron)

  if (sugars !== null && sugars >= 0) extraNutrients.sugarsG = roundTo(sugars * scale, 2)
  if (satFat !== null && satFat >= 0) extraNutrients.saturatedFatG = roundTo(satFat * scale, 2)
  if (sodium !== null && sodium >= 0) extraNutrients.sodiumMg = roundTo(sodium * scale, 1)
  if (chol !== null && chol >= 0) extraNutrients.cholesterolMg = roundTo(chol * scale, 1)
  if (potassium !== null && potassium >= 0) extraNutrients.potassiumMg = roundTo(potassium * scale, 1)
  if (calcium !== null && calcium >= 0) extraNutrients.calciumMg = roundTo(calcium * scale, 1)
  if (iron !== null && iron >= 0) extraNutrients.ironMg = roundTo(iron * scale, 2)

  const servings: FoodServingInput[] = []
  const seenLabels = new Set<string>()
  for (const s of metricServings) {
    const grams = toFiniteNumber(s.metric_serving_amount)
    if (grams === null || grams <= 0 || grams === 100) continue
    const label = (s.serving_description ?? `1 porción (${grams} g)`).trim().slice(0, 100)
    if (!label) continue
    const key = label.toLowerCase()
    if (!seenLabels.has(key)) {
      seenLabels.add(key)
      servings.push({ label, grams: roundTo(grams, 2) })
    }
  }

  const coherence = checkCaloricCoherence({
    kcal: per100g.kcal,
    proteinG: per100g.proteinG,
    carbsG: per100g.carbsG,
    fatG: per100g.fatG,
    fiberG: fiber
  })

  const brand = food.brand_name?.trim().slice(0, 150) || null
  const cleanBarcode = barcode && /^[0-9]{8,14}$/.test(barcode) ? barcode : null

  return {
    externalId: id.slice(0, 100),
    name: name.slice(0, 255),
    brand,
    barcode: cleanBarcode,
    source: 'FATSECRET',
    isVerified: !filledMissingMacro && coherence.isCoherent,
    kcalPer100g: roundTo(per100g.kcal, 2),
    proteinPer100g: roundTo(per100g.proteinG, 2),
    carbsPer100g: roundTo(per100g.carbsG, 2),
    fatPer100g: roundTo(per100g.fatG, 2),
    fiberPer100g: fiber,
    extraNutrients,
    servings
  }
}

interface CachedToken {
  accessToken: string
  expiresAtMs: number
}

const tokenCache = new Map<string, CachedToken>()

export function clearFatSecretTokenCache(): void {
  tokenCache.clear()
}

export class FatSecretAdapter implements FoodSourceAdapter {
  readonly source = 'FATSECRET' as const
  private readonly clientId: string
  private readonly clientSecret: string

  constructor(
    clientId = process.env.FATSECRET_CLIENT_ID || '',
    clientSecret = process.env.FATSECRET_CLIENT_SECRET || ''
  ) {
    this.clientId = clientId.trim()
    this.clientSecret = clientSecret.trim()
  }

  isConfigured(): boolean {
    return this.clientId.length > 0 && this.clientSecret.length > 0
  }

  private async getAccessToken(): Promise<string> {
    const cacheKey = `${this.clientId}:${this.clientSecret}`
    const cached = tokenCache.get(cacheKey)
    if (cached && Date.now() < cached.expiresAtMs) {
      return cached.accessToken
    }

    const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')
    const response = await fetch('https://oauth.fatsecret.com/connect/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: 'grant_type=client_credentials&scope=basic%20barcode',
      signal: AbortSignal.timeout(FATSECRET_REQUEST_TIMEOUT_MS)
    })

    if (!response.ok) {
      throw new Error(`FatSecret OAuth failed with status ${response.status}`)
    }

    const data = (await response.json()) as { access_token?: string; expires_in?: number }
    if (!data.access_token) {
      throw new Error('FatSecret OAuth response missing access_token')
    }

    const ttlMs = Math.max((data.expires_in ?? 3600) - 60, 30) * 1000
    tokenCache.set(cacheKey, {
      accessToken: data.access_token,
      expiresAtMs: Date.now() + ttlMs
    })
    return data.access_token
  }

  async searchByText(_query: string, _limit = 10): Promise<NormalizedFoodCandidate[]> {
    // FatSecret is currently used specifically in the barcode fallback cascade
    return []
  }

  async lookupByBarcode(barcode: string): Promise<NormalizedFoodCandidate | null> {
    if (!this.isConfigured()) {
      return null
    }

    const token = await this.getAccessToken()
    const gtin13 = toGtin13(barcode)

    const barcodeUrl = `https://platform.fatsecret.com/rest/food/barcode/find-by-id/v1?barcode=${encodeURIComponent(gtin13)}&format=json`
    const barcodeRes = await fetch(barcodeUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(FATSECRET_REQUEST_TIMEOUT_MS)
    })

    if (barcodeRes.status === 404) {
      return null
    }
    if (!barcodeRes.ok) {
      throw new Error(`FatSecret barcode lookup failed with status ${barcodeRes.status}`)
    }

    const barcodeData = (await barcodeRes.json()) as {
      food_id?: { value?: string | number } | string | number
      food?: RawFatSecretFood
      error?: { code?: number; message?: string }
    }

    if (barcodeData.error) {
      return null
    }

    // Some FatSecret tiers return full food object inline; others return only food_id
    if (barcodeData.food?.food_name && barcodeData.food?.servings) {
      return mapFatSecretFood(barcodeData.food, barcode)
    }

    const foodIdValue =
      typeof barcodeData.food_id === 'object' && barcodeData.food_id !== null
        ? barcodeData.food_id.value
        : barcodeData.food_id

    const foodId = foodIdValue !== undefined && foodIdValue !== null ? String(foodIdValue).trim() : ''
    if (!foodId || foodId === '0') {
      return null
    }

    const detailUrl = `https://platform.fatsecret.com/rest/food/v4?food_id=${encodeURIComponent(foodId)}&format=json`
    const detailRes = await fetch(detailUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(FATSECRET_REQUEST_TIMEOUT_MS)
    })

    if (!detailRes.ok) {
      throw new Error(`FatSecret food detail lookup failed with status ${detailRes.status}`)
    }

    const detailData = (await detailRes.json()) as { food?: RawFatSecretFood }
    if (!detailData.food) {
      return null
    }

    return mapFatSecretFood(detailData.food, barcode)
  }
}
