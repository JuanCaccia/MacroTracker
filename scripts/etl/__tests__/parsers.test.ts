import { describe, expect, it } from 'vitest'
import { deduplicateArgenfoodsByName, parseArgenfoodsCsvContent } from '../parsers/argenfoods.parser'
import { parseEnnys2CsvContent } from '../parsers/ennys2.parser'

describe('scripts/etl/parsers', () => {
  it('parses an Argenfoods main CSV sheet using INFOODS tags and handles "..." carbs in meats', () => {
    const fixture = [
      ',,,,Universidad Nacional de Luján,,,,,,,',
      ',CARNES Y DERIVADOS,,,,,,,,,,',
      ',,,Por 100 gramos de porción comestible,,,,,,,,',
      ' Nº,Alimento,Género,,Energía (kj),Energía (Kcal),Agua (g),Proteínas (g),Grasa Total (g),Carbohidratos totales (g),Sodio (mg),Hierro (mg)',
      ',,,,<ENERC>,<ENERC>,<WATER>,<PROTCNT>,<FAT>,<CHOCDF>,<NA>,<FE>',
      ',,,,26*1,2*1,1*1,3*1,4*1,6*1,13*1,17*1',
      ',Pollo,,,,,,,,,,',
      '223,"Pollo, asado al horno",,,"678,3",162,"64,4","28,4","5,4",...,129,"3,34"',
      '224,"Pollo, incompleto",,,"1004",240,"80","",1,0,10,1'
    ].join('\n')

    const parsed = parseArgenfoodsCsvContent(fixture)
    expect(parsed.kind).toBe('MAIN')
    expect(parsed.rowsRead).toBe(2)
    expect(parsed.accepted).toHaveLength(1)
    expect(parsed.discarded).toHaveLength(1)
    expect(parsed.discarded[0]?.reason).toBe('MISSING_CORE_MACROS')

    expect(parsed.accepted[0]?.item).toMatchObject({
      externalId: 'AF-223',
      name: 'Pollo, asado al horno',
      source: 'ARGENFOODS',
      kcalPer100g: 162,
      proteinPer100g: 28.4,
      carbsPer100g: 0,
      fatPer100g: 5.4,
      extraNutrients: {
        sodiumMg: 129,
        ironMg: 3.34
      }
    })
  })

  it('parses pure fat tables (Grasas.xls) where protein and carbs columns are omitted', () => {
    const fixture = [
      ',GRASAS Y ACEITES,,,,,,,',
      ' Nº,Alimento,Género,,Energía (kj),Energía (Kcal),Agua (g),Grasa Total (g),A-G saturados (g)',
      ',,,,<ENERC>,<ENERC>,<WATER>,<FAT>,<FASAT>',
      '148,"Aceite mezcla girasol y oliva",,,"3768,3",900,...,100,12'
    ].join('\n')

    const parsed = parseArgenfoodsCsvContent(fixture)
    expect(parsed.kind).toBe('MAIN')
    expect(parsed.accepted).toHaveLength(1)
    expect(parsed.accepted[0]?.item).toMatchObject({
      externalId: 'AF-148',
      kcalPer100g: 900,
      proteinPer100g: 0,
      carbsPer100g: 0,
      fatPer100g: 100,
      extraNutrients: {
        saturatedFatG: 12
      }
    })
  })

  it('extracts fatty-acid enrichments from Argenfoods companion tables (CarnesAG)', () => {
    const fixture = [
      ',CARNES Y DERIVADOS,,,,,',
      ' Nº,Alimento,Género,,Grasa Total (g),A-G saturados (g),Colesterol (mg)',
      ',,,,<FAT>,<FASAT>,<CHOLE>',
      '223,"Pollo, asado al horno",,,"5,4","1,5",85'
    ].join('\n')

    const parsed = parseArgenfoodsCsvContent(fixture)
    expect(parsed.kind).toBe('FATTY_ACIDS')
    expect(parsed.enrichmentByCode.get('AF-223')).toEqual({
      saturatedFatG: 1.5,
      cholesterolMg: 85
    })
  })

  it('safely skips per-person ENNyS 2 recall files (Base_Nutrientes.csv) and parses food-level CSVs', () => {
    const recallCsv = [
      'informe_id,miembro_id,clave,tot_energia_kcal,tot_proteinas',
      '1,99,447/25,3586.6,107.5'
    ].join('\n')

    const skipped = parseEnnys2CsvContent(recallCsv)
    expect(skipped.skippedReason).toMatch(/per-person 24h survey totals/i)
    expect(skipped.accepted).toHaveLength(0)

    const foodCsv = [
      'codigo;alimento;energia_kcal;proteinas;carbohidratos_totales;grasas_totales;fibra;sodio',
      '101;EMPANADA DE CARNE AL HORNO;245;11,2;26,5;10,4;1,8;420'
    ].join('\n')

    const parsed = parseEnnys2CsvContent(foodCsv)
    expect(parsed.skippedReason).toBeUndefined()
    expect(parsed.accepted).toHaveLength(1)
    expect(parsed.accepted[0]?.item).toMatchObject({
      externalId: 'EN2-101',
      name: 'Empanada de carne al horno',
      source: 'ENNYS2',
      kcalPer100g: 245,
      proteinPer100g: 11.2,
      carbsPer100g: 26.5,
      fatPer100g: 10.4,
      fiberPer100g: 1.8,
      extraNutrients: {
        sodiumMg: 420
      }
    })
  })

  it('deduplicates Argenfoods entries sharing the same normalized name across different AF-* codes', () => {
    const { deduplicated, mergedCount } = deduplicateArgenfoodsByName([
      {
        item: {
          externalId: 'AF-3',
          name: 'Avena, grano, arrollada, cruda',
          source: 'ARGENFOODS',
          kcalPer100g: 383,
          proteinPer100g: 15.6,
          carbsPer100g: 62.5,
          fatPer100g: 7.8,
          fiberPer100g: null,
          extraNutrients: { sodiumMg: 10 }
        },
        isVerified: true,
        kcalEstimated: false,
        coherenceDeltaKcal: 0.4
      },
      {
        item: {
          externalId: 'AF-4',
          name: 'Avena, grano, arrollada, cruda',
          source: 'ARGENFOODS',
          kcalPer100g: 343,
          proteinPer100g: 12.8,
          carbsPer100g: 56.9,
          fatPer100g: 7.1,
          fiberPer100g: 9.5,
          extraNutrients: { ironMg: 4.2 }
        },
        isVerified: true,
        kcalEstimated: false,
        coherenceDeltaKcal: 0.3
      }
    ])

    expect(mergedCount).toBe(1)
    expect(deduplicated).toHaveLength(1)
    expect(deduplicated[0]?.item.externalId).toBe('AF-4')
    expect(deduplicated[0]?.item.extraNutrients).toEqual({
      sodiumMg: 10,
      ironMg: 4.2
    })
  })
})
