import { checkCaloricCoherence, roundTo } from '../../domain/nutrition'
import { OpenFoodFactsAdapter } from '../adapters/food-sources/open-food-facts.adapter'
import type { FoodSourceAdapter, FoodSourceSearchResult } from '../adapters/food-sources/types'
import { UsdaFdcAdapter } from '../adapters/food-sources/usda-fdc.adapter'
import {
  findFoodByBarcode,
  upsertCachedExternalFood
} from '../repositories/foods.repo'
import type { FoodItemDTO, NormalizedFoodCandidate } from '../utils/food-types'

function createAdapters(): { off: OpenFoodFactsAdapter; usda: UsdaFdcAdapter } {
  const config = useRuntimeConfig()
  return {
    off: new OpenFoodFactsAdapter(config.offUserAgent || undefined),
    usda: new UsdaFdcAdapter(config.usdaApiKey || undefined)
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
    return {
      source: adapter.source,
      configured: true,
      ok: false,
      items: [],
      error: error instanceof Error ? error.message : 'External search error'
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

export async function lookupOrCacheBarcode(
  barcode: string
): Promise<{ food: FoodItemDTO | null; fromCache: boolean }> {
  const local = await findFoodByBarcode(barcode)
  if (local) {
    return { food: local, fromCache: true }
  }

  const { off } = createAdapters()
  const candidate = await off.lookupByBarcode(barcode)
  if (!candidate) {
    return { food: null, fromCache: false }
  }

  const cached = await upsertCachedExternalFood(candidate)
  return { food: cached, fromCache: false }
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
    isVerified: coherence.isCoherent,
    kcalPer100g: roundTo(candidate.kcalPer100g, 2),
    proteinPer100g: roundTo(candidate.proteinPer100g, 2),
    carbsPer100g: roundTo(candidate.carbsPer100g, 2),
    fatPer100g: roundTo(candidate.fatPer100g, 2),
    fiberPer100g:
      candidate.fiberPer100g !== null ? roundTo(candidate.fiberPer100g, 2) : null
  })
}
