import { createHash } from 'node:crypto'
import {
  checkCaloricCoherence,
  estimateKcalFromMacros,
  roundTo
} from '../../../domain/nutrition'
import type { FoodSource, NormalizedFoodSeedItem } from '../../../domain/types'

export const KJ_PER_KCAL = 4.184

export type EtlDiscardReason =
  | 'MISSING_NAME'
  | 'MISSING_CORE_MACROS'
  | 'OUT_OF_BOUNDS'

export interface RawNutrientRecord {
  officialCode?: string | null
  rawName: string
  brand?: string | null
  barcode?: string | null
  kcal: unknown
  kj?: unknown
  proteinG: unknown
  carbsG: unknown
  fatG: unknown
  fiberG?: unknown
  extra?: {
    sodiumMg?: unknown
    calciumMg?: unknown
    ironMg?: unknown
    potassiumMg?: unknown
    vitaminCMg?: unknown
    saturatedFatG?: unknown
    sugarsG?: unknown
    cholesterolMg?: unknown
    transFatG?: unknown
  }
}

export type TransformFoodResult =
  | {
      ok: true
      item: NormalizedFoodSeedItem
      isVerified: boolean
      kcalEstimated: boolean
      coherenceDeltaKcal: number
    }
  | {
      ok: false
      reason: EtlDiscardReason
      rawName: string
    }

const TRACE_TOKENS = new Set(['tr', 'tr.', 'traza', 'trazas', '...', '…', '<0.1', '<0,1', '<1'])
const NULL_TOKENS = new Set(['', 'nd', 'n/d', 'n.d.', 's/d', 'sd', '-', '--', '---', '*', 'n/a', 'na', 'null'])

/**
 * Parses Argentine numeric strings ("12,5", "1.900,9"), symbolic traces ("tr", "..."),
 * and missing markers ("nd", "-", empty).
 */
export function parseArgentineNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null
  }

  const trimmed = String(raw).trim()
  const lower = trimmed.toLowerCase()

  if (NULL_TOKENS.has(lower)) return null
  if (TRACE_TOKENS.has(lower)) return 0
  if (/^<\s*0([.,]\d+)?$/.test(lower)) return 0

  // Remove footnote markers or unit suffixes occasionally glued to numbers
  const stripped = trimmed.replace(/\s+/g, '').replace(/[*†]+$/g, '')
  if (!stripped) return null

  let normalized = stripped
  if (normalized.includes(',') && normalized.includes('.')) {
    // e.g. "1.900,9" -> "1900.9"
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = normalized.replace(/,/g, '')
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.')
  }

  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function normalizeEnergyKcal(kcalRaw: unknown, kjRaw?: unknown): number | null {
  const kcal = parseArgentineNumber(kcalRaw)
  if (kcal !== null) return roundTo(kcal, 2)

  const kj = parseArgentineNumber(kjRaw)
  if (kj !== null) return roundTo(kj / KJ_PER_KCAL, 2)

  return null
}

const PRESERVED_ACRONYMS = new Set(['UHT', 'EPA', 'DHA', 'B12', 'B6', 'C', 'D', 'E', 'A', 'S/A'])

const ABBREVIATION_RULES: Array<[RegExp, string]> = [
  [/\bs\/p\b/gi, 'sin piel'],
  [/\bs\/sal\b/gi, 'sin sal'],
  [/\bs\/az[uú]car\b/gi, 'sin azúcar'],
  [/\bc\/sal\b/gi, 'con sal'],
  [/\bdescrem\.(?=\s|,|$)|\bdescrem\b/gi, 'descremada'],
  [/\bsemidescrem\.(?=\s|,|$)|\bsemidescrem\b/gi, 'semidescremada'],
  [/\bc\/\s*(?=[a-záéíóúñ])/gi, 'con '],
  [/\bs\/\s*(?=[a-záéíóúñ])/gi, 'sin '],
  [/\bcoc\.(?=\s|,|$)/gi, 'cocido'],
  [/\bcrud\.(?=\s|,|$)/gi, 'crudo']
]

function isMostlyUppercase(text: string): boolean {
  const letters = text.match(/[A-Za-zÁÉÍÓÚÑÜáéíóúñü]/g) ?? []
  if (letters.length < 4) return false
  const upperCount = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase()).length
  return upperCount / letters.length >= 0.75
}

function toReadableSentenceCase(text: string): string {
  const lowered = text.toLocaleLowerCase('es-AR')
  const words = lowered.split(/(\s+|,|\(|\)|-)/)
  let capitalizedFirst = false

  return words
    .map((token) => {
      const upper = token.toUpperCase()
      if (PRESERVED_ACRONYMS.has(upper) && token.length >= 2) {
        capitalizedFirst = true
        return upper
      }
      if (!capitalizedFirst && /^[a-záéíóúñü]/i.test(token)) {
        capitalizedFirst = true
        return token.charAt(0).toLocaleUpperCase('es-AR') + token.slice(1)
      }
      return token
    })
    .join('')
}

/**
 * Cleans official food names (ALL CAPS, awkward spacing, legacy abbreviations)
 * for concise readability on mobile screens.
 */
export function cleanFoodDisplayName(rawName: string): string {
  let cleaned = rawName
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/""/g, '"')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .replace(/\s+,/g, ',')
    .replace(/,\s*,+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim()

  if (!cleaned) return ''

  if (isMostlyUppercase(cleaned)) {
    cleaned = toReadableSentenceCase(cleaned)
  }

  for (const [pattern, replacement] of ABBREVIATION_RULES) {
    cleaned = cleaned.replace(pattern, replacement)
  }

  cleaned = cleaned
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .replace(/^,\s*|,\s*$/g, '')
    .trim()

  // Capitalize first letter if lowercase
  if (cleaned.length > 0 && /^[a-záéíóúñü]/.test(cleaned)) {
    cleaned = cleaned.charAt(0).toLocaleUpperCase('es-AR') + cleaned.slice(1)
  }

  return cleaned.slice(0, 255)
}

export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/**
 * Produces a stable external_id for idempotent UPSERTs on (source, external_id).
 */
export function buildDeterministicExternalId(
  source: Extract<FoodSource, 'ARGENFOODS' | 'ENNYS2'>,
  officialCode: string | null | undefined,
  cleanedName: string
): string {
  const prefix = source === 'ARGENFOODS' ? 'AF' : 'EN2'
  const cleanCode = (officialCode ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')

  if (cleanCode.length > 0) {
    return `${prefix}-${cleanCode}`.slice(0, 100)
  }

  const slug = stripAccents(cleanedName).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const hash = createHash('sha256').update(`${source}:${slug}`).digest('hex').slice(0, 14)
  return `${prefix}-H${hash}`
}

export function mapExtraNutrientsCamelCase(
  extra?: RawNutrientRecord['extra']
): Record<string, number> {
  if (!extra) return {}

  const entries: Array<[string, unknown]> = [
    ['sodiumMg', extra.sodiumMg],
    ['calciumMg', extra.calciumMg],
    ['ironMg', extra.ironMg],
    ['potassiumMg', extra.potassiumMg],
    ['vitaminCMg', extra.vitaminCMg],
    ['saturatedFatG', extra.saturatedFatG],
    ['sugarsG', extra.sugarsG],
    ['cholesterolMg', extra.cholesterolMg],
    ['transFatG', extra.transFatG]
  ]

  const result: Record<string, number> = {}
  for (const [key, raw] of entries) {
    const val = parseArgentineNumber(raw)
    if (val !== null && val >= 0) {
      result[key] = roundTo(val, 2)
    }
  }
  return result
}

/**
 * Applies explicit ETL cleaning, kcal estimation when missing, and domain caloric coherence check.
 */
export function transformRawFoodRecord(
  raw: RawNutrientRecord,
  source: Extract<FoodSource, 'ARGENFOODS' | 'ENNYS2'>
): TransformFoodResult {
  const name = cleanFoodDisplayName(raw.rawName)
  if (!name) {
    return { ok: false, reason: 'MISSING_NAME', rawName: raw.rawName }
  }

  let protein = parseArgentineNumber(raw.proteinG)
  let carbs = parseArgentineNumber(raw.carbsG)
  let fat = parseArgentineNumber(raw.fatG)

  let kcal = normalizeEnergyKcal(raw.kcal, raw.kj)
  let kcalEstimated = false

  // If declared kcal exists and at least one macro is present, allow blank macro cells to be treated as 0
  // ONLY when declared kcal is already calorically explained by the present macros (e.g. blank carbs in meats/fish).
  if (
    kcal !== null &&
    (protein === null || carbs === null || fat === null) &&
    (protein !== null || carbs !== null || fat !== null)
  ) {
    const candidateP = protein ?? 0
    const candidateC = carbs ?? 0
    const candidateF = fat ?? 0
    const check = checkCaloricCoherence({
      kcal,
      proteinG: candidateP,
      carbsG: candidateC,
      fatG: candidateF
    })
    if (check.isCoherent) {
      protein = candidateP
      carbs = candidateC
      fat = candidateF
    }
  }

  if (protein === null || carbs === null || fat === null) {
    return { ok: false, reason: 'MISSING_CORE_MACROS', rawName: name }
  }

  if (kcal === null) {
    kcal = estimateKcalFromMacros(protein, carbs, fat)
    kcalEstimated = true
  }

  if (
    kcal < 0 ||
    kcal > 1000 ||
    protein < 0 ||
    protein > 100 ||
    carbs < 0 ||
    carbs > 100 ||
    fat < 0 ||
    fat > 100
  ) {
    return { ok: false, reason: 'OUT_OF_BOUNDS', rawName: name }
  }

  const fiberParsed = parseArgentineNumber(raw.fiberG)
  const fiber =
    fiberParsed !== null && fiberParsed >= 0 && fiberParsed <= 100 ? roundTo(fiberParsed, 2) : null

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

  const extraNutrients = mapExtraNutrientsCamelCase(raw.extra)

  const item: NormalizedFoodSeedItem = {
    externalId: buildDeterministicExternalId(source, raw.officialCode, name),
    name,
    brand: raw.brand?.trim() || null,
    barcode: raw.barcode?.trim() || null,
    source,
    kcalPer100g: kcalRounded,
    proteinPer100g: proteinRounded,
    carbsPer100g: carbsRounded,
    fatPer100g: fatRounded,
    fiberPer100g: fiber,
    extraNutrients: Object.keys(extraNutrients).length > 0 ? extraNutrients : undefined
  }

  return {
    ok: true,
    item,
    isVerified: coherence.isCoherent,
    kcalEstimated,
    coherenceDeltaKcal: coherence.deltaKcal
  }
}
