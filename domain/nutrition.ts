import type {
  CalculatedMacros,
  DailyNutritionSummary,
  MacroProgress,
  MacrosPer100g,
  MacroTarget,
  RecipeCalculationOptions,
  RecipeIngredientInput,
  RecipeNutritionResult
} from './types'

export const KCAL_PER_GRAM = {
  protein: 4,
  carbs: 4,
  fat: 9
} as const

export interface CaloricCoherenceResult {
  expectedKcal: number
  declaredKcal: number
  deltaKcal: number
  relativeError: number
  isCoherent: boolean
}

export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals
  return Math.round((value + Number.EPSILON) * factor) / factor
}

/**
 * Estimates kcal from macronutrients using Atwater general factors (4P + 4C + 9G).
 */
export function estimateKcalFromMacros(proteinG: number, carbsG: number, fatG: number): number {
  return roundTo(
    proteinG * KCAL_PER_GRAM.protein +
      carbsG * KCAL_PER_GRAM.carbs +
      fatG * KCAL_PER_GRAM.fat,
    2
  )
}

/**
 * Checks whether declared kcal roughly match 4P + 4C + 9G.
 * External foods failing coherence should be stored with is_verified = false.
 */
export function checkCaloricCoherence(
  macros: MacrosPer100g,
  options: { maxRelativeError?: number; minAbsoluteToleranceKcal?: number } = {}
): CaloricCoherenceResult {
  const maxRelativeError = options.maxRelativeError ?? 0.2
  const minAbsoluteToleranceKcal = options.minAbsoluteToleranceKcal ?? 15

  const expectedKcal = estimateKcalFromMacros(macros.proteinG, macros.carbsG, macros.fatG)
  const declaredKcal = roundTo(macros.kcal, 2)
  const deltaKcal = roundTo(Math.abs(declaredKcal - expectedKcal), 2)

  const baseline = Math.max(declaredKcal, expectedKcal)
  const relativeError = baseline === 0 ? 0 : roundTo(deltaKcal / baseline, 4)
  const isCoherent = deltaKcal <= minAbsoluteToleranceKcal || relativeError <= maxRelativeError

  return {
    expectedKcal,
    declaredKcal,
    deltaKcal,
    relativeError,
    isCoherent
  }
}

/**
 * Calculates scaled macros for any quantity in grams from 100g-normalized values.
 */
export function calculateMacrosForGrams(macrosPer100g: MacrosPer100g, grams: number): CalculatedMacros {
  if (!Number.isFinite(grams) || grams < 0) {
    throw new RangeError('grams must be a finite non-negative number')
  }

  const ratio = grams / 100
  return {
    kcal: roundTo(macrosPer100g.kcal * ratio, 2),
    proteinG: roundTo(macrosPer100g.proteinG * ratio, 2),
    carbsG: roundTo(macrosPer100g.carbsG * ratio, 2),
    fatG: roundTo(macrosPer100g.fatG * ratio, 2),
    fiberG:
      macrosPer100g.fiberG !== undefined && macrosPer100g.fiberG !== null
        ? roundTo(macrosPer100g.fiberG * ratio, 2)
        : null
  }
}

/**
 * Calculates macros for a household serving (grams per serving * number of servings).
 */
export function calculateMacrosForServing(
  macrosPer100g: MacrosPer100g,
  servingGrams: number,
  quantity = 1
): CalculatedMacros {
  if (!Number.isFinite(servingGrams) || servingGrams <= 0) {
    throw new RangeError('servingGrams must be a finite positive number')
  }
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new RangeError('quantity must be a finite non-negative number')
  }

  return calculateMacrosForGrams(macrosPer100g, servingGrams * quantity)
}

/**
 * Normalizes nutrition values declared for an arbitrary serving weight to per-100g values.
 */
export function normalizeToPer100g(macrosForServing: MacrosPer100g, servingGrams: number): MacrosPer100g {
  if (!Number.isFinite(servingGrams) || servingGrams <= 0) {
    throw new RangeError('servingGrams must be a finite positive number')
  }

  const factor = 100 / servingGrams
  return {
    kcal: roundTo(macrosForServing.kcal * factor, 2),
    proteinG: roundTo(macrosForServing.proteinG * factor, 2),
    carbsG: roundTo(macrosForServing.carbsG * factor, 2),
    fatG: roundTo(macrosForServing.fatG * factor, 2),
    fiberG:
      macrosForServing.fiberG !== undefined && macrosForServing.fiberG !== null
        ? roundTo(macrosForServing.fiberG * factor, 2)
        : null
  }
}

/**
 * Sums a list of calculated macro entries cleanly.
 */
export function sumMacros(entries: CalculatedMacros[]): CalculatedMacros {
  let kcal = 0
  let proteinG = 0
  let carbsG = 0
  let fatG = 0
  let fiberSum = 0
  let hasAnyFiber = false

  for (const entry of entries) {
    kcal += entry.kcal
    proteinG += entry.proteinG
    carbsG += entry.carbsG
    fatG += entry.fatG
    if (entry.fiberG !== null && entry.fiberG !== undefined) {
      fiberSum += entry.fiberG
      hasAnyFiber = true
    }
  }

  return {
    kcal: roundTo(kcal, 2),
    proteinG: roundTo(proteinG, 2),
    carbsG: roundTo(carbsG, 2),
    fatG: roundTo(fatG, 2),
    fiberG: hasAnyFiber ? roundTo(fiberSum, 2) : null
  }
}

/**
 * Calculates recipe nutrition (Composite pattern).
 * Supports an optional final cooked/prepared weight (yieldWeightG) to account for water loss/absorption.
 * Disallows nested recipes (isRecipe === true) to prevent cycles and cascading recalculations.
 */
export function calculateRecipeMacros(
  ingredients: RecipeIngredientInput[],
  options: RecipeCalculationOptions
): RecipeNutritionResult {
  if (ingredients.length === 0) {
    throw new RangeError('A recipe must have at least one ingredient')
  }

  if (!Number.isFinite(options.servingsCount) || options.servingsCount <= 0) {
    throw new RangeError('servingsCount must be a finite positive number')
  }

  if (
    options.yieldWeightG !== undefined &&
    options.yieldWeightG !== null &&
    (!Number.isFinite(options.yieldWeightG) || options.yieldWeightG <= 0)
  ) {
    throw new RangeError('yieldWeightG must be a finite positive number when provided')
  }

  let totalRawWeightG = 0
  let totalKcal = 0
  let totalProtein = 0
  let totalCarbs = 0
  let totalFat = 0
  let totalFiber = 0
  let hasAnyFiber = false

  for (const ingredient of ingredients) {
    if (ingredient.isRecipe) {
      throw new Error(
        `Nested recipes are not allowed (${ingredient.name ?? 'unnamed ingredient'}). Use base foods only.`
      )
    }

    if (!Number.isFinite(ingredient.grams) || ingredient.grams <= 0) {
      throw new RangeError('Each recipe ingredient must have a finite positive weight in grams')
    }

    const ratio = ingredient.grams / 100
    totalRawWeightG += ingredient.grams
    totalKcal += ingredient.macrosPer100g.kcal * ratio
    totalProtein += ingredient.macrosPer100g.proteinG * ratio
    totalCarbs += ingredient.macrosPer100g.carbsG * ratio
    totalFat += ingredient.macrosPer100g.fatG * ratio

    if (
      ingredient.macrosPer100g.fiberG !== undefined &&
      ingredient.macrosPer100g.fiberG !== null
    ) {
      totalFiber += ingredient.macrosPer100g.fiberG * ratio
      hasAnyFiber = true
    }
  }

  const effectiveWeightG = roundTo(options.yieldWeightG ?? totalRawWeightG, 2)
  const rawTotals: CalculatedMacros = {
    kcal: totalKcal,
    proteinG: totalProtein,
    carbsG: totalCarbs,
    fatG: totalFat,
    fiberG: hasAnyFiber ? totalFiber : null
  }

  const totals: CalculatedMacros = {
    kcal: roundTo(rawTotals.kcal, 2),
    proteinG: roundTo(rawTotals.proteinG, 2),
    carbsG: roundTo(rawTotals.carbsG, 2),
    fatG: roundTo(rawTotals.fatG, 2),
    fiberG: rawTotals.fiberG !== null ? roundTo(rawTotals.fiberG, 2) : null
  }

  const per100g = normalizeToPer100g(rawTotals, effectiveWeightG)
  const servingGrams = roundTo(effectiveWeightG / options.servingsCount, 2)
  const perServing = calculateMacrosForGrams(per100g, servingGrams)

  return {
    totalRawWeightG: roundTo(totalRawWeightG, 2),
    effectiveWeightG,
    servingsCount: options.servingsCount,
    servingGrams,
    totals,
    per100g,
    perServing
  }
}

/**
 * Safely calculates progress against a target without risking division by zero or NaN.
 */
export function calculateMacroProgress(
  consumed: number,
  target: number | null | undefined
): MacroProgress {
  const safeConsumed = Number.isFinite(consumed) && consumed > 0 ? roundTo(consumed, 2) : 0
  const safeTarget = target !== null && target !== undefined && Number.isFinite(target) && target > 0
    ? roundTo(target, 2)
    : 0

  if (safeTarget === 0) {
    return {
      consumed: safeConsumed,
      target: 0,
      remaining: 0,
      percentage: 0
    }
  }

  return {
    consumed: safeConsumed,
    target: safeTarget,
    remaining: roundTo(safeTarget - safeConsumed, 2),
    percentage: roundTo((safeConsumed / safeTarget) * 100, 1)
  }
}

export function calculateDailyNutritionSummary(
  entries: CalculatedMacros[],
  targetGoal: MacroTarget | null | undefined
): DailyNutritionSummary {
  const totals = sumMacros(entries)

  if (!targetGoal) {
    return {
      totals,
      progress: null
    }
  }

  return {
    totals,
    progress: {
      kcal: calculateMacroProgress(totals.kcal, targetGoal.targetKcal),
      proteinG: calculateMacroProgress(totals.proteinG, targetGoal.targetProteinG),
      carbsG: calculateMacroProgress(totals.carbsG, targetGoal.targetCarbsG),
      fatG: calculateMacroProgress(totals.fatG, targetGoal.targetFatG)
    }
  }
}
