import type { NormalizedFoodCandidate } from '../../utils/food-types'

export interface FoodSourceSearchResult {
  source: 'OFF' | 'USDA'
  configured: boolean
  ok: boolean
  items: NormalizedFoodCandidate[]
  error?: string
}

export interface FoodSourceAdapter {
  readonly source: 'OFF' | 'USDA'
  isConfigured(): boolean
  searchByText(query: string, limit?: number): Promise<NormalizedFoodCandidate[]>
  lookupByBarcode?(barcode: string): Promise<NormalizedFoodCandidate | null>
}
