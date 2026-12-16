import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import { parse } from 'csv-parse/sync'
import type { NormalizedFoodSeedItem } from '../../../domain/types'
import {
  type EtlDiscardReason,
  parseArgentineNumber,
  transformRawFoodRecord
} from '../lib/cleaners'

const execFileAsync = promisify(execFile)

export interface EtlDiscrepancySample {
  externalId: string
  name: string
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
  deltaKcal: number
}

export interface EtlSourceReport {
  source: 'ARGENFOODS' | 'ENNYS2'
  filesProcessed: string[]
  filesSkipped: Array<{ file: string; reason: string }>
  rowsRead: number
  acceptedCount: number
  verifiedCount: number
  unverifiedCount: number
  kcalEstimatedCount: number
  duplicateMergesCount: number
  discardedCount: number
  discardReasons: Record<EtlDiscardReason, number>
  topDiscrepancies: EtlDiscrepancySample[]
}

interface ArgenfoodsColumnMap {
  kind: 'MAIN' | 'FATTY_ACIDS' | 'TRANS' | 'UNKNOWN'
  headerRowIndex: number
  codeIdx: number
  nameIdx: number
  kcalIdx: number
  kjIdx: number
  proteinIdx: number
  fatIdx: number
  carbsTotalIdx: number
  carbsAvailIdx: number
  fiberIdx: number
  sodiumIdx: number
  potassiumIdx: number
  calciumIdx: number
  ironIdx: number
  vitCIdx: number
  satFatIdx: number
  cholIdx: number
  transFatIdx: number
}

function normalizeTag(cell: string | undefined): string {
  return (cell ?? '').replace(/\s+/g, '').toUpperCase()
}

function normalizeHeader(cell: string | undefined): string {
  return (cell ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function detectArgenfoodsColumns(rows: string[][]): ArgenfoodsColumnMap | null {
  const maxScan = Math.min(rows.length, 12)

  // 1. Standard Argenfoods sheets carry INFOODS tags like <ENERC>, <PROTCNT>, <FAT>, <FASAT>
  for (let i = 0; i < maxScan; i += 1) {
    const row = rows[i] ?? []
    const tags = row.map(normalizeTag)
    const hasInfoodsTags = tags.some((t) => /^<[A-Z0-9]+>$/.test(t))
    if (!hasInfoodsTags) continue

    const labelRow = rows[i - 1] ?? []
    const labels = labelRow.map(normalizeHeader)

    const codeIdx = labels.findIndex((l) => l === 'n°' || l === 'nº' || l === 'no' || l === 'n')
    const nameIdx = labels.findIndex((l) => l.includes('alimento'))

    let kcalIdx = -1
    let kjIdx = -1
    tags.forEach((tag, idx) => {
      if (tag === '<ENERC>') {
        const label = labels[idx] ?? ''
        if (label.includes('kj')) kjIdx = idx
        else if (label.includes('kcal')) kcalIdx = idx
        else if (kjIdx === -1) kjIdx = idx
        else kcalIdx = idx
      }
    })

    const proteinIdx = tags.indexOf('<PROTCNT>')
    const fatIdx = tags.indexOf('<FAT>')
    const carbsTotalIdx = tags.findIndex((t) => t === '<CHOCDF>' || t === '<CHO>')
    const carbsAvailIdx = tags.indexOf('<CHOAVLDF>')
    const fiberIdx = tags.indexOf('<FIBTG>')
    const sodiumIdx = tags.indexOf('<NA>')
    const potassiumIdx = tags.indexOf('<K>')
    const calciumIdx = tags.indexOf('<CA>')
    const ironIdx = tags.indexOf('<FE>')
    const vitCIdx = tags.findIndex((t) => t === '<VITC>')
    const satFatIdx = tags.indexOf('<FASAT>')
    const cholIdx = tags.indexOf('<CHOLE>')

    const isMain = kcalIdx !== -1 || kjIdx !== -1 || proteinIdx !== -1
    const isFattyAcids = !isMain && (satFatIdx !== -1 || cholIdx !== -1 || fatIdx !== -1)

    // Skip numeric metadata row (e.g. "26*1, 2*1...") if present directly below tag row
    const nextRow = rows[i + 1] ?? []
    const hasCodeRow = nextRow.some((cell) => /^\d+\*\d+$/.test((cell ?? '').trim()))
    const headerRowIndex = hasCodeRow ? i + 1 : i

    return {
      kind: isMain ? 'MAIN' : isFattyAcids ? 'FATTY_ACIDS' : 'UNKNOWN',
      headerRowIndex,
      codeIdx: codeIdx !== -1 ? codeIdx : 0,
      nameIdx: nameIdx !== -1 ? nameIdx : 1,
      kcalIdx,
      kjIdx,
      proteinIdx,
      fatIdx,
      carbsTotalIdx,
      carbsAvailIdx,
      fiberIdx,
      sodiumIdx,
      potassiumIdx,
      calciumIdx,
      ironIdx,
      vitCIdx,
      satFatIdx,
      cholIdx,
      transFatIdx: -1
    }
  }

  // 2. Companion Trans fat tables (Trans.xls / Trans1.xls)
  for (let i = 0; i < maxScan; i += 1) {
    const labels = (rows[i] ?? []).map(normalizeHeader)
    const transIdx = labels.findIndex((l) => l.includes('trans'))
    if (transIdx === -1) continue

    const prevLabels = (rows[i - 1] ?? []).map(normalizeHeader)
    const satFatIdx = prevLabels.findIndex((l) => l === 'ags' || l.includes('saturad'))
    const codeRow = rows[i] ?? []
    const prevRow = rows[i - 1] ?? []
    const allHeaderCells = [...prevRow, ...codeRow].map(normalizeHeader)
    const hasAlimento = allHeaderCells.some((c) => c.includes('alimento'))

    if (hasAlimento || satFatIdx !== -1) {
      // Find column index of Nº across surrounding header rows
      let codeIdx = 0
      for (let r = Math.max(0, i - 2); r <= Math.min(rows.length - 1, i + 1); r += 1) {
        const idx = (rows[r] ?? []).findIndex((c) => /^n[°º]?$/i.test((c ?? '').trim()))
        if (idx !== -1) {
          codeIdx = idx
          break
        }
      }
      return {
        kind: 'TRANS',
        headerRowIndex: i + 1,
        codeIdx,
        nameIdx: codeIdx + 1,
        kcalIdx: -1,
        kjIdx: -1,
        proteinIdx: -1,
        fatIdx: -1,
        carbsTotalIdx: -1,
        carbsAvailIdx: -1,
        fiberIdx: -1,
        sodiumIdx: -1,
        potassiumIdx: -1,
        calciumIdx: -1,
        ironIdx: -1,
        vitCIdx: -1,
        satFatIdx,
        cholIdx: -1,
        transFatIdx: transIdx
      }
    }
  }

  return null
}

function isOfficialNumericCode(cell: string | undefined): boolean {
  return /^\d{1,5}$/.test((cell ?? '').trim())
}

export interface ParsedArgenfoodsSheet {
  kind: 'MAIN' | 'FATTY_ACIDS' | 'TRANS' | 'UNKNOWN'
  rowsRead: number
  accepted: Array<{
    item: NormalizedFoodSeedItem
    isVerified: boolean
    kcalEstimated: boolean
    coherenceDeltaKcal: number
  }>
  discarded: Array<{ reason: EtlDiscardReason; rawName: string }>
  enrichmentByCode: Map<string, Record<string, number>>
}

/**
 * Pure parser for a single Argenfoods CSV sheet (exported for direct Vitest unit tests).
 */
export function parseArgenfoodsCsvContent(csvContent: string): ParsedArgenfoodsSheet {
  const rows = parse(csvContent, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: false
  }) as string[][]

  const colMap = detectArgenfoodsColumns(rows)
  if (!colMap || colMap.kind === 'UNKNOWN') {
    return {
      kind: 'UNKNOWN',
      rowsRead: 0,
      accepted: [],
      discarded: [],
      enrichmentByCode: new Map()
    }
  }

  const accepted: ParsedArgenfoodsSheet['accepted'] = []
  const discarded: ParsedArgenfoodsSheet['discarded'] = []
  const enrichmentByCode = new Map<string, Record<string, number>>()
  let rowsRead = 0

  for (let i = colMap.headerRowIndex + 1; i < rows.length; i += 1) {
    const row = rows[i] ?? []
    const codeRaw = (row[colMap.codeIdx] ?? '').trim()
    const rawName = (row[colMap.nameIdx] ?? '').trim()

    // Skip blank rows, category subheaders (e.g. ",Cerdo,"), and footer notes (no numeric food Nº)
    if (!isOfficialNumericCode(codeRaw)) {
      continue
    }

    if (colMap.kind === 'FATTY_ACIDS' || colMap.kind === 'TRANS') {
      const patch: Record<string, number> = {}
      if (colMap.satFatIdx !== -1) {
        const val = parseArgentineNumber(row[colMap.satFatIdx])
        if (val !== null && val >= 0) patch.saturatedFatG = val
      }
      if (colMap.cholIdx !== -1) {
        const val = parseArgentineNumber(row[colMap.cholIdx])
        if (val !== null && val >= 0) patch.cholesterolMg = val
      }
      if (colMap.transFatIdx !== -1) {
        const val = parseArgentineNumber(row[colMap.transFatIdx])
        if (val !== null && val >= 0) patch.transFatG = val
      }
      if (Object.keys(patch).length > 0) {
        enrichmentByCode.set(`AF-${codeRaw}`, patch)
      }
      continue
    }

    rowsRead += 1

    // Pure fats/oils tables (e.g. Grasas.xls) omit protein and carbohydrate columns entirely (0 g)
    const proteinCell = colMap.proteinIdx !== -1 ? row[colMap.proteinIdx] : 0
    const fatCell = colMap.fatIdx !== -1 ? row[colMap.fatIdx] : 0

    let carbsCell: unknown = 0
    if (colMap.carbsTotalIdx !== -1 || colMap.carbsAvailIdx !== -1) {
      const totalRaw = colMap.carbsTotalIdx !== -1 ? row[colMap.carbsTotalIdx] : undefined
      const availRaw = colMap.carbsAvailIdx !== -1 ? row[colMap.carbsAvailIdx] : undefined
      // Prefer available carbs when total carbs cell is blank (common in Cereales/Vegetales)
      carbsCell = parseArgentineNumber(totalRaw) !== null ? totalRaw : availRaw
    }

    const transformed = transformRawFoodRecord(
      {
        officialCode: codeRaw,
        rawName,
        kcal: colMap.kcalIdx !== -1 ? row[colMap.kcalIdx] : null,
        kj: colMap.kjIdx !== -1 ? row[colMap.kjIdx] : null,
        proteinG: proteinCell,
        carbsG: carbsCell,
        fatG: fatCell,
        fiberG: colMap.fiberIdx !== -1 ? row[colMap.fiberIdx] : null,
        extra: {
          sodiumMg: colMap.sodiumIdx !== -1 ? row[colMap.sodiumIdx] : null,
          potassiumMg: colMap.potassiumIdx !== -1 ? row[colMap.potassiumIdx] : null,
          calciumMg: colMap.calciumIdx !== -1 ? row[colMap.calciumIdx] : null,
          ironMg: colMap.ironIdx !== -1 ? row[colMap.ironIdx] : null,
          vitaminCMg: colMap.vitCIdx !== -1 ? row[colMap.vitCIdx] : null,
          saturatedFatG: colMap.satFatIdx !== -1 ? row[colMap.satFatIdx] : null,
          cholesterolMg: colMap.cholIdx !== -1 ? row[colMap.cholIdx] : null
        }
      },
      'ARGENFOODS'
    )

    if (transformed.ok) {
      accepted.push({
        item: transformed.item,
        isVerified: transformed.isVerified,
        kcalEstimated: transformed.kcalEstimated,
        coherenceDeltaKcal: transformed.coherenceDeltaKcal
      })
    } else {
      discarded.push({ reason: transformed.reason, rawName: transformed.rawName })
    }
  }

  return {
    kind: colMap.kind,
    rowsRead,
    accepted,
    discarded,
    enrichmentByCode
  }
}

function richnessScore(item: NormalizedFoodSeedItem): number {
  const extraCount = Object.keys(item.extraNutrients ?? {}).length
  const fiberBonus = item.fiberPer100g !== null && item.fiberPer100g !== undefined ? 2 : 0
  return extraCount + fiberBonus
}

function normalizeFoodNameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

interface ParsedAcceptedRecord {
  item: NormalizedFoodSeedItem
  isVerified: boolean
  kcalEstimated: boolean
  coherenceDeltaKcal: number
}

function shouldReplaceDuplicate(candidate: ParsedAcceptedRecord, current: ParsedAcceptedRecord): boolean {
  if (candidate.isVerified !== current.isVerified) {
    return candidate.isVerified
  }
  const candRichness = richnessScore(candidate.item)
  const currRichness = richnessScore(current.item)
  if (candRichness !== currRichness) {
    return candRichness > currRichness
  }
  if (candidate.coherenceDeltaKcal !== current.coherenceDeltaKcal) {
    return candidate.coherenceDeltaKcal < current.coherenceDeltaKcal
  }
  return candidate.item.externalId.localeCompare(current.item.externalId, 'en', { numeric: true }) < 0
}

/**
 * Deduplicates accepted Argenfoods records that share the exact same normalized name
 * across different AF-* codes, keeping the richest / most coherent record and merging extraNutrients.
 */
export function deduplicateArgenfoodsByName(records: ParsedAcceptedRecord[]): {
  deduplicated: ParsedAcceptedRecord[]
  mergedCount: number
} {
  const byName = new Map<string, ParsedAcceptedRecord>()
  let mergedCount = 0

  for (const record of records) {
    const key = normalizeFoodNameKey(record.item.name)
    const existing = byName.get(key)
    if (!existing) {
      byName.set(key, record)
      continue
    }

    mergedCount += 1
    const replace = shouldReplaceDuplicate(record, existing)
    const winner = replace ? record : existing
    const loser = replace ? existing : record

    const mergedExtras = {
      ...(loser.item.extraNutrients ?? {}),
      ...(winner.item.extraNutrients ?? {})
    }

    byName.set(key, {
      ...winner,
      item: {
        ...winner.item,
        fiberPer100g: winner.item.fiberPer100g ?? loser.item.fiberPer100g ?? null,
        extraNutrients: Object.keys(mergedExtras).length > 0 ? mergedExtras : undefined
      }
    })
  }

  return {
    deduplicated: Array.from(byName.values()),
    mergedCount
  }
}

/**
 * Extracts and normalizes all Argenfoods UNLu files (.xls and/or .csv) from a directory.
 * Automatically converts legacy .xls spreadsheets to UTF-8 CSV via LibreOffice headless into /tmp.
 */
export async function parseArgenfoodsDirectory(dirPath: string): Promise<{
  items: NormalizedFoodSeedItem[]
  report: EtlSourceReport
}> {
  const report: EtlSourceReport = {
    source: 'ARGENFOODS',
    filesProcessed: [],
    filesSkipped: [],
    rowsRead: 0,
    acceptedCount: 0,
    verifiedCount: 0,
    unverifiedCount: 0,
    kcalEstimatedCount: 0,
    duplicateMergesCount: 0,
    discardedCount: 0,
    discardReasons: {
      MISSING_NAME: 0,
      MISSING_CORE_MACROS: 0,
      OUT_OF_BOUNDS: 0
    },
    topDiscrepancies: []
  }

  let entries: string[]
  try {
    entries = (await readdir(dirPath)).sort((a, b) => a.localeCompare(b))
  } catch {
    return { items: [], report }
  }

  const xlsFiles = entries.filter((f) => extname(f).toLowerCase() === '.xls').map((f) => join(dirPath, f))
  const directCsvFiles = entries
    .filter((f) => extname(f).toLowerCase() === '.csv')
    .map((f) => join(dirPath, f))

  const tempWorkDir = xlsFiles.length > 0 ? await mkdtemp(join(tmpdir(), 'argenfoods-etl-')) : null
  const loHomeDir = tempWorkDir ? join(tempWorkDir, 'lo-home') : null

  try {
    const csvFilesToParse = [...directCsvFiles]

    if (xlsFiles.length > 0 && tempWorkDir && loHomeDir) {
      await execFileAsync(
        'libreoffice',
        ['--headless', '--convert-to', 'csv', '--outdir', tempWorkDir, ...xlsFiles],
        {
          env: { ...process.env, HOME: loHomeDir },
          timeout: 60_000
        }
      )

      const converted = (await readdir(tempWorkDir))
        .filter((f) => f.endsWith('.csv'))
        .sort((a, b) => a.localeCompare(b))
        .map((f) => join(tempWorkDir, f))

      csvFilesToParse.push(...converted)
    }

    const byExternalId = new Map<
      string,
      {
        item: NormalizedFoodSeedItem
        isVerified: boolean
        kcalEstimated: boolean
        coherenceDeltaKcal: number
      }
    >()
    const allEnrichments = new Map<string, Record<string, number>>()

    for (const csvFile of csvFilesToParse) {
      const content = await readFile(csvFile, 'utf8')
      const parsed = parseArgenfoodsCsvContent(content)
      const label = basename(csvFile)

      if (parsed.kind === 'UNKNOWN') {
        report.filesSkipped.push({ file: label, reason: 'Unrecognized sheet layout (no INFOODS tags)' })
        continue
      }

      report.filesProcessed.push(`${label} (${parsed.kind})`)
      report.rowsRead += parsed.rowsRead

      for (const [extId, patch] of parsed.enrichmentByCode.entries()) {
        const current = allEnrichments.get(extId) ?? {}
        allEnrichments.set(extId, { ...current, ...patch })
      }

      for (const disc of parsed.discarded) {
        report.discardedCount += 1
        report.discardReasons[disc.reason] += 1
      }

      for (const entry of parsed.accepted) {
        const existing = byExternalId.get(entry.item.externalId)
        if (!existing) {
          byExternalId.set(entry.item.externalId, entry)
        } else {
          report.duplicateMergesCount += 1
          const mergedExtras = {
            ...(existing.item.extraNutrients ?? {}),
            ...(entry.item.extraNutrients ?? {})
          }
          const winner =
            richnessScore(entry.item) >= richnessScore(existing.item) ? entry : existing
          byExternalId.set(entry.item.externalId, {
            ...winner,
            item: {
              ...winner.item,
              extraNutrients: Object.keys(mergedExtras).length > 0 ? mergedExtras : undefined
            }
          })
        }
      }
    }

    // Apply fatty-acid & trans enrichments from companion tables (CarnesAG, Trans, etc.)
    for (const [extId, record] of byExternalId.entries()) {
      const enrichment = allEnrichments.get(extId)
      if (enrichment) {
        record.item.extraNutrients = {
          ...(record.item.extraNutrients ?? {}),
          ...enrichment
        }
      }
    }

    // Deduplicate records that share the exact same normalized food name across different AF-* codes
    const { deduplicated, mergedCount } = deduplicateArgenfoodsByName(
      Array.from(byExternalId.values())
    )
    report.duplicateMergesCount += mergedCount

    const items: NormalizedFoodSeedItem[] = []
    const discrepancies: EtlDiscrepancySample[] = []

    for (const record of deduplicated) {
      items.push(record.item)
      report.acceptedCount += 1
      if (record.isVerified) report.verifiedCount += 1
      else {
        report.unverifiedCount += 1
        discrepancies.push({
          externalId: record.item.externalId,
          name: record.item.name,
          kcal: record.item.kcalPer100g,
          proteinG: record.item.proteinPer100g,
          carbsG: record.item.carbsPer100g,
          fatG: record.item.fatPer100g,
          deltaKcal: record.coherenceDeltaKcal
        })
      }
      if (record.kcalEstimated) report.kcalEstimatedCount += 1
    }

    items.sort((a, b) => a.name.localeCompare(b.name, 'es'))
    report.topDiscrepancies = discrepancies
      .sort((a, b) => b.deltaKcal - a.deltaKcal)
      .slice(0, 10)

    return { items, report }
  } finally {
    if (tempWorkDir) {
      await rm(tempWorkDir, { recursive: true, force: true })
    }
  }
}
