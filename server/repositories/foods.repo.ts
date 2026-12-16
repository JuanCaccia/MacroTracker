import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import {
  calculateRecipeMacros,
  checkCaloricCoherence,
  normalizeToPer100g,
  roundTo
} from '../../domain/nutrition'
import type { FoodServingInput, FoodSource } from '../../domain/types'
import { query, withTransaction } from '../utils/db'
import { buildTokenizedFoodSearchSql } from '../utils/food-search'
import type {
  CreateCustomFoodInput,
  FoodItemDTO,
  FoodServingDTO,
  NormalizedFoodCandidate,
  RecentFoodItemDTO,
  RecipeDetailDTO,
  RecipeIngredientDTO,
  SaveRecipeInput,
  UpdateCustomFoodInput
} from '../utils/food-types'
import { badRequest, conflict, notFound } from '../utils/validation'

interface FoodRow {
  id: string
  name: string
  brand: string | null
  barcode: string | null
  source: FoodSource
  external_id: string | null
  is_recipe: boolean
  is_verified: boolean
  yield_weight_g: string | null
  kcal_per_100g: string
  protein_per_100g: string
  carbs_per_100g: string
  fat_per_100g: string
  fiber_per_100g: string | null
  extra_nutrients: Record<string, number | string | null> | null
  created_at: Date | string
}

interface ServingRow {
  id: string
  food_id: string
  label: string
  grams: string
}

interface RecentFoodRow extends FoodRow {
  usage_count: string
  last_logged_at: Date | string
  last_quantity_g: string
}

interface RecipeIngredientRow {
  ingredient_food_id: string
  grams: string
  name: string
  brand: string | null
  kcal_per_100g: string
  protein_per_100g: string
  carbs_per_100g: string
  fat_per_100g: string
  fiber_per_100g: string | null
}

function mapServingRow(row: ServingRow): FoodServingDTO {
  return {
    id: row.id,
    foodId: row.food_id,
    label: row.label,
    grams: Number(row.grams)
  }
}

function mapFoodRow(row: FoodRow, servings: FoodServingDTO[] = []): FoodItemDTO {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    barcode: row.barcode,
    source: row.source,
    externalId: row.external_id,
    isRecipe: row.is_recipe,
    isVerified: row.is_verified,
    yieldWeightG: row.yield_weight_g !== null ? Number(row.yield_weight_g) : null,
    kcalPer100g: Number(row.kcal_per_100g),
    proteinPer100g: Number(row.protein_per_100g),
    carbsPer100g: Number(row.carbs_per_100g),
    fatPer100g: Number(row.fat_per_100g),
    fiberPer100g: row.fiber_per_100g !== null ? Number(row.fiber_per_100g) : null,
    extraNutrients: row.extra_nutrients ?? {},
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    servings
  }
}

async function fetchServingsByFoodIds(
  foodIds: string[],
  client?: PoolClient
): Promise<Map<string, FoodServingDTO[]>> {
  const grouped = new Map<string, FoodServingDTO[]>()
  if (foodIds.length === 0) return grouped

  const sql = `
    SELECT id, food_id, label, grams
    FROM food_servings
    WHERE food_id = ANY($1::uuid[])
    ORDER BY grams ASC, label ASC
  `
  const res = client
    ? await client.query<ServingRow>(sql, [foodIds])
    : await query<ServingRow>(sql, [foodIds])

  for (const row of res.rows) {
    const list = grouped.get(row.food_id) ?? []
    list.push(mapServingRow(row))
    grouped.set(row.food_id, list)
  }

  return grouped
}

async function hydrateFoods(rows: FoodRow[], client?: PoolClient): Promise<FoodItemDTO[]> {
  if (rows.length === 0) return []
  const servingsMap = await fetchServingsByFoodIds(
    rows.map((r) => r.id),
    client
  )
  return rows.map((row) => mapFoodRow(row, servingsMap.get(row.id) ?? []))
}

async function replaceFoodServings(
  client: PoolClient,
  foodId: string,
  servings: FoodServingInput[]
): Promise<void> {
  await client.query('DELETE FROM food_servings WHERE food_id = $1', [foodId])
  for (const serving of servings) {
    await client.query(
      `
        INSERT INTO food_servings (id, food_id, label, grams)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (food_id, label)
        DO UPDATE SET grams = EXCLUDED.grams
      `,
      [randomUUID(), foodId, serving.label.trim(), roundTo(serving.grams, 2)]
    )
  }
}

function isPgErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === code
  )
}

export async function searchLocalFoods(
  searchText: string,
  options: { limit?: number; excludeRecipes?: boolean } = {}
): Promise<FoodItemDTO[]> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50)
  const trimmed = searchText.trim()
  const excludeRecipes = Boolean(options.excludeRecipes)

  if (!trimmed) {
    const res = await query<FoodRow>(
      `
        SELECT *
        FROM foods
        WHERE ($1::boolean = FALSE OR is_recipe = FALSE)
        ORDER BY
          CASE
            WHEN is_recipe = TRUE OR source = 'CUSTOM' THEN 1
            WHEN source = 'EVERYDAY' THEN 2
            WHEN source = 'ARGENFOODS' THEN 3
            WHEN source = 'ENNYS2' THEN 4
            WHEN source = 'OFF' THEN 5
            WHEN source = 'FATSECRET' THEN 6
            ELSE 7
          END ASC,
          is_verified DESC,
          name ASC
        LIMIT $2
      `,
      [excludeRecipes, limit]
    )
    return hydrateFoods(res.rows)
  }

  const searchSql = buildTokenizedFoodSearchSql(trimmed, '', 3)
  if (!searchSql) {
    return []
  }

  const res = await query<FoodRow>(
    `
      SELECT *
      FROM foods
      WHERE ($1::boolean = FALSE OR is_recipe = FALSE)
        AND ${searchSql.whereClause}
      ORDER BY
        ${searchSql.exactPrefixExpr} DESC,
        ${searchSql.rankScoreExpr} DESC,
        LENGTH(name) ASC,
        name ASC
      LIMIT $2
    `,
    [excludeRecipes, limit, ...searchSql.params]
  )

  return hydrateFoods(res.rows)
}

export async function listCustomFoodsAndRecipes(options: {
  type?: 'all' | 'custom' | 'recipe'
  search?: string
  limit?: number
} = {}): Promise<FoodItemDTO[]> {
  const type = options.type ?? 'all'
  const search = options.search?.trim() ?? ''
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200)

  const conditions: string[] = []
  const params: unknown[] = []

  if (type === 'recipe') {
    conditions.push('is_recipe = TRUE')
  } else if (type === 'custom') {
    conditions.push("source = 'CUSTOM' AND is_recipe = FALSE")
  } else {
    conditions.push("(source = 'CUSTOM' OR is_recipe = TRUE)")
  }

  if (search) {
    const searchSql = buildTokenizedFoodSearchSql(search, '', params.length + 1)
    if (searchSql) {
      params.push(...searchSql.params)
      conditions.push(searchSql.whereClause)
    }
  }

  params.push(limit)
  const limitIdx = params.length

  const res = await query<FoodRow>(
    `
      SELECT *
      FROM foods
      WHERE ${conditions.join(' AND ')}
      ORDER BY is_recipe DESC, created_at DESC, name ASC
      LIMIT $${limitIdx}
    `,
    params
  )

  return hydrateFoods(res.rows)
}

export async function findFoodById(id: string): Promise<FoodItemDTO | null> {
  const res = await query<FoodRow>('SELECT * FROM foods WHERE id = $1', [id])
  const row = res.rows[0]
  if (!row) return null
  const [hydrated] = await hydrateFoods([row])
  return hydrated ?? null
}

export async function findFoodByBarcode(barcode: string): Promise<FoodItemDTO | null> {
  const res = await query<FoodRow>('SELECT * FROM foods WHERE barcode = $1', [barcode])
  const row = res.rows[0]
  if (!row) return null
  const [hydrated] = await hydrateFoods([row])
  return hydrated ?? null
}

export async function findFoodByBarcodeVariants(barcodes: string[]): Promise<FoodItemDTO | null> {
  if (barcodes.length === 0) return null
  const res = await query<FoodRow>(
    `
      SELECT *
      FROM foods
      WHERE barcode = ANY($1::varchar[])
      ORDER BY array_position($1::varchar[], barcode) ASC
      LIMIT 1
    `,
    [barcodes]
  )
  const row = res.rows[0]
  if (!row) return null
  const [hydrated] = await hydrateFoods([row])
  return hydrated ?? null
}

export async function listRecentAndFrequentFoods(limit = 20): Promise<RecentFoodItemDTO[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 50)
  const res = await query<RecentFoodRow>(
    `
      WITH stats AS (
        SELECT
          food_id,
          COUNT(*)::text AS usage_count,
          MAX(logged_at) AS last_logged_at
        FROM food_logs
        WHERE food_id IS NOT NULL
        GROUP BY food_id
      ),
      latest_qty AS (
        SELECT DISTINCT ON (food_id)
          food_id,
          quantity_g AS last_quantity_g
        FROM food_logs
        WHERE food_id IS NOT NULL
        ORDER BY food_id, logged_at DESC
      )
      SELECT
        f.*,
        s.usage_count,
        s.last_logged_at,
        lq.last_quantity_g
      FROM stats s
      INNER JOIN foods f ON f.id = s.food_id
      INNER JOIN latest_qty lq ON lq.food_id = s.food_id
      ORDER BY s.last_logged_at DESC, s.usage_count::int DESC
      LIMIT $1
    `,
    [safeLimit]
  )

  if (res.rows.length === 0) return []
  const servingsMap = await fetchServingsByFoodIds(res.rows.map((r) => r.id))

  return res.rows.map((row) => ({
    ...mapFoodRow(row, servingsMap.get(row.id) ?? []),
    usageCount: Number(row.usage_count),
    lastLoggedAt:
      row.last_logged_at instanceof Date
        ? row.last_logged_at.toISOString()
        : String(row.last_logged_at),
    lastQuantityG: Number(row.last_quantity_g)
  }))
}

export async function upsertCachedExternalFood(
  candidate: NormalizedFoodCandidate
): Promise<FoodItemDTO> {
  return withTransaction(async (client) => {
    let existingId: string | null = null

    if (candidate.barcode) {
      const byBarcode = await client.query<{ id: string }>(
        'SELECT id FROM foods WHERE barcode = $1',
        [candidate.barcode]
      )
      existingId = byBarcode.rows[0]?.id ?? null
    }

    if (!existingId && candidate.externalId) {
      const byExternal = await client.query<{ id: string }>(
        'SELECT id FROM foods WHERE source = $1 AND external_id = $2',
        [candidate.source, candidate.externalId]
      )
      existingId = byExternal.rows[0]?.id ?? null
    }

    let savedRow: FoodRow

    if (existingId) {
      const updated = await client.query<FoodRow>(
        `
          UPDATE foods
          SET
            name = $2,
            brand = $3,
            barcode = COALESCE($4, barcode),
            is_verified = $5,
            kcal_per_100g = $6,
            protein_per_100g = $7,
            carbs_per_100g = $8,
            fat_per_100g = $9,
            fiber_per_100g = $10,
            extra_nutrients = $11::jsonb
          WHERE id = $1
          RETURNING *
        `,
        [
          existingId,
          candidate.name,
          candidate.brand,
          candidate.barcode,
          candidate.isVerified,
          candidate.kcalPer100g,
          candidate.proteinPer100g,
          candidate.carbsPer100g,
          candidate.fatPer100g,
          candidate.fiberPer100g,
          JSON.stringify(candidate.extraNutrients ?? {})
        ]
      )
      savedRow = updated.rows[0]!
    } else {
      const inserted = await client.query<FoodRow>(
        `
          INSERT INTO foods (
            id,
            name,
            brand,
            barcode,
            source,
            external_id,
            is_recipe,
            is_verified,
            kcal_per_100g,
            protein_per_100g,
            carbs_per_100g,
            fat_per_100g,
            fiber_per_100g,
            extra_nutrients
          )
          VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7, $8, $9, $10, $11, $12, $13::jsonb)
          RETURNING *
        `,
        [
          randomUUID(),
          candidate.name,
          candidate.brand,
          candidate.barcode,
          candidate.source,
          candidate.externalId,
          candidate.isVerified,
          candidate.kcalPer100g,
          candidate.proteinPer100g,
          candidate.carbsPer100g,
          candidate.fatPer100g,
          candidate.fiberPer100g,
          JSON.stringify(candidate.extraNutrients ?? {})
        ]
      )
      savedRow = inserted.rows[0]!
    }

    for (const serving of candidate.servings) {
      await client.query(
        `
          INSERT INTO food_servings (id, food_id, label, grams)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (food_id, label)
          DO UPDATE SET grams = EXCLUDED.grams
        `,
        [randomUUID(), savedRow.id, serving.label.trim(), roundTo(serving.grams, 2)]
      )
    }

    const [hydrated] = await hydrateFoods([savedRow], client)
    return hydrated!
  })
}

export async function createCustomFood(input: CreateCustomFoodInput): Promise<FoodItemDTO> {
  const inputMode = input.inputMode ?? 'per100g'
  let per100g = {
    kcal: roundTo(input.kcal, 2),
    proteinG: roundTo(input.proteinG, 2),
    carbsG: roundTo(input.carbsG, 2),
    fatG: roundTo(input.fatG, 2),
    fiberG: input.fiberG !== undefined && input.fiberG !== null ? roundTo(input.fiberG, 2) : null
  }

  const servings: FoodServingInput[] = [...(input.servings ?? [])]

  if (inputMode === 'perServing') {
    if (!input.servingGrams || input.servingGrams <= 0) {
      throw badRequest('servingGrams is required and must be positive when inputMode is perServing')
    }
    per100g = {
      ...normalizeToPer100g(per100g, input.servingGrams),
      fiberG:
        per100g.fiberG !== null ? roundTo((per100g.fiberG * 100) / input.servingGrams, 2) : null
    }
    const label = input.servingLabel?.trim() || '1 porción'
    if (!servings.some((s) => s.label.toLowerCase() === label.toLowerCase())) {
      servings.unshift({ label, grams: roundTo(input.servingGrams, 2) })
    }
  }

  if (
    per100g.kcal > 9999.99 ||
    per100g.proteinG > 999.99 ||
    per100g.carbsG > 999.99 ||
    per100g.fatG > 999.99 ||
    (per100g.fiberG !== null && per100g.fiberG > 999.99)
  ) {
    throw badRequest('Normalized nutritional values per 100g exceed allowed limits')
  }

  const coherence = checkCaloricCoherence(per100g)

  try {
    return await withTransaction(async (client) => {
      const res = await client.query<FoodRow>(
        `
          INSERT INTO foods (
            id,
            name,
            brand,
            barcode,
            source,
            external_id,
            is_recipe,
            is_verified,
            kcal_per_100g,
            protein_per_100g,
            carbs_per_100g,
            fat_per_100g,
            fiber_per_100g,
            extra_nutrients
          )
          VALUES ($1, $2, $3, $4, 'CUSTOM', NULL, FALSE, $5, $6, $7, $8, $9, $10, $11::jsonb)
          RETURNING *
        `,
        [
          randomUUID(),
          input.name,
          input.brand ?? null,
          input.barcode ?? null,
          coherence.isCoherent,
          per100g.kcal,
          per100g.proteinG,
          per100g.carbsG,
          per100g.fatG,
          per100g.fiberG,
          JSON.stringify(input.extraNutrients ?? {})
        ]
      )

      const savedRow = res.rows[0]!
      if (servings.length > 0) {
        await replaceFoodServings(client, savedRow.id, servings)
      }

      const [hydrated] = await hydrateFoods([savedRow], client)
      return hydrated!
    })
  } catch (error) {
    if (isPgErrorCode(error, '23505')) {
      throw conflict('A food with this barcode already exists in the catalog')
    }
    throw error
  }
}

export async function updateCustomFood(
  id: string,
  input: UpdateCustomFoodInput
): Promise<FoodItemDTO> {
  try {
    return await withTransaction(async (client) => {
      const existingRes = await client.query<FoodRow>('SELECT * FROM foods WHERE id = $1', [id])
      const existing = existingRes.rows[0]
      if (!existing) {
        throw notFound('Food not found')
      }
      if (existing.is_recipe) {
        throw badRequest('Use the /api/recipes endpoint to update recipes')
      }

      const kcal = input.kcalPer100g ?? Number(existing.kcal_per_100g)
      const protein = input.proteinPer100g ?? Number(existing.protein_per_100g)
      const carbs = input.carbsPer100g ?? Number(existing.carbs_per_100g)
      const fat = input.fatPer100g ?? Number(existing.fat_per_100g)
      const fiber =
        input.fiberPer100g !== undefined
          ? input.fiberPer100g
          : existing.fiber_per_100g !== null
            ? Number(existing.fiber_per_100g)
            : null

      const coherence = checkCaloricCoherence({
        kcal,
        proteinG: protein,
        carbsG: carbs,
        fatG: fat,
        fiberG: fiber
      })

      const updated = await client.query<FoodRow>(
        `
          UPDATE foods
          SET
            name = $2,
            brand = $3,
            barcode = $4,
            is_verified = $5,
            kcal_per_100g = $6,
            protein_per_100g = $7,
            carbs_per_100g = $8,
            fat_per_100g = $9,
            fiber_per_100g = $10,
            extra_nutrients = $11::jsonb
          WHERE id = $1
          RETURNING *
        `,
        [
          id,
          input.name ?? existing.name,
          input.brand !== undefined ? input.brand : existing.brand,
          input.barcode !== undefined ? input.barcode : existing.barcode,
          coherence.isCoherent,
          roundTo(kcal, 2),
          roundTo(protein, 2),
          roundTo(carbs, 2),
          roundTo(fat, 2),
          fiber !== null ? roundTo(fiber, 2) : null,
          JSON.stringify(input.extraNutrients ?? existing.extra_nutrients ?? {})
        ]
      )

      if (input.servings !== undefined) {
        await replaceFoodServings(client, id, input.servings)
      }

      const [hydrated] = await hydrateFoods([updated.rows[0]!], client)
      return hydrated!
    })
  } catch (error) {
    if (isPgErrorCode(error, '23505')) {
      throw conflict('A food with this barcode already exists in the catalog')
    }
    throw error
  }
}

export async function deleteFood(id: string): Promise<void> {
  try {
    const res = await query('DELETE FROM foods WHERE id = $1', [id])
    if (res.rowCount === 0) {
      throw notFound('Food not found')
    }
  } catch (error) {
    if (isPgErrorCode(error, '23503')) {
      throw conflict(
        'Cannot delete this food because it is currently used as an ingredient in one or more recipes'
      )
    }
    throw error
  }
}

async function hydrateRecipeDetail(
  recipeRow: FoodRow,
  client?: PoolClient
): Promise<RecipeDetailDTO> {
  const [foodDto] = await hydrateFoods([recipeRow], client)

  const sql = `
    SELECT
      ri.ingredient_food_id,
      ri.grams,
      f.name,
      f.brand,
      f.kcal_per_100g,
      f.protein_per_100g,
      f.carbs_per_100g,
      f.fat_per_100g,
      f.fiber_per_100g
    FROM recipe_ingredients ri
    INNER JOIN foods f ON f.id = ri.ingredient_food_id
    WHERE ri.recipe_food_id = $1
    ORDER BY f.name ASC
  `
  const ingRes = client
    ? await client.query<RecipeIngredientRow>(sql, [recipeRow.id])
    : await query<RecipeIngredientRow>(sql, [recipeRow.id])

  const ingredients: RecipeIngredientDTO[] = ingRes.rows.map((row) => ({
    ingredientFoodId: row.ingredient_food_id,
    name: row.name,
    brand: row.brand,
    grams: Number(row.grams),
    kcalPer100g: Number(row.kcal_per_100g),
    proteinPer100g: Number(row.protein_per_100g),
    carbsPer100g: Number(row.carbs_per_100g),
    fatPer100g: Number(row.fat_per_100g),
    fiberPer100g: row.fiber_per_100g !== null ? Number(row.fiber_per_100g) : null
  }))

  const rawServingsCount = Number(foodDto!.extraNutrients.servings_count)
  const servingsCount = Number.isFinite(rawServingsCount) && rawServingsCount > 0 ? rawServingsCount : 1

  return {
    ...foodDto!,
    servingsCount,
    ingredients
  }
}

export async function findRecipeDetailById(id: string): Promise<RecipeDetailDTO | null> {
  const res = await query<FoodRow>('SELECT * FROM foods WHERE id = $1 AND is_recipe = TRUE', [id])
  const row = res.rows[0]
  if (!row) return null
  return hydrateRecipeDetail(row)
}

async function resolveAndValidateRecipeIngredients(
  client: PoolClient,
  payloadIngredients: SaveRecipeInput['ingredients']
): Promise<{
  merged: Array<{ ingredientFoodId: string; grams: number }>
  domainIngredients: Array<{
    name: string
    grams: number
    isRecipe: boolean
    macrosPer100g: {
      kcal: number
      proteinG: number
      carbsG: number
      fatG: number
      fiberG: number | null
    }
  }>
}> {
  if (payloadIngredients.length === 0) {
    throw badRequest('A recipe must include at least one ingredient')
  }

  // Merge duplicate ingredient IDs cleanly so PK (recipe_food_id, ingredient_food_id) never collides
  const gramsById = new Map<string, number>()
  for (const ing of payloadIngredients) {
    gramsById.set(ing.ingredientFoodId, roundTo((gramsById.get(ing.ingredientFoodId) ?? 0) + ing.grams, 2))
  }

  const ingredientIds = Array.from(gramsById.keys())
  const foodsRes = await client.query<FoodRow>(
    'SELECT * FROM foods WHERE id = ANY($1::uuid[])',
    [ingredientIds]
  )

  const foodsById = new Map(foodsRes.rows.map((row) => [row.id, row]))
  const merged: Array<{ ingredientFoodId: string; grams: number }> = []
  const domainIngredients = []

  for (const [ingredientFoodId, grams] of gramsById.entries()) {
    const food = foodsById.get(ingredientFoodId)
    if (!food) {
      throw badRequest(`Ingredient food ${ingredientFoodId} does not exist`)
    }
    if (food.is_recipe) {
      throw badRequest(
        `Nested recipes are not allowed ("${food.name}" is a recipe). Use base foods as ingredients.`
      )
    }

    merged.push({ ingredientFoodId, grams })
    domainIngredients.push({
      name: food.name,
      grams,
      isRecipe: food.is_recipe,
      macrosPer100g: {
        kcal: Number(food.kcal_per_100g),
        proteinG: Number(food.protein_per_100g),
        carbsG: Number(food.carbs_per_100g),
        fatG: Number(food.fat_per_100g),
        fiberG: food.fiber_per_100g !== null ? Number(food.fiber_per_100g) : null
      }
    })
  }

  return { merged, domainIngredients }
}

export async function createRecipe(input: SaveRecipeInput): Promise<RecipeDetailDTO> {
  return withTransaction(async (client) => {
    const { merged, domainIngredients } = await resolveAndValidateRecipeIngredients(
      client,
      input.ingredients
    )

    const calculated = calculateRecipeMacros(domainIngredients, {
      servingsCount: input.servingsCount,
      yieldWeightG: input.yieldWeightG ?? null
    })

    const recipeId = randomUUID()
    const inserted = await client.query<FoodRow>(
      `
        INSERT INTO foods (
          id,
          name,
          brand,
          barcode,
          source,
          external_id,
          is_recipe,
          is_verified,
          yield_weight_g,
          kcal_per_100g,
          protein_per_100g,
          carbs_per_100g,
          fat_per_100g,
          fiber_per_100g,
          extra_nutrients
        )
        VALUES ($1, $2, NULL, NULL, 'CUSTOM', NULL, TRUE, TRUE, $3, $4, $5, $6, $7, $8, $9::jsonb)
        RETURNING *
      `,
      [
        recipeId,
        input.name,
        input.yieldWeightG ?? null,
        calculated.per100g.kcal,
        calculated.per100g.proteinG,
        calculated.per100g.carbsG,
        calculated.per100g.fatG,
        calculated.per100g.fiberG ?? null,
        JSON.stringify({ servings_count: input.servingsCount })
      ]
    )

    for (const ing of merged) {
      await client.query(
        `
          INSERT INTO recipe_ingredients (recipe_food_id, ingredient_food_id, grams)
          VALUES ($1, $2, $3)
        `,
        [recipeId, ing.ingredientFoodId, ing.grams]
      )
    }

    await replaceFoodServings(client, recipeId, [
      { label: '1 porción', grams: calculated.servingGrams }
    ])

    return hydrateRecipeDetail(inserted.rows[0]!, client)
  })
}

export async function updateRecipe(id: string, input: SaveRecipeInput): Promise<RecipeDetailDTO> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<FoodRow>(
      'SELECT * FROM foods WHERE id = $1 AND is_recipe = TRUE',
      [id]
    )
    if (!existingRes.rows[0]) {
      throw notFound('Recipe not found')
    }

    const { merged, domainIngredients } = await resolveAndValidateRecipeIngredients(
      client,
      input.ingredients
    )

    const calculated = calculateRecipeMacros(domainIngredients, {
      servingsCount: input.servingsCount,
      yieldWeightG: input.yieldWeightG ?? null
    })

    const updated = await client.query<FoodRow>(
      `
        UPDATE foods
        SET
          name = $2,
          yield_weight_g = $3,
          kcal_per_100g = $4,
          protein_per_100g = $5,
          carbs_per_100g = $6,
          fat_per_100g = $7,
          fiber_per_100g = $8,
          extra_nutrients = $9::jsonb
        WHERE id = $1
        RETURNING *
      `,
      [
        id,
        input.name,
        input.yieldWeightG ?? null,
        calculated.per100g.kcal,
        calculated.per100g.proteinG,
        calculated.per100g.carbsG,
        calculated.per100g.fatG,
        calculated.per100g.fiberG ?? null,
        JSON.stringify({ servings_count: input.servingsCount })
      ]
    )

    await client.query('DELETE FROM recipe_ingredients WHERE recipe_food_id = $1', [id])
    for (const ing of merged) {
      await client.query(
        `
          INSERT INTO recipe_ingredients (recipe_food_id, ingredient_food_id, grams)
          VALUES ($1, $2, $3)
        `,
        [id, ing.ingredientFoodId, ing.grams]
      )
    }

    await replaceFoodServings(client, id, [
      { label: '1 porción', grams: calculated.servingGrams }
    ])

    return hydrateRecipeDetail(updated.rows[0]!, client)
  })
}

export async function deleteRecipe(id: string): Promise<void> {
  const res = await query('DELETE FROM foods WHERE id = $1 AND is_recipe = TRUE', [id])
  if (res.rowCount === 0) {
    throw notFound('Recipe not found')
  }
}
