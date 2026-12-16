import { describe, expect, it } from 'vitest'
import {
  buildSpanishTsQuery,
  buildTokenizedFoodSearchSql,
  normalizeSearchText,
  tokenizeSearchQuery
} from '../food-search'

describe('server/utils/food-search', () => {
  it('normalizes accents, punctuation, and case', () => {
    expect(normalizeSearchText('  Pasta de Maní, 100% Natural! ')).toBe('pasta de mani 100 natural')
    expect(normalizeSearchText('Atún al natural')).toBe('atun al natural')
  })

  it('tokenizes Spanish queries and removes stopwords', () => {
    expect(tokenizeSearchQuery('pasta de maní')).toEqual(['pasta', 'mani'])
    expect(tokenizeSearchQuery('pechuga de pollo sin piel')).toEqual(['pechuga', 'pollo', 'piel'])
    expect(tokenizeSearchQuery('arroz blanco crudo')).toEqual(['arroz', 'blanco', 'crudo'])
    expect(tokenizeSearchQuery('atún al natural en agua')).toEqual(['atun', 'natural', 'agua'])
  })

  it('deduplicates repeated tokens and keeps stopword-only input non-empty', () => {
    expect(tokenizeSearchQuery('pollo pollo')).toEqual(['pollo'])
    expect(tokenizeSearchQuery('de la')).toEqual(['de', 'la'])
    expect(tokenizeSearchQuery('   ')).toEqual([])
  })

  it('builds Spanish tsquery keeping short words exact and longer words prefix-enabled', () => {
    expect(buildSpanishTsQuery(['pan'])).toBe('pan')
    expect(buildSpanishTsQuery(['pasta', 'mani'])).toBe('pasta:* & mani:*')
    expect(buildSpanishTsQuery(['pan', 'lactal'])).toBe('pan & lactal:*')
  })

  it('generates parameterized SQL preserving source hierarchy and short-word boundaries', () => {
    const panSql = buildTokenizedFoodSearchSql('pan', 'f', 1)
    expect(panSql).not.toBeNull()
    expect(panSql!.whereClause).toContain('\\M')
    expect(panSql!.whereClause).not.toContain('strict_word_similarity')
    expect(panSql!.rankScoreExpr).toContain("WHEN f.source = 'EVERYDAY' THEN 0.28")
    expect(panSql!.rankScoreExpr).toContain("WHEN f.source = 'ARGENFOODS' THEN 0.25")

    const polloSql = buildTokenizedFoodSearchSql('arroz blanco crudo', '', 3)
    expect(polloSql).not.toBeNull()
    // params: normalizedPhrase, joinedTokens, tsQuery, arroz, blanco, crudo
    expect(polloSql!.params).toEqual([
      'arroz blanco crudo',
      'arroz blanco crudo',
      'arroz:* & blanco:* & crudo:*',
      'arroz',
      'blanco',
      'crudo'
    ])
    expect(polloSql!.whereClause).toContain('strict_word_similarity')
  })
})
