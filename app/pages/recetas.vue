<script setup lang="ts">
import {
  calculateRecipeMacros,
  checkCaloricCoherence,
  normalizeToPer100g
} from '../../domain/nutrition'
import type { FoodServingInput } from '../../domain/types'
import type { FoodItemDTO, RecipeDetailDTO } from '../../server/utils/food-types'

const toast = useToast()

const activeView = ref<'list' | 'recipe' | 'food'>('list')

// List state
const listFilter = ref<'all' | 'recipe' | 'custom'>('all')
const listSearch = ref('')
const items = ref<FoodItemDTO[]>([])
const loadingList = ref(true)
const deletingId = ref<string | null>(null)

// Recipe editor state
interface SelectedRecipeIngredient {
  foodId: string
  name: string
  grams: number
  kcalPer100g: number
  proteinPer100g: number
  carbsPer100g: number
  fatPer100g: number
  fiberPer100g: number | null
}

const editingRecipeId = ref<string | null>(null)
const recipeName = ref('')
const recipeServingsCount = ref<number>(2)
const recipeYieldWeightInput = ref<string>('')
const recipeIngredients = ref<SelectedRecipeIngredient[]>([])
const ingredientQuery = ref('')
const ingredientResults = ref<FoodItemDTO[]>([])
const searchingIngredients = ref(false)
const savingRecipe = ref(false)

// Custom food editor state
const editingFoodId = ref<string | null>(null)
const foodName = ref('')
const foodBrand = ref('')
const foodBarcode = ref('')
const foodInputMode = ref<'per100g' | 'perServing'>('per100g')
const foodServingLabel = ref('1 porción')
const foodServingGrams = ref<number>(30)
const foodKcal = ref<number>(0)
const foodProtein = ref<number>(0)
const foodCarbs = ref<number>(0)
const foodFat = ref<number>(0)
const foodFiber = ref<string>('')
const extraServings = ref<FoodServingInput[]>([])
const savingFood = ref(false)

let ingredientDebounce: ReturnType<typeof setTimeout> | null = null

const parsedYieldWeight = computed<number | null>(() => {
  const trimmed = recipeYieldWeightInput.value.trim()
  if (!trimmed) return null
  const num = Number(trimmed.replace(',', '.'))
  return Number.isFinite(num) && num > 0 ? num : null
})

const recipePreview = computed(() => {
  if (recipeIngredients.value.length === 0 || recipeServingsCount.value <= 0) return null
  const validIngredients = recipeIngredients.value.filter((i) => i.grams > 0)
  if (validIngredients.length === 0) return null

  try {
    return calculateRecipeMacros(
      validIngredients.map((i) => ({
        name: i.name,
        grams: i.grams,
        isRecipe: false,
        macrosPer100g: {
          kcal: i.kcalPer100g,
          proteinG: i.proteinPer100g,
          carbsG: i.carbsPer100g,
          fatG: i.fatPer100g,
          fiberG: i.fiberPer100g
        }
      })),
      {
        servingsCount: recipeServingsCount.value,
        yieldWeightG: parsedYieldWeight.value
      }
    )
  } catch {
    return null
  }
})

const foodCoherencePreview = computed(() => {
  const baseMacros = {
    kcal: Number(foodKcal.value) || 0,
    proteinG: Number(foodProtein.value) || 0,
    carbsG: Number(foodCarbs.value) || 0,
    fatG: Number(foodFat.value) || 0
  }

  if (baseMacros.kcal === 0 && baseMacros.proteinG === 0 && baseMacros.carbsG === 0 && baseMacros.fatG === 0) {
    return null
  }

  const normalized =
    foodInputMode.value === 'perServing' && foodServingGrams.value > 0
      ? normalizeToPer100g(baseMacros, foodServingGrams.value)
      : baseMacros

  return {
    per100g: normalized,
    coherence: checkCaloricCoherence(normalized)
  }
})

async function fetchList() {
  loadingList.value = true
  try {
    const res = await $fetch<{ items: FoodItemDTO[] }>('/api/foods', {
      query: {
        type: listFilter.value,
        q: listSearch.value.trim() || undefined
      }
    })
    items.value = res.items
  } catch {
    toast.error('No se pudieron cargar tus recetas y alimentos.')
  } finally {
    loadingList.value = false
  }
}

async function searchBaseIngredients(q: string) {
  searchingIngredients.value = true
  try {
    const res = await $fetch<{ items: FoodItemDTO[] }>('/api/foods/search', {
      query: { q, limit: 12, excludeRecipes: 'true' }
    })
    ingredientResults.value = res.items
  } catch {
    // Non-blocking search error
  } finally {
    searchingIngredients.value = false
  }
}

function resetRecipeForm() {
  editingRecipeId.value = null
  recipeName.value = ''
  recipeServingsCount.value = 2
  recipeYieldWeightInput.value = ''
  recipeIngredients.value = []
  ingredientQuery.value = ''
}

function resetFoodForm() {
  editingFoodId.value = null
  foodName.value = ''
  foodBrand.value = ''
  foodBarcode.value = ''
  foodInputMode.value = 'per100g'
  foodServingLabel.value = '1 porción'
  foodServingGrams.value = 30
  foodKcal.value = 0
  foodProtein.value = 0
  foodCarbs.value = 0
  foodFat.value = 0
  foodFiber.value = ''
  extraServings.value = []
}

function openNewRecipe() {
  resetRecipeForm()
  activeView.value = 'recipe'
  searchBaseIngredients('')
}

function openNewFood() {
  resetFoodForm()
  activeView.value = 'food'
}

function addIngredientToRecipe(food: FoodItemDTO) {
  const existing = recipeIngredients.value.find((i) => i.foodId === food.id)
  if (existing) {
    existing.grams = Number((existing.grams + 100).toFixed(1))
    return
  }
  recipeIngredients.value.push({
    foodId: food.id,
    name: food.name,
    grams: 100,
    kcalPer100g: food.kcalPer100g,
    proteinPer100g: food.proteinPer100g,
    carbsPer100g: food.carbsPer100g,
    fatPer100g: food.fatPer100g,
    fiberPer100g: food.fiberPer100g
  })
}

function removeIngredient(foodId: string) {
  recipeIngredients.value = recipeIngredients.value.filter((i) => i.foodId !== foodId)
}

async function editItem(item: FoodItemDTO) {
  if (item.isRecipe) {
    try {
      const res = await $fetch<{ recipe: RecipeDetailDTO }>(`/api/recipes/${item.id}`)
      const r = res.recipe
      editingRecipeId.value = r.id
      recipeName.value = r.name
      recipeServingsCount.value = r.servingsCount
      recipeYieldWeightInput.value = r.yieldWeightG !== null ? String(r.yieldWeightG) : ''
      recipeIngredients.value = r.ingredients.map((ing) => ({
        foodId: ing.ingredientFoodId,
        name: ing.name,
        grams: ing.grams,
        kcalPer100g: ing.kcalPer100g,
        proteinPer100g: ing.proteinPer100g,
        carbsPer100g: ing.carbsPer100g,
        fatPer100g: ing.fatPer100g,
        fiberPer100g: ing.fiberPer100g
      }))
      activeView.value = 'recipe'
      searchBaseIngredients('')
    } catch {
      toast.error('No se pudo cargar el detalle de la receta.')
    }
    return
  }

  editingFoodId.value = item.id
  foodName.value = item.name
  foodBrand.value = item.brand ?? ''
  foodBarcode.value = item.barcode ?? ''
  foodInputMode.value = 'per100g'
  foodKcal.value = item.kcalPer100g
  foodProtein.value = item.proteinPer100g
  foodCarbs.value = item.carbsPer100g
  foodFat.value = item.fatPer100g
  foodFiber.value = item.fiberPer100g !== null ? String(item.fiberPer100g) : ''
  extraServings.value = item.servings.map((s) => ({ label: s.label, grams: s.grams }))
  activeView.value = 'food'
}

async function saveRecipe() {
  if (!recipeName.value.trim()) {
    toast.error('Ingresá un nombre para la receta.')
    return
  }
  if (recipeIngredients.value.length === 0) {
    toast.error('Agregá al menos un ingrediente.')
    return
  }

  savingRecipe.value = true
  try {
    const payload = {
      name: recipeName.value.trim(),
      servingsCount: recipeServingsCount.value,
      yieldWeightG: parsedYieldWeight.value,
      ingredients: recipeIngredients.value.map((ing) => ({
        ingredientFoodId: ing.foodId,
        grams: ing.grams
      }))
    }

    if (editingRecipeId.value) {
      await $fetch(`/api/recipes/${editingRecipeId.value}`, { method: 'PATCH', body: payload })
      toast.success('Receta actualizada.')
    } else {
      await $fetch('/api/recipes', { method: 'POST', body: payload })
      toast.success('Receta creada y lista para usar en el diario.')
    }

    resetRecipeForm()
    activeView.value = 'list'
    await fetchList()
  } catch (error) {
    const msg =
      typeof error === 'object' && error !== null && 'statusMessage' in error
        ? String((error as { statusMessage?: string }).statusMessage)
        : 'No se pudo guardar la receta.'
    toast.error(msg)
  } finally {
    savingRecipe.value = false
  }
}

function addExtraServing() {
  extraServings.value.push({ label: '', grams: 50 })
}

function removeExtraServing(idx: number) {
  extraServings.value.splice(idx, 1)
}

async function saveCustomFood() {
  if (!foodName.value.trim()) {
    toast.error('Ingresá un nombre para el alimento.')
    return
  }

  const cleanServings = extraServings.value
    .filter((s) => s.label.trim().length > 0 && s.grams > 0)
    .map((s) => ({ label: s.label.trim(), grams: s.grams }))

  const fiberVal = foodFiber.value.trim() === '' ? null : Number(foodFiber.value.replace(',', '.'))

  savingFood.value = true
  try {
    if (editingFoodId.value) {
      await $fetch(`/api/foods/${editingFoodId.value}`, {
        method: 'PATCH',
        body: {
          name: foodName.value.trim(),
          brand: foodBrand.value.trim() || null,
          barcode: foodBarcode.value.trim() || null,
          kcalPer100g: foodKcal.value,
          proteinPer100g: foodProtein.value,
          carbsPer100g: foodCarbs.value,
          fatPer100g: foodFat.value,
          fiberPer100g: fiberVal,
          servings: cleanServings
        }
      })
      toast.success('Alimento actualizado.')
    } else {
      await $fetch('/api/foods', {
        method: 'POST',
        body: {
          name: foodName.value.trim(),
          brand: foodBrand.value.trim() || null,
          barcode: foodBarcode.value.trim() || null,
          inputMode: foodInputMode.value,
          servingLabel: foodInputMode.value === 'perServing' ? foodServingLabel.value : null,
          servingGrams: foodInputMode.value === 'perServing' ? foodServingGrams.value : null,
          kcal: foodKcal.value,
          proteinG: foodProtein.value,
          carbsG: foodCarbs.value,
          fatG: foodFat.value,
          fiberG: fiberVal,
          servings: cleanServings
        }
      })
      toast.success('Alimento creado y normalizado a 100 g.')
    }

    resetFoodForm()
    activeView.value = 'list'
    await fetchList()
  } catch (error) {
    const msg =
      typeof error === 'object' && error !== null && 'statusMessage' in error
        ? String((error as { statusMessage?: string }).statusMessage)
        : 'No se pudo guardar el alimento.'
    toast.error(msg)
  } finally {
    savingFood.value = false
  }
}

async function deleteItem(item: FoodItemDTO) {
  deletingId.value = item.id
  try {
    const url = item.isRecipe ? `/api/recipes/${item.id}` : `/api/foods/${item.id}`
    await $fetch(url, { method: 'DELETE' })
    toast.info(`Eliminado ${item.name}.`)
    await fetchList()
  } catch (error) {
    const msg =
      typeof error === 'object' && error !== null && 'statusMessage' in error
        ? String((error as { statusMessage?: string }).statusMessage)
        : 'No se pudo eliminar.'
    toast.error(msg)
  } finally {
    deletingId.value = null
  }
}

watch(listFilter, () => {
  fetchList()
})

watch(ingredientQuery, (val) => {
  if (ingredientDebounce) clearTimeout(ingredientDebounce)
  ingredientDebounce = setTimeout(() => {
    searchBaseIngredients(val)
  }, 180)
})

onMounted(() => {
  fetchList()
})

onBeforeUnmount(() => {
  if (ingredientDebounce) clearTimeout(ingredientDebounce)
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold tracking-tight text-zinc-50">
        Mis Recetas y Alimentos
      </h1>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="min-h-9 rounded-lg border px-3 text-xs font-medium transition"
          :class="
            activeView === 'recipe'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
          "
          @click="openNewRecipe"
        >
          + Nueva receta
        </button>
        <button
          type="button"
          class="min-h-9 rounded-lg border px-3 text-xs font-medium transition"
          :class="
            activeView === 'food'
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
          "
          @click="openNewFood"
        >
          + Alimento propio
        </button>
      </div>
    </header>

    <!-- View 1: Editable List -->
    <section v-if="activeView === 'list'" class="flex flex-col gap-4">
      <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div class="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-1">
          <button
            v-for="tab in [
              { id: 'all', label: 'Todos' },
              { id: 'recipe', label: 'Recetas' },
              { id: 'custom', label: 'Alimentos' }
            ] as const"
            :key="tab.id"
            type="button"
            class="min-h-8 rounded-md px-3 text-xs font-medium transition"
            :class="
              listFilter === tab.id
                ? 'bg-zinc-800 text-zinc-50'
                : 'text-zinc-400 hover:text-zinc-200'
            "
            @click="listFilter = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <form class="flex gap-2" @submit.prevent="fetchList">
          <input
            v-model="listSearch"
            type="search"
            placeholder="Filtrar por nombre..."
            class="min-h-10 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none sm:w-56"
          >
          <button
            type="submit"
            class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          >
            Filtrar
          </button>
        </form>
      </div>

      <div v-if="loadingList" class="flex flex-col gap-2">
        <div v-for="i in 4" :key="i" class="h-16 animate-pulse rounded-xl bg-zinc-900/70" />
      </div>

      <div
        v-else-if="items.length === 0"
        class="rounded-2xl border border-dashed border-zinc-800 px-6 py-12 text-center"
      >
        <p class="text-sm font-medium text-zinc-200">Todavía no creaste recetas ni alimentos propios.</p>
        <p class="mt-1 text-xs text-zinc-500">
          Combiná ingredientes en una receta compuesta o cargá las etiquetas de tus productos habituales.
        </p>
      </div>

      <ul v-else class="divide-y divide-zinc-800/70 overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/40">
        <li
          v-for="item in items"
          :key="item.id"
          class="flex items-center justify-between gap-3 px-4 py-3.5"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <p class="truncate text-sm font-medium text-zinc-100">{{ item.name }}</p>
              <span
                class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
                :class="
                  item.isRecipe
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-300'
                "
              >
                {{ item.isRecipe ? 'Receta' : 'Propio' }}
              </span>
              <span
                v-if="!item.isVerified"
                class="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
              >
                Revisar kcal
              </span>
            </div>
            <p class="mt-0.5 text-xs tabular-nums text-zinc-400">
              {{ Math.round(item.kcalPer100g) }} kcal / 100 g · P {{ item.proteinPer100g }}g · C {{ item.carbsPer100g }}g · G {{ item.fatPer100g }}g
              <span v-if="item.servings[0]" class="text-zinc-500">
                · {{ item.servings[0].label }} ({{ item.servings[0].grams }} g)
              </span>
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              class="min-h-8 rounded-lg border border-zinc-800 px-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
              @click="editItem(item)"
            >
              Editar
            </button>
            <button
              type="button"
              :disabled="deletingId === item.id"
              class="min-h-8 rounded-lg border border-zinc-800 px-2.5 text-xs font-medium text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
              @click="deleteItem(item)"
            >
              Eliminar
            </button>
          </div>
        </li>
      </ul>
    </section>

    <!-- View 2: Recipe Builder / Editor -->
    <section v-else-if="activeView === 'recipe'" class="flex flex-col gap-5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
      <div class="flex items-center justify-between border-b border-zinc-800 pb-3.5">
        <h2 class="text-base font-semibold text-zinc-50">
          {{ editingRecipeId ? 'Editar receta' : 'Nueva receta compuesta' }}
        </h2>
        <button
          type="button"
          class="text-xs text-zinc-400 hover:text-zinc-100"
          @click="activeView = 'list'"
        >
          Volver al listado
        </button>
      </div>

      <div class="grid gap-4 sm:grid-cols-3">
        <label class="flex flex-col gap-1.5 text-xs text-zinc-400 sm:col-span-3">
          Nombre de la receta
          <input
            v-model="recipeName"
            type="text"
            placeholder="Ej. Guiso de lentejas con pollo"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          >
        </label>

        <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
          Porciones que rinde
          <input
            v-model.number="recipeServingsCount"
            type="number"
            inputmode="decimal"
            step="0.5"
            min="0.5"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>

        <label class="flex flex-col gap-1.5 text-xs text-zinc-400 sm:col-span-2">
          Peso final cocido en gramos (opcional)
          <input
            v-model="recipeYieldWeightInput"
            type="text"
            inputmode="decimal"
            placeholder="Vacío = suma automática de ingredientes"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          >
          <span class="text-[11px] text-zinc-500">
            Útil para arroz, pastas o guisos donde el agua absorbida o evaporada cambia el peso final.
          </span>
        </label>
      </div>

      <!-- Ingredient Search (base foods only) -->
      <div class="flex flex-col gap-2">
        <label class="text-xs font-medium text-zinc-300" for="recipe-ingredient-search">
          Agregar ingredientes (alimentos base)
        </label>
        <input
          id="recipe-ingredient-search"
          v-model="ingredientQuery"
          type="search"
          placeholder="Buscar ingrediente en tu catálogo local..."
          class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
        >
        <div
          v-if="ingredientResults.length > 0"
          class="max-h-44 divide-y divide-zinc-800/60 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950"
        >
          <button
            v-for="food in ingredientResults"
            :key="food.id"
            type="button"
            class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-zinc-900"
            @click="addIngredientToRecipe(food)"
          >
            <span class="truncate text-zinc-200">{{ food.name }}</span>
            <span class="shrink-0 tabular-nums text-emerald-400">+ Agregar ({{ Math.round(food.kcalPer100g) }} kcal)</span>
          </button>
        </div>
      </div>

      <!-- Selected Ingredients -->
      <div class="flex flex-col gap-2">
        <p class="text-xs font-medium text-zinc-300">
          Ingredientes incluidos ({{ recipeIngredients.length }})
        </p>
        <p v-if="recipeIngredients.length === 0" class="text-xs text-zinc-500">
          Seleccioná ingredientes arriba para calcular automáticamente los macros por 100 g y por porción.
        </p>
        <ul v-else class="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950">
          <li
            v-for="ing in recipeIngredients"
            :key="ing.foodId"
            class="flex items-center justify-between gap-3 px-3 py-2.5"
          >
            <span class="min-w-0 flex-1 truncate text-sm text-zinc-100">{{ ing.name }}</span>
            <div class="flex items-center gap-2">
              <input
                v-model.number="ing.grams"
                type="number"
                inputmode="decimal"
                step="5"
                min="1"
                aria-label="Gramos del ingrediente"
                class="h-9 w-24 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-right text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
              <span class="text-xs text-zinc-500">g</span>
              <button
                type="button"
                class="rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                @click="removeIngredient(ing.foodId)"
              >
                Quitar
              </button>
            </div>
          </li>
        </ul>
      </div>

      <!-- Live Recipe Nutrition Preview -->
      <div v-if="recipePreview" class="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:grid-cols-2">
        <div>
          <p class="text-xs text-zinc-400">Por 100 g (peso efectivo {{ recipePreview.effectiveWeightG }} g)</p>
          <p class="mt-1 text-lg font-semibold tabular-nums text-zinc-100">
            {{ Math.round(recipePreview.per100g.kcal) }} kcal
          </p>
          <p class="mt-0.5 text-xs tabular-nums text-zinc-400">
            P {{ recipePreview.per100g.proteinG }}g · C {{ recipePreview.per100g.carbsG }}g · G {{ recipePreview.per100g.fatG }}g
          </p>
        </div>
        <div class="border-t border-zinc-800 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
          <p class="text-xs text-zinc-400">1 porción ({{ recipePreview.servingGrams }} g)</p>
          <p class="mt-1 text-lg font-semibold tabular-nums text-emerald-400">
            {{ Math.round(recipePreview.perServing.kcal) }} kcal
          </p>
          <p class="mt-0.5 text-xs tabular-nums text-zinc-400">
            P {{ recipePreview.perServing.proteinG }}g · C {{ recipePreview.perServing.carbsG }}g · G {{ recipePreview.perServing.fatG }}g
          </p>
        </div>
      </div>

      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="min-h-10 rounded-lg border border-zinc-800 px-4 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          @click="activeView = 'list'"
        >
          Cancelar
        </button>
        <button
          type="button"
          :disabled="savingRecipe || !recipePreview"
          class="min-h-10 rounded-lg bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          @click="saveRecipe"
        >
          {{ savingRecipe ? 'Guardando...' : editingRecipeId ? 'Guardar cambios' : 'Crear receta' }}
        </button>
      </div>
    </section>

    <!-- View 3: Custom Food Creator / Editor -->
    <section v-else class="flex flex-col gap-5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
      <div class="flex items-center justify-between border-b border-zinc-800 pb-3.5">
        <h2 class="text-base font-semibold text-zinc-50">
          {{ editingFoodId ? 'Editar alimento propio' : 'Nuevo alimento personalizado' }}
        </h2>
        <button
          type="button"
          class="text-xs text-zinc-400 hover:text-zinc-100"
          @click="activeView = 'list'"
        >
          Volver al listado
        </button>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1.5 text-xs text-zinc-400 sm:col-span-2">
          Nombre del alimento
          <input
            v-model="foodName"
            type="text"
            placeholder="Ej. Yogur griego casero"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>

        <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
          Marca (opcional)
          <input
            v-model="foodBrand"
            type="text"
            placeholder="Ej. La Serenísima"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>

        <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
          Código de barras (opcional)
          <input
            v-model="foodBarcode"
            type="text"
            inputmode="numeric"
            placeholder="779..."
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>
      </div>

      <!-- Mode toggle when creating -->
      <div v-if="!editingFoodId" class="flex flex-col gap-3">
        <div class="grid grid-cols-2 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
          <button
            type="button"
            class="min-h-9 rounded-md text-xs font-medium transition"
            :class="
              foodInputMode === 'per100g'
                ? 'bg-zinc-800 text-zinc-50'
                : 'text-zinc-400 hover:text-zinc-200'
            "
            @click="foodInputMode = 'per100g'"
          >
            Valores por 100 g / ml
          </button>
          <button
            type="button"
            class="min-h-9 rounded-md text-xs font-medium transition"
            :class="
              foodInputMode === 'perServing'
                ? 'bg-zinc-800 text-zinc-50'
                : 'text-zinc-400 hover:text-zinc-200'
            "
            @click="foodInputMode = 'perServing'"
          >
            Valores por porción (auto-normaliza)
          </button>
        </div>

        <div v-if="foodInputMode === 'perServing'" class="grid gap-3 sm:grid-cols-2">
          <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
            Nombre de la porción
            <input
              v-model="foodServingLabel"
              type="text"
              placeholder="Ej. 1 scoop / 2 galletitas"
              class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
          </label>
          <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
            Peso de la porción (g)
            <input
              v-model.number="foodServingGrams"
              type="number"
              inputmode="decimal"
              min="1"
              class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
          </label>
        </div>
      </div>

      <!-- Macro inputs -->
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <label class="flex flex-col gap-1 text-xs text-zinc-400">
          Kcal
          <input
            v-model.number="foodKcal"
            type="number"
            inputmode="decimal"
            step="0.1"
            min="0"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>
        <label class="flex flex-col gap-1 text-xs text-sky-400">
          Proteínas (g)
          <input
            v-model.number="foodProtein"
            type="number"
            inputmode="decimal"
            step="0.1"
            min="0"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>
        <label class="flex flex-col gap-1 text-xs text-amber-400">
          Carbos (g)
          <input
            v-model.number="foodCarbs"
            type="number"
            inputmode="decimal"
            step="0.1"
            min="0"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>
        <label class="flex flex-col gap-1 text-xs text-rose-400">
          Grasas (g)
          <input
            v-model.number="foodFat"
            type="number"
            inputmode="decimal"
            step="0.1"
            min="0"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>
        <label class="col-span-2 flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-1">
          Fibra (g, opc.)
          <input
            v-model="foodFiber"
            type="text"
            inputmode="decimal"
            placeholder="—"
            class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
        </label>
      </div>

      <!-- Caloric Coherence Feedback -->
      <div
        v-if="foodCoherencePreview && !foodCoherencePreview.coherence.isCoherent"
        class="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
      >
        Discrepancia calórica detectada: según los macros (<span class="tabular-nums">4P + 4C + 9G</span>), se esperarían
        <strong class="tabular-nums">{{ Math.round(foodCoherencePreview.coherence.expectedKcal) }} kcal / 100 g</strong>
        (declarado: <span class="tabular-nums">{{ Math.round(foodCoherencePreview.coherence.declaredKcal) }} kcal</span>).
        Se guardará igualmente marcado como <strong>sin verificar</strong>.
      </div>

      <!-- Additional household servings -->
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-zinc-300">Porciones caseras guardadas</span>
          <button
            type="button"
            class="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            @click="addExtraServing"
          >
            + Agregar porción
          </button>
        </div>

        <div
          v-for="(serving, idx) in extraServings"
          :key="idx"
          class="flex items-center gap-2"
        >
          <input
            v-model="serving.label"
            type="text"
            placeholder="Ej. 1 cucharada"
            class="h-9 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
          <input
            v-model.number="serving.grams"
            type="number"
            inputmode="decimal"
            min="1"
            class="h-9 w-20 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-right text-xs tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
          <span class="text-xs text-zinc-500">g</span>
          <button
            type="button"
            class="rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
            @click="removeExtraServing(idx)"
          >
            Quitar
          </button>
        </div>
      </div>

      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="min-h-10 rounded-lg border border-zinc-800 px-4 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          @click="activeView = 'list'"
        >
          Cancelar
        </button>
        <button
          type="button"
          :disabled="savingFood"
          class="min-h-10 rounded-lg bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          @click="saveCustomFood"
        >
          {{ savingFood ? 'Guardando...' : editingFoodId ? 'Guardar cambios' : 'Crear alimento' }}
        </button>
      </div>
    </section>
  </div>
</template>
