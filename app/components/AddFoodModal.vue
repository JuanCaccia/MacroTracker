<script setup lang="ts">
import { calculateMacrosForGrams } from '../../domain/nutrition'
import type { CalendarDate } from '../../domain/types'
import type {
  FoodItemDTO,
  NormalizedFoodCandidate,
  RecentFoodItemDTO
} from '../../server/utils/food-types'

const props = defineProps<{
  open: boolean
  loggedDate: CalendarDate
  mealSlot: string
  availableSlots: string[]
}>()

const emit = defineEmits<{
  close: []
  logged: []
}>()

const toast = useToast()

const activeTab = ref<'search' | 'recent' | 'barcode'>('search')
const selectedSlot = ref(props.mealSlot)

// Search state
const searchQuery = ref('')
const localResults = ref<FoodItemDTO[]>([])
const loadingLocal = ref(false)
const externalResults = ref<NormalizedFoodCandidate[]>([])
const loadingExternal = ref(false)
const externalSearched = ref(false)
const externalNotice = ref<string | null>(null)

// Recent state
const recentFoods = ref<RecentFoodItemDTO[]>([])
const loadingRecent = ref(false)
const quickLoggingId = ref<string | null>(null)

// Barcode state
const loadingBarcode = ref(false)
const barcodeMessage = ref<string | null>(null)

// Selected food & live preview state
const selectedFood = ref<FoodItemDTO | null>(null)
const cachingExternal = ref(false)
const amountMode = ref<'grams' | 'serving'>('grams')
const gramsInput = ref<number>(100)
const selectedServingId = ref<string>('')
const servingsMultiplier = ref<number>(1)
const submittingLog = ref(false)

let searchDebounce: ReturnType<typeof setTimeout> | null = null

const effectiveGrams = computed(() => {
  if (!selectedFood.value) return 0
  if (amountMode.value === 'serving' && selectedServingId.value) {
    const serving = selectedFood.value.servings.find((s) => s.id === selectedServingId.value)
    if (serving && servingsMultiplier.value > 0) {
      return Number((serving.grams * servingsMultiplier.value).toFixed(2))
    }
  }
  return Number.isFinite(gramsInput.value) && gramsInput.value > 0 ? gramsInput.value : 0
})

const livePreview = computed(() => {
  if (!selectedFood.value || effectiveGrams.value <= 0) return null
  return calculateMacrosForGrams(
    {
      kcal: selectedFood.value.kcalPer100g,
      proteinG: selectedFood.value.proteinPer100g,
      carbsG: selectedFood.value.carbsPer100g,
      fatG: selectedFood.value.fatPer100g,
      fiberG: selectedFood.value.fiberPer100g
    },
    effectiveGrams.value
  )
})

function resetModalState() {
  selectedSlot.value = props.mealSlot
  selectedFood.value = null
  activeTab.value = 'search'
  searchQuery.value = ''
  externalResults.value = []
  externalSearched.value = false
  externalNotice.value = null
  barcodeMessage.value = null
  amountMode.value = 'grams'
  gramsInput.value = 100
  selectedServingId.value = ''
  servingsMultiplier.value = 1
}

async function fetchLocalFoods(q: string) {
  loadingLocal.value = true
  try {
    const res = await $fetch<{ items: FoodItemDTO[] }>('/api/foods/search', {
      query: { q, limit: 20 }
    })
    localResults.value = res.items
  } catch {
    toast.error('No se pudo buscar en el catálogo local.')
  } finally {
    loadingLocal.value = false
  }
}

async function fetchRecentFoods() {
  loadingRecent.value = true
  try {
    const res = await $fetch<{ items: RecentFoodItemDTO[] }>('/api/foods/recent', {
      query: { limit: 20 }
    })
    recentFoods.value = res.items
  } catch {
    toast.error('No se pudieron cargar los alimentos recientes.')
  } finally {
    loadingRecent.value = false
  }
}

async function runExplicitExternalSearch() {
  const q = searchQuery.value.trim()
  if (!q) return
  loadingExternal.value = true
  externalSearched.value = true
  externalNotice.value = null
  try {
    const res = await $fetch<{
      items: NormalizedFoodCandidate[]
      sources: Array<{ source: string; configured: boolean; ok: boolean; error?: string }>
    }>('/api/foods/external/search', {
      query: { q, source: 'all', limit: 10 }
    })
    externalResults.value = res.items
    const failed = res.sources.filter((s) => s.configured && !s.ok)
    if (failed.length > 0) {
      externalNotice.value = `Algunas fuentes externas no respondieron (${failed.map((f) => f.source).join(', ')}).`
    } else if (res.items.length === 0) {
      externalNotice.value = 'Sin resultados en Open Food Facts ni USDA para esta búsqueda.'
    }
  } catch {
    externalNotice.value = 'Error al consultar las APIs externas.'
  } finally {
    loadingExternal.value = false
  }
}

function selectLocalFood(food: FoodItemDTO, initialGrams?: number) {
  selectedFood.value = food
  if (food.servings.length > 0 && !initialGrams) {
    amountMode.value = 'serving'
    selectedServingId.value = food.servings[0]!.id
    servingsMultiplier.value = 1
    gramsInput.value = food.servings[0]!.grams
  } else {
    amountMode.value = 'grams'
    gramsInput.value = initialGrams ?? 100
    selectedServingId.value = food.servings[0]?.id ?? ''
    servingsMultiplier.value = 1
  }
}

async function selectExternalCandidate(candidate: NormalizedFoodCandidate) {
  cachingExternal.value = true
  try {
    const res = await $fetch<{ food: FoodItemDTO }>('/api/foods/cache', {
      method: 'POST',
      body: candidate
    })
    selectLocalFood(res.food)
    toast.info('Alimento guardado en caché local.')
  } catch {
    toast.error('No se pudo normalizar y cachear el alimento externo.')
  } finally {
    cachingExternal.value = false
  }
}

async function handleBarcodeDetected(barcode: string) {
  loadingBarcode.value = true
  barcodeMessage.value = null
  try {
    const res = await $fetch<{ food: FoodItemDTO; fromCache: boolean }>(
      `/api/foods/barcode/${encodeURIComponent(barcode)}`
    )
    selectLocalFood(res.food)
    toast.success(
      res.fromCache
        ? `Encontrado en catálogo local (${barcode}).`
        : `Importado desde Open Food Facts y cacheado (${barcode}).`
    )
  } catch {
    barcodeMessage.value = `No se encontró ningún producto para el código ${barcode}. Podés cargarlo manualmente en /recetas.`
  } finally {
    loadingBarcode.value = false
  }
}

async function quickLogRecent(food: RecentFoodItemDTO) {
  quickLoggingId.value = food.id
  try {
    await $fetch('/api/diary/logs', {
      method: 'POST',
      body: {
        loggedDate: props.loggedDate,
        mealSlot: selectedSlot.value,
        foodId: food.id,
        quantityG: food.lastQuantityG
      }
    })
    toast.success(`Agregado ${food.name} (${food.lastQuantityG} g).`)
    emit('logged')
    emit('close')
  } catch {
    toast.error('No se pudo registrar el alimento.')
  } finally {
    quickLoggingId.value = null
  }
}

async function confirmLog() {
  if (!selectedFood.value || effectiveGrams.value <= 0) return
  submittingLog.value = true
  try {
    const body =
      amountMode.value === 'serving' && selectedServingId.value
        ? {
            loggedDate: props.loggedDate,
            mealSlot: selectedSlot.value,
            foodId: selectedFood.value.id,
            servingId: selectedServingId.value,
            servingsCount: servingsMultiplier.value
          }
        : {
            loggedDate: props.loggedDate,
            mealSlot: selectedSlot.value,
            foodId: selectedFood.value.id,
            quantityG: effectiveGrams.value
          }

    await $fetch('/api/diary/logs', {
      method: 'POST',
      body
    })
    toast.success(`Registrado ${selectedFood.value.name} en ${selectedSlot.value}.`)
    emit('logged')
    emit('close')
  } catch {
    toast.error('No se pudo guardar el registro.')
  } finally {
    submittingLog.value = false
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      resetModalState()
      fetchLocalFoods('')
      fetchRecentFoods()
    }
  }
)

watch(searchQuery, (val) => {
  externalResults.value = []
  externalSearched.value = false
  externalNotice.value = null
  if (searchDebounce) clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    fetchLocalFoods(val)
  }, 180)
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) {
    emit('close')
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (searchDebounce) clearTimeout(searchDebounce)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-food-modal-title"
      @click.self="emit('close')"
    >
      <div
        class="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-zinc-800 bg-zinc-900 shadow-2xl sm:rounded-2xl"
      >
        <!-- Header -->
        <header class="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3.5">
          <div class="flex items-center gap-2.5">
            <button
              v-if="selectedFood"
              type="button"
              class="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="Volver a resultados"
              @click="selectedFood = null"
            >
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 id="add-food-modal-title" class="text-base font-semibold text-zinc-50">
              {{ selectedFood ? 'Elegir cantidad' : 'Agregar alimento' }}
            </h2>
          </div>

          <div class="flex items-center gap-2">
            <select
              v-model="selectedSlot"
              aria-label="Bloque de comida"
              class="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-200 focus:border-emerald-500 focus:outline-none"
            >
              <option v-for="slot in availableSlots" :key="slot" :value="slot">
                {{ slot }}
              </option>
            </select>
            <button
              type="button"
              class="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="Cerrar modal"
              @click="emit('close')"
            >
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
                <path stroke-linecap="round" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </header>

        <!-- Step 2: Quantity & Live Macro Preview -->
        <div v-if="selectedFood" class="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h3 class="text-base font-medium text-zinc-50">{{ selectedFood.name }}</h3>
              <p class="mt-0.5 text-xs text-zinc-400">
                <span v-if="selectedFood.brand">{{ selectedFood.brand }} · </span>
                <span class="tabular-nums">{{ Math.round(selectedFood.kcalPer100g) }} kcal / 100 g</span>
              </p>
            </div>
            <div class="flex items-center gap-1.5">
              <span
                class="rounded-md bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300"
              >
                {{ selectedFood.isRecipe ? 'Receta' : selectedFood.source }}
              </span>
              <span
                v-if="!selectedFood.isVerified"
                class="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300"
              >
                Sin verificar
              </span>
            </div>
          </div>

          <!-- Mode switcher: Porción vs Gramos -->
          <div
            v-if="selectedFood.servings.length > 0"
            class="grid grid-cols-2 rounded-lg border border-zinc-800 bg-zinc-950 p-1"
          >
            <button
              type="button"
              class="min-h-9 rounded-md text-xs font-medium transition"
              :class="
                amountMode === 'serving'
                  ? 'bg-zinc-800 text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              "
              @click="amountMode = 'serving'"
            >
              Por porción
            </button>
            <button
              type="button"
              class="min-h-9 rounded-md text-xs font-medium transition"
              :class="
                amountMode === 'grams'
                  ? 'bg-zinc-800 text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              "
              @click="amountMode = 'grams'"
            >
              En gramos
            </button>
          </div>

          <!-- Serving inputs -->
          <div v-if="amountMode === 'serving' && selectedFood.servings.length > 0" class="flex flex-col gap-3">
            <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
              Porción
              <select
                v-model="selectedServingId"
                class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option v-for="serving in selectedFood.servings" :key="serving.id" :value="serving.id">
                  {{ serving.label }} ({{ serving.grams }} g)
                </option>
              </select>
            </label>

            <div class="flex flex-col gap-1.5">
              <label class="text-xs text-zinc-400" for="serving-multiplier">Cantidad de porciones</label>
              <div class="flex items-center gap-2">
                <input
                  id="serving-multiplier"
                  v-model.number="servingsMultiplier"
                  type="number"
                  inputmode="decimal"
                  step="0.25"
                  min="0.1"
                  class="min-h-11 w-28 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="preset in [0.5, 1, 1.5, 2]"
                    :key="preset"
                    type="button"
                    class="min-h-9 rounded-lg border px-2.5 text-xs tabular-nums transition"
                    :class="
                      servingsMultiplier === preset
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    "
                    @click="servingsMultiplier = preset"
                  >
                    ×{{ preset }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Grams inputs -->
          <div v-else class="flex flex-col gap-2">
            <label class="text-xs text-zinc-400" for="grams-input">Cantidad (g / ml)</label>
            <div class="flex items-center gap-2">
              <input
                id="grams-input"
                v-model.number="gramsInput"
                type="number"
                inputmode="decimal"
                step="5"
                min="1"
                class="min-h-11 w-32 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-base font-medium tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="preset in [50, 100, 150, 200]"
                  :key="preset"
                  type="button"
                  class="min-h-9 rounded-lg border px-2.5 text-xs tabular-nums transition"
                  :class="
                    gramsInput === preset
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                  "
                  @click="gramsInput = preset"
                >
                  {{ preset }} g
                </button>
              </div>
            </div>
          </div>

          <!-- Live Macro Preview -->
          <div
            v-if="livePreview"
            class="rounded-xl border border-zinc-800 bg-zinc-950 p-4"
          >
            <div class="flex items-baseline justify-between border-b border-zinc-800/80 pb-3">
              <span class="text-xs text-zinc-400">
                Vista previa ({{ effectiveGrams }} g)
              </span>
              <span class="text-xl font-semibold tabular-nums text-zinc-50">
                {{ Math.round(livePreview.kcal) }} <span class="text-xs font-normal text-zinc-400">kcal</span>
              </span>
            </div>
            <div class="mt-3 grid grid-cols-3 gap-2 text-center">
              <div>
                <p class="text-[11px] text-zinc-500">Proteínas</p>
                <p class="mt-0.5 text-sm font-semibold tabular-nums text-sky-400">
                  {{ livePreview.proteinG.toFixed(1) }} g
                </p>
              </div>
              <div>
                <p class="text-[11px] text-zinc-500">Carbos</p>
                <p class="mt-0.5 text-sm font-semibold tabular-nums text-amber-400">
                  {{ livePreview.carbsG.toFixed(1) }} g
                </p>
              </div>
              <div>
                <p class="text-[11px] text-zinc-500">Grasas</p>
                <p class="mt-0.5 text-sm font-semibold tabular-nums text-rose-400">
                  {{ livePreview.fatG.toFixed(1) }} g
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            :disabled="submittingLog || effectiveGrams <= 0"
            class="min-h-11 w-full rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            @click="confirmLog"
          >
            {{ submittingLog ? 'Guardando...' : `Agregar a ${selectedSlot}` }}
          </button>
        </div>

        <!-- Step 1: Search / Recent / Barcode -->
        <template v-else>
          <!-- Tabs -->
          <div class="grid grid-cols-3 border-b border-zinc-800 px-4 pt-2">
            <button
              type="button"
              class="border-b-2 pb-2.5 text-xs font-medium transition"
              :class="
                activeTab === 'search'
                  ? 'border-emerald-400 text-zinc-50'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              "
              @click="activeTab = 'search'"
            >
              Buscar
            </button>
            <button
              type="button"
              class="border-b-2 pb-2.5 text-xs font-medium transition"
              :class="
                activeTab === 'recent'
                  ? 'border-emerald-400 text-zinc-50'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              "
              @click="activeTab = 'recent'"
            >
              Recientes
            </button>
            <button
              type="button"
              class="border-b-2 pb-2.5 text-xs font-medium transition"
              :class="
                activeTab === 'barcode'
                  ? 'border-emerald-400 text-zinc-50'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              "
              @click="activeTab = 'barcode'"
            >
              Código de barras
            </button>
          </div>

          <!-- Tab: Search -->
          <div v-if="activeTab === 'search'" class="flex flex-1 flex-col overflow-hidden">
            <div class="border-b border-zinc-800/80 p-4">
              <input
                v-model="searchQuery"
                type="search"
                autofocus
                placeholder="Buscar alimento o receta (ej. pechuga, avena, huevo...)"
                class="min-h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              >
              <div v-if="searchQuery.trim().length >= 2" class="mt-2.5 flex items-center justify-between gap-2">
                <span class="text-[11px] text-zinc-500">
                  Resultados locales instantáneos
                </span>
                <button
                  type="button"
                  :disabled="loadingExternal"
                  class="rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
                  @click="runExplicitExternalSearch"
                >
                  {{
                    loadingExternal
                      ? 'Buscando en OFF / USDA...'
                      : 'Buscar en Open Food Facts / USDA'
                  }}
                </button>
              </div>
            </div>

            <div class="flex-1 divide-y divide-zinc-800/70 overflow-y-auto px-2 pb-4">
              <!-- Local skeleton -->
              <div v-if="loadingLocal" class="flex flex-col gap-2 p-3">
                <div v-for="i in 4" :key="i" class="h-12 animate-pulse rounded-lg bg-zinc-800/60" />
              </div>

              <!-- Local results -->
              <template v-else>
                <button
                  v-for="food in localResults"
                  :key="food.id"
                  type="button"
                  class="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-zinc-800/70"
                  @click="selectLocalFood(food)"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5">
                      <span class="truncate text-sm font-medium text-zinc-100">{{ food.name }}</span>
                      <span
                        v-if="food.isRecipe"
                        class="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
                      >
                        Receta
                      </span>
                      <span
                        v-if="!food.isVerified"
                        class="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                      >
                        Sin verificar
                      </span>
                    </div>
                    <p class="mt-0.5 truncate text-xs tabular-nums text-zinc-400">
                      <span v-if="food.brand">{{ food.brand }} · </span>
                      P {{ food.proteinPer100g }}g · C {{ food.carbsPer100g }}g · G {{ food.fatPer100g }}g
                    </p>
                  </div>
                  <div class="shrink-0 text-right tabular-nums">
                    <p class="text-sm font-semibold text-zinc-100">{{ Math.round(food.kcalPer100g) }}</p>
                    <p class="text-[10px] text-zinc-500">kcal / 100g</p>
                  </div>
                </button>

                <div
                  v-if="localResults.length === 0 && !externalSearched"
                  class="px-4 py-8 text-center"
                >
                  <p class="text-sm text-zinc-300">No encontramos ese alimento en tu base local.</p>
                  <p class="mt-1 text-xs text-zinc-500">
                    Probá con el botón "Buscar en Open Food Facts / USDA" o crealo en Recetas.
                  </p>
                </div>
              </template>

              <!-- External results section -->
              <div v-if="externalSearched" class="mt-2 pt-3">
                <p class="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">
                  Resultados externos (Open Food Facts / USDA)
                </p>

                <p v-if="externalNotice" class="px-3 py-2 text-xs text-amber-300">
                  {{ externalNotice }}
                </p>

                <div v-if="cachingExternal" class="px-3 py-3 text-xs text-emerald-400">
                  Normalizando y guardando en caché local...
                </div>

                <button
                  v-for="item in externalResults"
                  :key="`${item.source}-${item.externalId}`"
                  type="button"
                  :disabled="cachingExternal"
                  class="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-zinc-800/70 disabled:opacity-50"
                  @click="selectExternalCandidate(item)"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5">
                      <span class="truncate text-sm font-medium text-zinc-100">{{ item.name }}</span>
                      <span class="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                        {{ item.source }}
                      </span>
                      <span
                        v-if="!item.isVerified"
                        class="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                      >
                        Revisar kcal
                      </span>
                    </div>
                    <p class="mt-0.5 truncate text-xs tabular-nums text-zinc-400">
                      <span v-if="item.brand">{{ item.brand }} · </span>
                      P {{ item.proteinPer100g }}g · C {{ item.carbsPer100g }}g · G {{ item.fatPer100g }}g
                    </p>
                  </div>
                  <div class="shrink-0 text-right tabular-nums">
                    <p class="text-sm font-semibold text-zinc-100">{{ Math.round(item.kcalPer100g) }}</p>
                    <p class="text-[10px] text-zinc-500">kcal / 100g</p>
                  </div>
                </button>
              </div>
            </div>
          </div>

          <!-- Tab: Recent / Frequent -->
          <div v-else-if="activeTab === 'recent'" class="flex-1 divide-y divide-zinc-800/70 overflow-y-auto px-2 py-2">
            <div v-if="loadingRecent" class="flex flex-col gap-2 p-3">
              <div v-for="i in 4" :key="i" class="h-12 animate-pulse rounded-lg bg-zinc-800/60" />
            </div>

            <div v-else-if="recentFoods.length === 0" class="px-4 py-10 text-center">
              <p class="text-sm text-zinc-300">Aún no tenés alimentos recientes.</p>
              <p class="mt-1 text-xs text-zinc-500">
                Los alimentos que registres van a aparecer acá para cargarlos en 1 tap.
              </p>
            </div>

            <div
              v-for="food in recentFoods"
              :key="food.id"
              class="flex items-center justify-between gap-2 px-3 py-2.5"
            >
              <button
                type="button"
                class="min-w-0 flex-1 text-left"
                @click="selectLocalFood(food, food.lastQuantityG)"
              >
                <p class="truncate text-sm font-medium text-zinc-100">{{ food.name }}</p>
                <p class="mt-0.5 text-xs tabular-nums text-zinc-400">
                  Último: {{ food.lastQuantityG }} g · {{ food.usageCount }}x registrado
                </p>
              </button>
              <button
                type="button"
                :disabled="quickLoggingId === food.id"
                class="min-h-9 shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-semibold tabular-nums text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
                @click="quickLogRecent(food)"
              >
                {{ quickLoggingId === food.id ? '...' : `+ ${food.lastQuantityG} g` }}
              </button>
            </div>
          </div>

          <!-- Tab: Barcode Scanner -->
          <div v-else class="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            <BarcodeScanner @detected="handleBarcodeDetected" />
            <p v-if="loadingBarcode" class="text-center text-xs text-emerald-400">
              Buscando producto por código de barras...
            </p>
            <p v-if="barcodeMessage" class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              {{ barcodeMessage }}
            </p>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>
