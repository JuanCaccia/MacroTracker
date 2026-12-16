import { checkCaloricCoherence, roundTo } from '../../domain/nutrition'
import { FatSecretAdapter } from '../adapters/food-sources/fatsecret.adapter'
import { OpenFoodFactsAdapter } from '../adapters/food-sources/open-food-facts.adapter'
import type {
  ExternalFoodSource,
  FoodSourceAdapter,
  FoodSourceSearchResult
} from '../adapters/food-sources/types'
import { UsdaFdcAdapter } from '../adapters/food-sources/usda-fdc.adapter'
import {
  findFoodByBarcodeVariants,
  upsertCachedExternalFood
} from '../repositories/foods.repo'
import { getBarcodeVariants } from '../utils/barcode'
import type { FoodItemDTO, NormalizedFoodCandidate } from '../utils/food-types'

function createAdapters(): {
  off: OpenFoodFactsAdapter
  fatsecret: FatSecretAdapter
  usda: UsdaFdcAdapter
} {
  const config = useRuntimeConfig()
  const offUserAgent = process.env.OFF_USER_AGENT || config.offUserAgent || undefined
  const fatsecretClientId = process.env.FATSECRET_CLIENT_ID || config.fatsecretClientId || undefined
  const fatsecretClientSecret =
    process.env.FATSECRET_CLIENT_SECRET || config.fatsecretClientSecret || undefined
  const usdaApiKey = process.env.USDA_API_KEY || config.usdaApiKey || undefined

  return {
    off: new OpenFoodFactsAdapter(offUserAgent),
    fatsecret: new FatSecretAdapter(fatsecretClientId, fatsecretClientSecret),
    usda: new UsdaFdcAdapter(usdaApiKey)
  }
}

async function runAdapterSearch(
  adapter: FoodSourceAdapter,
  query: string,
  limit: number
): Promise<FoodSourceSearchResult> {
  if (!adapter.isConfigured()) {
    return {
      source: adapter.source,
      configured: false,
      ok: true,
      items: []
    }
  }

  try {
    const items = await adapter.searchByText(query, limit)
    return {
      source: adapter.source,
      configured: true,
      ok: true,
      items
    }
  } catch (error) {
    console.error(`[external-search:${adapter.source}] Request failed:`, error)
    return {
      source: adapter.source,
      configured: true,
      ok: false,
      items: [],
      error: 'External food source temporarily unavailable'
    }
  }
}

export async function searchExternalFoods(
  query: string,
  options: { source?: 'all' | 'OFF' | 'USDA'; limit?: number } = {}
): Promise<{ items: NormalizedFoodCandidate[]; sources: FoodSourceSearchResult[] }> {
  const sourceFilter = options.source ?? 'all'
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 25)
  const { off, usda } = createAdapters()

  const adaptersToRun: FoodSourceAdapter[] = []
  if (sourceFilter === 'all' || sourceFilter === 'OFF') adaptersToRun.push(off)
  if (sourceFilter === 'all' || sourceFilter === 'USDA') adaptersToRun.push(usda)

  const results = await Promise.all(
    adaptersToRun.map((adapter) => runAdapterSearch(adapter, query, limit))
  )

  const items = results.flatMap((result) => result.items)
  return { items, sources: results }
}

export interface BarcodeLookupResult {
  food: FoodItemDTO | null
  fromCache: boolean
  source: FoodItemDTO['source'] | null
  variants: string[]
  attemptedSources: Array<'LOCAL' | ExternalFoodSource>
}

/**
 * Ordered barcode fallback cascade:
 * 1. PostgreSQL local (matching EAN-13 / UPC-A variants)
 * 2. Open Food Facts (v2 global)
 * 3. FatSecret API (when FATSECRET_CLIENT_ID & FATSECRET_CLIENT_SECRET are configured)
 * 4. USDA FDC Branded by gtinUpc (when USDA_API_KEY is configured)
 *
 * Any valid external hit is normalized to 100g, validated for caloric coherence,
 * and cached automatically in PostgreSQL.
 */
export async function lookupOrCacheBarcode(barcode: string): Promise<BarcodeLookupResult> {
  const variants = getBarcodeVariants(barcode)
  const attemptedSources: Array<'LOCAL' | ExternalFoodSource> = ['LOCAL']

  const local = await findFoodByBarcodeVariants(variants)
  if (local) {
    return {
      food: local,
      fromCache: true,
      source: local.source,
      variants,
      attemptedSources
    }
  }

  const { off, fatsecret, usda } = createAdapters()
  const cascadeAdapters: FoodSourceAdapter[] = [off, fatsecret, usda]

  for (const adapter of cascadeAdapters) {
    if (!adapter.isConfigured() || !adapter.lookupByBarcode) {
      continue
    }

    attemptedSources.push(adapter.source)

    try {
      let candidate: NormalizedFoodCandidate | null = null

      if (adapter.source === 'USDA') {
        // USDA adapter already iterates over EAN-13 / UPC-A variants internally
        candidate = await adapter.lookupByBarcode(barcode)
      } else {
        for (const variant of variants) {
          candidate = await adapter.lookupByBarcode(variant)
          if (candidate) break
        }
      }

      if (candidate) {
        const cached = await cacheExternalCandidate({
          ...candidate,
          barcode: candidate.barcode ?? barcode
        })
        return {
          food: cached,
          fromCache: false,
          source: cached.source,
          variants,
          attemptedSources
        }
      }
    } catch {
      // Gracefully continue cascade to the next source if an external API fails or times out
      continue
    }
  }

  return {
    food: null,
    fromCache: false,
    source: null,
    variants,
    attemptedSources
  }
}

export async function cacheExternalCandidate(
  candidate: NormalizedFoodCandidate
): Promise<FoodItemDTO> {
  const coherence = checkCaloricCoherence({
    kcal: candidate.kcalPer100g,
    proteinG: candidate.proteinPer100g,
    carbsG: candidate.carbsPer100g,
    fatG: candidate.fatPer100g,
    fiberG: candidate.fiberPer100g
  })

  return upsertCachedExternalFood({
    ...candidate,
    isVerified: candidate.isVerified && coherence.isCoherent,
    kcalPer100g: roundTo(candidate.kcalPer100g, 2),
    proteinPer100g: roundTo(candidate.proteinPer100g, 2),
    carbsPer100g: roundTo(candidate.carbsPer100g, 2),
    fatPer100g: roundTo(candidate.fatPer100g, 2),
    fiberPer100g:
      candidate.fiberPer100g !== null ? roundTo(candidate.fiberPer100g, 2) : null
  })
}
