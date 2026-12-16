export const SPANISH_STOPWORDS: ReadonlySet<string> = new Set([
  'de',
  'del',
  'con',
  'sin',
  'en',
  'al',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'y',
  'o',
  'a',
  'por',
  'para'
])

/**
 * Strips accents, lowercases, and normalizes whitespace.
 */
export function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Splits a search query into deduplicated alphanumeric tokens, filtering Spanish stopwords.
 * Falls back to keeping original tokens if every token was a stopword (e.g. "el").
 */
export function tokenizeSearchQuery(raw: string): string[] {
  const normalized = normalizeSearchText(raw)
  if (!normalized) return []

  const allTokens = normalized.split(/\s+/).filter((token) => token.length > 0)
  if (allTokens.length === 0) return []

  const filtered = allTokens.filter((token) => !SPANISH_STOPWORDS.has(token))
  const effective = filtered.length > 0 ? filtered : allTokens

  const seen = new Set<string>()
  const unique: string[] = []
  for (const token of effective) {
    if (!seen.has(token)) {
      seen.add(token)
      unique.push(token)
    }
  }
  return unique.slice(0, 8)
}

/**
 * Builds a PostgreSQL to_tsquery('spanish', ...) string combining all tokens with AND.
 * Short tokens (<= 3 chars) use exact lexeme matching to avoid false prefix matches
 * (e.g., "pan" matching "panceta"), while longer tokens allow prefix matching.
 */
export function buildSpanishTsQuery(tokens: string[]): string {
  return tokens
    .map((token) => (token.length <= 3 ? token : `${token}:*`))
    .join(' & ')
}

export interface TokenizedSearchSql {
  whereClause: string
  rankScoreExpr: string
  exactPrefixExpr: string
  params: string[]
}

/**
 * Builds parameterized SQL clauses for tokenized accent-insensitive Spanish food search.
 * Combines Spanish FTS, word-boundary token matching, and strict_word_similarity / word_similarity
 * to allow out-of-order multi-word queries while rejecting substring false positives
 * (e.g. "pollo" -> "pimpollo", "pan" -> "panceta").
 */
export function buildTokenizedFoodSearchSql(
  rawQuery: string,
  tableAlias = '',
  startParamIndex = 1
): TokenizedSearchSql | null {
  const tokens = tokenizeSearchQuery(rawQuery)
  if (tokens.length === 0) return null

  const col = (name: string) => (tableAlias ? `${tableAlias}.${name}` : name)
  const haystackExpr = `immutable_unaccent(${col('name')} || ' ' || COALESCE(${col('brand')}, ''))`
  const nameUnaccentExpr = `immutable_unaccent(${col('name')})`
  const ftsVectorExpr = `to_tsvector('spanish', ${haystackExpr})`

  const params: string[] = []
  let idx = startParamIndex

  const addParam = (value: string): string => {
    params.push(value)
    const ref = `$${idx}`
    idx += 1
    return ref
  }

  const normalizedPhraseRef = addParam(normalizeSearchText(rawQuery))
  const joinedTokensRef = addParam(tokens.join(' '))
  const tsQueryRef = addParam(buildSpanishTsQuery(tokens))

  const tokenConditions: string[] = []
  for (const token of tokens) {
    const tokenRef = addParam(token)
    if (token.length <= 2) {
      // Very short typing prefixes (1-2 chars): exact word or start of food name
      tokenConditions.push(
        `(${haystackExpr} ~* ('\\m' || ${tokenRef} || '\\M') OR ${nameUnaccentExpr} ILIKE ${tokenRef} || '%')`
      )
    } else if (token.length === 3) {
      // Short words (e.g. "pan", "sal", "ajo"): exact word boundary or exact Spanish lexeme
      // Prevents "pan" from matching "panceta" or "empanada"
      tokenConditions.push(
        `(${haystackExpr} ~* ('\\m' || ${tokenRef} || '\\M') OR ${ftsVectorExpr} @@ to_tsquery('spanish', ${tokenRef}))`
      )
    } else {
      // Longer words: word-start boundary, Spanish stem prefix FTS, or typo-tolerant strict_word_similarity
      // Prevents "pollo" from matching "pimpollo" (strict_word_similarity = 0.50 < 0.58)
      tokenConditions.push(
        `(${haystackExpr} ~* ('\\m' || ${tokenRef}) OR ${ftsVectorExpr} @@ to_tsquery('spanish', ${tokenRef} || ':*') OR strict_word_similarity(${tokenRef}, ${haystackExpr}) >= 0.58)`
      )
    }
  }

  const allTokensMatch = tokenConditions.join(' AND ')

  // Allow whole-query FTS match as an additional clean path, and require all tokens to match
  const whereClause = `((${allTokensMatch}) OR (${ftsVectorExpr} @@ to_tsquery('spanish', ${tsQueryRef})))`

  const exactPrefixExpr = `(${nameUnaccentExpr} ILIKE ${normalizedPhraseRef} || '%')`

  const rankScoreExpr = `(
    ts_rank_cd(${ftsVectorExpr}, to_tsquery('spanish', ${tsQueryRef})) * 0.45
    + GREATEST(
        word_similarity(${joinedTokensRef}, ${nameUnaccentExpr}),
        strict_word_similarity(${joinedTokensRef}, ${nameUnaccentExpr})
      ) * 0.55
    + CASE
        WHEN ${col('is_recipe')} = TRUE OR ${col('source')} = 'CUSTOM' THEN 0.35
        WHEN ${col('source')} = 'EVERYDAY' THEN 0.28
        WHEN ${col('source')} = 'ARGENFOODS' THEN 0.25
        WHEN ${col('source')} = 'ENNYS2' THEN 0.20
        WHEN ${col('source')} = 'OFF' THEN 0.10
        WHEN ${col('source')} = 'FATSECRET' THEN 0.08
        ELSE 0.00
      END
    + CASE WHEN ${col('is_verified')} = TRUE THEN 0.05 ELSE 0.00 END
  )`

  return {
    whereClause,
    rankScoreExpr,
    exactPrefixExpr,
    params
  }
}
