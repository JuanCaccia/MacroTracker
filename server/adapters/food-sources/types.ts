import type { NormalizedFoodCandidate } from '../../utils/food-types'

export type ExternalFoodSource = 'OFF' | 'USDA' | 'FATSECRET'

export interface FoodSourceSearchResult {
  source: ExternalFoodSource
  configured: boolean
  ok: boolean
  items: NormalizedFoodCandidate[]
  error?: string
}

export interface FoodSourceAdapter {
  readonly source: ExternalFoodSource
  isConfigured(): boolean
  searchByText(query: string, limit?: number): Promise<NormalizedFoodCandidate[]>
  lookupByBarcode?(barcode: string): Promise<NormalizedFoodCandidate | null>
}
