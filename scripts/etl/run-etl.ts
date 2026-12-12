import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  type EtlSourceReport,
  parseArgenfoodsDirectory
} from './parsers/argenfoods.parser'
import { parseEnnys2Directories } from './parsers/ennys2.parser'

function printReport(report: EtlSourceReport, dryRun: boolean) {
  console.log(`\n=== ETL QA Report: ${report.source}${dryRun ? ' (DRY-RUN)' : ''} ===`)
  console.log(`Files processed (${report.filesProcessed.length}): ${report.filesProcessed.join(', ') || 'none'}`)
  if (report.filesSkipped.length > 0) {
    console.log('Files skipped:')
    for (const skipped of report.filesSkipped) {
      console.log(`  - ${skipped.file}: ${skipped.reason}`)
    }
  }
  console.log(`Rows read:             ${report.rowsRead}`)
  console.log(`Accepted total:        ${report.acceptedCount}`)
  console.log(`  - Verified (4/4/9):  ${report.verifiedCount}`)
  console.log(`  - Unverified:        ${report.unverifiedCount}`)
  console.log(`  - kcalEstimated:     ${report.kcalEstimatedCount}`)
  console.log(`Duplicate merges:      ${report.duplicateMergesCount}`)
  console.log(`Discarded total:       ${report.discardedCount}`)
  if (report.discardedCount > 0) {
    console.log(`  - MISSING_NAME:        ${report.discardReasons.MISSING_NAME}`)
    console.log(`  - MISSING_CORE_MACROS: ${report.discardReasons.MISSING_CORE_MACROS}`)
    console.log(`  - OUT_OF_BOUNDS:       ${report.discardReasons.OUT_OF_BOUNDS}`)
  }
  if (report.topDiscrepancies.length > 0) {
    console.log('Top caloric discrepancies (is_verified = false):')
    for (const sample of report.topDiscrepancies.slice(0, 5)) {
      console.log(
        `  - [${sample.externalId}] ${sample.name}: ${sample.kcal} kcal (P:${sample.proteinG} C:${sample.carbsG} G:${sample.fatG}, Δ=${sample.deltaKcal} kcal)`
      )
    }
  }
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')

  const sourceFlagIdx = args.indexOf('--source')
  const sourceArg =
    sourceFlagIdx !== -1 && args[sourceFlagIdx + 1]
      ? args[sourceFlagIdx + 1]!.toLowerCase()
      : 'all'

  if (!['all', 'argenfoods', 'ennys2'].includes(sourceArg)) {
    throw new Error('Invalid --source value. Use: argenfoods, ennys2, or all')
  }

  const root = process.cwd()

  if (sourceArg === 'all' || sourceArg === 'argenfoods') {
    const argenfoodsDir = resolve(root, 'scripts/etl/raw/argenfoods')
    const { items, report } = await parseArgenfoodsDirectory(argenfoodsDir)
    printReport(report, dryRun)

    if (!dryRun && items.length > 0) {
      const outputPath = resolve(root, 'scripts/seed/data/argenfoods.json')
      await writeFile(outputPath, `${JSON.stringify(items, null, 2)}\n`, 'utf8')
      console.log(`[write] Saved ${items.length} normalized items to scripts/seed/data/argenfoods.json`)
    }
  }

  if (sourceArg === 'all' || sourceArg === 'ennys2') {
    const ennysDirs = [
      resolve(root, 'scripts/etl/raw/ennys2'),
      resolve(root, 'scripts/etl/raw/base_nutrientes_ENNyS')
    ]
    const { items, report } = await parseEnnys2Directories(ennysDirs)
    printReport(report, dryRun)

    if (!dryRun && items.length > 0) {
      const outputPath = resolve(root, 'scripts/seed/data/ennys2.json')
      await writeFile(outputPath, `${JSON.stringify(items, null, 2)}\n`, 'utf8')
      console.log(`[write] Saved ${items.length} normalized items to scripts/seed/data/ennys2.json`)
    }
  }
}

main().catch((error) => {
  console.error('ETL failed:', error)
  process.exit(1)
})
