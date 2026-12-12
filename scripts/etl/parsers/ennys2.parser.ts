import { readdir, readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { parse } from 'csv-parse/sync'
import type { NormalizedFoodSeedItem } from '../../../domain/types'
import { transformRawFoodRecord } from '../lib/cleaners'
import type { EtlDiscrepancySample, EtlSourceReport } from './argenfoods.parser'

function normalizeColumnKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

function pickColumn(headers: string[], patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const found = headers.find((h) => pattern.test(h))
    if (found) return found
  }
  return null
}

function detectDelimiter(csvSample: string): ',' | ';' {
  const firstLine = csvSample.split(/\r?\n/, 1)[0] ?? ''
  const semicolons = (firstLine.match(/;/g) ?? []).length
  const commas = (firstLine.match(/,/g) ?? []).length
  return semicolons > commas ? ';' : ','
}

export interface ParsedEnnysCsvResult {
  skippedReason?: string
  rowsRead: number
  accepted: Array<{
    item: NormalizedFoodSeedItem
    isVerified: boolean
    kcalEstimated: boolean
    coherenceDeltaKcal: number
  }>
  discarded: Array<{ reason: 'MISSING_NAME' | 'MISSING_CORE_MACROS' | 'OUT_OF_BOUNDS'; rawName: string }>
}

/**
 * Pure parser for food-level ENNyS 2 composition CSV files.
 * Explicitly guards against per-person 24h recall files (e.g. Base_Nutrientes.csv).
 */
export function parseEnnys2CsvContent(csvContent: string): ParsedEnnysCsvResult {
  const delimiter = detectDelimiter(csvContent)
  const records = parse(csvContent, {
    bom: true,
    columns: (headers: string[]) => headers.map(normalizeColumnKey),
    delimiter,
    relax_column_count: true,
    skip_empty_lines: true
  }) as Array<Record<string, string>>

  if (records.length === 0) {
    return { skippedReason: 'Empty CSV file', rowsRead: 0, accepted: [], discarded: [] }
  }

  const headers = Object.keys(records[0] ?? {})

  // Detect ENNyS 2 per-person aggregated dietary recall file (Base_Nutrientes.csv)
  const isPerPersonRecall =
    headers.includes('informe_id') &&
    headers.includes('miembro_id') &&
    headers.includes('tot_energia_kcal')
  if (isPerPersonRecall) {
    return {
      skippedReason:
        'Detected per-person 24h survey totals (Base_Nutrientes.csv: informe_id/miembro_id without food names). Needs food-level composition table.',
      rowsRead: 0,
      accepted: [],
      discarded: []
    }
  }

  const nameCol = pickColumn(headers, [
    /^(alimento|nombre_alimento|nombre|descripcion|descripcion_alimento|food_name)$/,
    /(alimento|descripcion|nombre)/
  ])
  if (!nameCol) {
    return {
      skippedReason: 'No food name column found in CSV headers',
      rowsRead: 0,
      accepted: [],
      discarded: []
    }
  }

  const codeCol = pickColumn(headers, [/^(codigo|cod_alimento|codigo_alimento|id_alimento|id|nro)$/])
  const kcalCol = pickColumn(headers, [/energia_?kcal/, /^kcal$/, /calorias/])
  const kjCol = pickColumn(headers, [/energia_?kj/, /^kj$/])
  const proteinCol = pickColumn(headers, [/proteina/])
  const carbsCol = pickColumn(headers, [/carbohidrato.*total/, /^cho_?totales$/, /hidratos/, /carbohidrato/, /cho_?disponibles/])
  const fatCol = pickColumn(headers, [/grasas?_?total/, /lipido/, /^grasas?$/])
  const fiberCol = pickColumn(headers, [/fibra/])

  const sodiumCol = pickColumn(headers, [/sodio/])
  const calciumCol = pickColumn(headers, [/calcio/])
  const ironCol = pickColumn(headers, [/hierro/])
  const potassiumCol = pickColumn(headers, [/potasio/])
  const vitCCol = pickColumn(headers, [/vitamina_?c/, /^vit_?c$/])
  const satFatCol = pickColumn(headers, [/grasa.*saturada/, /^ags$/])
  const sugarsCol = pickColumn(headers, [/azucar.*total/, /^azucares?$/])
  const cholCol = pickColumn(headers, [/colesterol/])
  const transCol = pickColumn(headers, [/trans/, /^agtr$/])

  const accepted: ParsedEnnysCsvResult['accepted'] = []
  const discarded: ParsedEnnysCsvResult['discarded'] = []

  for (const row of records) {
    const transformed = transformRawFoodRecord(
      {
        officialCode: codeCol ? row[codeCol] : null,
        rawName: row[nameCol] ?? '',
        kcal: kcalCol ? row[kcalCol] : null,
        kj: kjCol ? row[kjCol] : null,
        proteinG: proteinCol ? row[proteinCol] : null,
        carbsG: carbsCol ? row[carbsCol] : null,
        fatG: fatCol ? row[fatCol] : null,
        fiberG: fiberCol ? row[fiberCol] : null,
        extra: {
          sodiumMg: sodiumCol ? row[sodiumCol] : null,
          calciumMg: calciumCol ? row[calciumCol] : null,
          ironMg: ironCol ? row[ironCol] : null,
          potassiumMg: potassiumCol ? row[potassiumCol] : null,
          vitaminCMg: vitCCol ? row[vitCCol] : null,
          saturatedFatG: satFatCol ? row[satFatCol] : null,
          sugarsG: sugarsCol ? row[sugarsCol] : null,
          cholesterolMg: cholCol ? row[cholCol] : null,
          transFatG: transCol ? row[transCol] : null
        }
      },
      'ENNYS2'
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
    rowsRead: records.length,
    accepted,
    discarded
  }
}

export async function parseEnnys2Directories(dirPaths: string[]): Promise<{
  items: NormalizedFoodSeedItem[]
  report: EtlSourceReport
}> {
  const report: EtlSourceReport = {
    source: 'ENNYS2',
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

  const byExternalId = new Map<
    string,
    {
      item: NormalizedFoodSeedItem
      isVerified: boolean
      kcalEstimated: boolean
      coherenceDeltaKcal: number
    }
  >()

  for (const dirPath of dirPaths) {
    let entries: string[]
    try {
      entries = (await readdir(dirPath)).sort((a, b) => a.localeCompare(b))
    } catch {
      continue
    }

    const csvFiles = entries
      .filter((f) => extname(f).toLowerCase() === '.csv')
      .map((f) => join(dirPath, f))

    for (const csvFile of csvFiles) {
      const content = await readFile(csvFile, 'utf8')
      const parsed = parseEnnys2CsvContent(content)
      const label = basename(csvFile)

      if (parsed.skippedReason) {
        report.filesSkipped.push({ file: label, reason: parsed.skippedReason })
        continue
      }

      report.filesProcessed.push(label)
      report.rowsRead += parsed.rowsRead

      for (const disc of parsed.discarded) {
        report.discardedCount += 1
        report.discardReasons[disc.reason] += 1
      }

      for (const entry of parsed.accepted) {
        if (byExternalId.has(entry.item.externalId)) {
          report.duplicateMergesCount += 1
        }
        byExternalId.set(entry.item.externalId, entry)
      }
    }
  }

  const items: NormalizedFoodSeedItem[] = []
  const discrepancies: EtlDiscrepancySample[] = []

  for (const record of byExternalId.values()) {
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
  report.topDiscrepancies = discrepancies.sort((a, b) => b.deltaKcal - a.deltaKcal).slice(0, 10)

  return { items, report }
}
