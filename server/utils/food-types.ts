import type { FoodServingInput, FoodSource } from '../../domain/types'

export interface FoodServingDTO {
  id: string
  foodId: string
  label: string
  grams: number
}

export interface FoodItemDTO {
  id: string
  name: string
  brand: string | null
  barcode: string | null
  source: FoodSource
  externalId: string | null
  isRecipe: boolean
  isVerified: boolean
  yieldWeightG: number | null
  kcalPer100g: number
  proteinPer100g: number
  carbsPer100g: number
  fatPer100g: number
  fiberPer100g: number | null
  extraNutrients: Record<string, number | string | null>
  createdAt: string
  servings: FoodServingDTO[]
}

export interface RecentFoodItemDTO extends FoodItemDTO {
  usageCount: number
  lastLoggedAt: string
  lastQuantityG: number
}

export interface RecipeIngredientDTO {
  ingredientFoodId: string
  name: string
  brand: string | null
  grams: number
  kcalPer100g: number
  proteinPer100g: number
  carbsPer100g: number
  fatPer100g: number
  fiberPer100g: number | null
}

export interface RecipeDetailDTO extends FoodItemDTO {
  servingsCount: number
  ingredients: RecipeIngredientDTO[]
}

export interface NormalizedFoodCandidate {
  externalId: string
  name: string
  brand: string | null
  barcode: string | null
  source: Extract<FoodSource, 'OFF' | 'USDA' | 'FATSECRET'>
  isVerified: boolean
  kcalPer100g: number
  proteinPer100g: number
  carbsPer100g: number
  fatPer100g: number
  fiberPer100g: number | null
  extraNutrients: Record<string, number | string | null>
  servings: FoodServingInput[]
}

export interface CreateCustomFoodInput {
  name: string
  brand?: string | null
  barcode?: string | null
  /** 'per100g' (default) or 'perServing' (normalized to 100g via servingGrams) */
  inputMode?: 'per100g' | 'perServing'
  servingGrams?: number | null
  servingLabel?: string | null
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG?: number | null
  extraNutrients?: Record<string, number | string | null>
  servings?: FoodServingInput[]
}

export interface UpdateCustomFoodInput {
  name?: string
  brand?: string | null
  barcode?: string | null
  kcalPer100g?: number
  proteinPer100g?: number
  carbsPer100g?: number
  fatPer100g?: number
  fiberPer100g?: number | null
  extraNutrients?: Record<string, number | string | null>
  servings?: FoodServingInput[]
}

export interface RecipeIngredientPayload {
  ingredientFoodId: string
  grams: number
}

export interface SaveRecipeInput {
  name: string
  servingsCount: number
  yieldWeightG?: number | null
  ingredients: RecipeIngredientPayload[]
}
