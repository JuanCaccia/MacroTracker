<script setup lang="ts">
import {
  calculateMacrosForGrams,
  checkCaloricCoherence,
  estimateKcalFromMacros,
  normalizeToPer100g
} from '../../domain/nutrition'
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

const activeTab = ref<'search' | 'recent' | 'barcode' | 'quick'>('search')
const selectedSlot = ref(props.mealSlot)

// Search state
const searchQuery = ref('')
const localResults = ref<FoodItemDTO[]>([])
const loadingLocal = ref(false)
const externalResults = ref<NormalizedFoodCandidate[]>([])
const loadingExternal = ref(false)
const externalSearched = ref(false)
const externalAutoTriggered = ref(false)
const externalNotice = ref<string | null>(null)

// Recent state
const recentFoods = ref<RecentFoodItemDTO[]>([])
const loadingRecent = ref(false)
const quickLoggingId = ref<string | null>(null)

// Barcode state
const loadingBarcode = ref(false)
const barcodeMessage = ref<string | null>(null)
const notFoundBarcode = ref<string | null>(null)
const notFoundSources = ref<string[]>([])

// Selected food & live preview state
const selectedFood = ref<FoodItemDTO | null>(null)
const cachingExternal = ref(false)
const amountMode = ref<'grams' | 'serving'>('grams')
const gramsInput = ref<number>(100)
const selectedServingId = ref<string>('')
const servingsMultiplier = ref<number>(1)
const submittingLog = ref(false)

// Inline "Crear y registrar al vuelo" state
const creatingInline = ref(false)
const inlineName = ref('')
const inlineBrand = ref('')
const inlineBarcode = ref('')
const inlineInputMode = ref<'per100g' | 'perServing'>('per100g')
const inlineServingLabel = ref('1 porción')
const inlineServingGrams = ref<number | null>(30)
const inlineKcal = ref<number | null>(null)
const inlineProteinG = ref<number | null>(null)
const inlineCarbsG = ref<number | null>(null)
const inlineFatG = ref<number | null>(null)
const inlineFiberG = ref<number | null>(null)
const inlineLogGrams = ref<number>(100)
const inlineLogServings = ref<number>(1)
const submittingInline = ref(false)

// Quick Add (food_id = NULL) state
const quickName = ref('')
const quickKcal = ref<number | null>(null)
const quickProteinG = ref<number | null>(null)
const quickCarbsG = ref<number | null>(null)
const quickFatG = ref<number | null>(null)
const submittingQuick = ref(false)

let searchDebounce: ReturnType<typeof setTimeout> | null = null
let localSearchSeq = 0
let externalSearchSeq = 0

function formatSourceBadge(food: Pick<FoodItemDTO, 'isRecipe' | 'source'>): string {
  if (food.isRecipe) return 'Receta'
  if (food.source === 'EVERYDAY') return 'Cotidiano'
  return food.source
}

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

const inlineNormalizedPer100g = computed(() => {
  const kcal = inlineKcal.value ?? 0
  const proteinG = inlineProteinG.value ?? 0
  const carbsG = inlineCarbsG.value ?? 0
  const fatG = inlineFatG.value ?? 0
  const fiberG = inlineFiberG.value

  if (
    inlineInputMode.value === 'perServing' &&
    inlineServingGrams.value !== null &&
    Number.isFinite(inlineServingGrams.value) &&
    inlineServingGrams.value > 0
  ) {
    return normalizeToPer100g(
      { kcal, proteinG, carbsG, fatG, fiberG },
      inlineServingGrams.value
    )
  }

  return { kcal, proteinG, carbsG, fatG, fiberG }
})

const inlineHasMacrosInput = computed(() => {
  return (
    inlineKcal.value !== null &&
    inlineProteinG.value !== null &&
    inlineCarbsG.value !== null &&
    inlineFatG.value !== null
  )
})

const inlineCoherence = computed(() => {
  if (!inlineHasMacrosInput.value) return null
  return checkCaloricCoherence(inlineNormalizedPer100g.value)
})

const effectiveInlineLogGrams = computed(() => {
  if (inlineInputMode.value === 'perServing') {
    const sg = inlineServingGrams.value ?? 0
    const mult = inlineLogServings.value > 0 ? inlineLogServings.value : 0
    return sg > 0 && mult > 0 ? Number((sg * mult).toFixed(2)) : 0
  }
  return Number.isFinite(inlineLogGrams.value) && inlineLogGrams.value > 0 ? inlineLogGrams.value : 0
})

const inlineLogPreview = computed(() => {
  if (!inlineHasMacrosInput.value || effectiveInlineLogGrams.value <= 0) return null
  return calculateMacrosForGrams(inlineNormalizedPer100g.value, effectiveInlineLogGrams.value)
})

const quickEstimatedKcal = computed(() => {
  const p = quickProteinG.value ?? 0
  const c = quickCarbsG.value ?? 0
  const f = quickFatG.value ?? 0
  if (p <= 0 && c <= 0 && f <= 0) return null
  return Math.round(estimateKcalFromMacros(p, c, f))
})

const quickCoherence = computed(() => {
  if (quickKcal.value === null || quickEstimatedKcal.value === null) return null
  return checkCaloricCoherence({
    kcal: quickKcal.value,
    proteinG: quickProteinG.value ?? 0,
    carbsG: quickCarbsG.value ?? 0,
    fatG: quickFatG.value ?? 0
  })
})

const modalTitle = computed(() => {
  if (creatingInline.value) return 'Crear y registrar alimento'
  if (selectedFood.value) return 'Elegir cantidad'
  return 'Agregar alimento'
})

function resetInlineForm(prefill?: { name?: string; barcode?: string }) {
  inlineName.value = prefill?.name?.trim() ?? ''
  inlineBrand.value = ''
  inlineBarcode.value = prefill?.barcode?.trim() ?? ''
  inlineInputMode.value = 'per100g'
  inlineServingLabel.value = '1 porción'
  inlineServingGrams.value = 30
  inlineKcal.value = null
  inlineProteinG.value = null
  inlineCarbsG.value = null
  inlineFatG.value = null
  inlineFiberG.value = null
  inlineLogGrams.value = 100
  inlineLogServings.value = 1
}

function openInlineCreate(prefill?: { name?: string; barcode?: string }) {
  resetInlineForm(prefill)
  selectedFood.value = null
  creatingInline.value = true
}

function resetModalState() {
  selectedSlot.value = props.mealSlot
  selectedFood.value = null
  creatingInline.value = false
  activeTab.value = 'search'
  searchQuery.value = ''
  externalResults.value = []
  externalSearched.value = false
  externalAutoTriggered.value = false
  externalNotice.value = null
  barcodeMessage.value = null
  notFoundBarcode.value = null
  notFoundSources.value = []
  amountMode.value = 'grams'
  gramsInput.value = 100
  selectedServingId.value = ''
  servingsMultiplier.value = 1
  quickName.value = ''
  quickKcal.value = null
  quickProteinG.value = null
  quickCarbsG.value = null
  quickFatG.value = null
  resetInlineForm()
}

async function fetchLocalFoods(q: string) {
  const seq = ++localSearchSeq
  const trimmed = q.trim()
  loadingLocal.value = true
  try {
    const res = await $fetch<{ items: FoodItemDTO[] }>('/api/foods/search', {
      query: { q: trimmed, limit: 20 }
    })
    if (seq !== localSearchSeq) return
    localResults.value = res.items

    // Automatic OFF fallback when local search returns 0 matches for queries >= 3 chars
    if (res.items.length === 0 && trimmed.length >= 3 && !externalSearched.value) {
      await runExternalSearch({ source: 'OFF', auto: true, expectedQuery: trimmed })
    }
  } catch {
    if (seq === localSearchSeq) {
      toast.error('No se pudo buscar en el catálogo local.')
    }
  } finally {
    if (seq === localSearchSeq) {
      loadingLocal.value = false
    }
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

async function runExternalSearch(options: {
  source?: 'all' | 'OFF' | 'USDA'
  auto?: boolean
  expectedQuery?: string
} = {}) {
  const q = (options.expectedQuery ?? searchQuery.value).trim()
  if (!q) return

  const seq = ++externalSearchSeq
  loadingExternal.value = true
  externalSearched.value = true
  externalAutoTriggered.value = Boolean(options.auto)
  externalNotice.value = null

  try {
    const res = await $fetch<{
      items: NormalizedFoodCandidate[]
      sources: Array<{ source: string; configured: boolean; ok: boolean; error?: string }>
    }>('/api/foods/external/search', {
      query: { q, source: options.source ?? 'all', limit: 10 }
    })
    if (seq !== externalSearchSeq || searchQuery.value.trim() !== q) return

    externalResults.value = res.items
    const failed = res.sources.filter((s) => s.configured && !s.ok)
    if (failed.length > 0 && res.items.length === 0) {
      externalNotice.value = `No pudimos obtener respuesta de ${failed.map((f) => f.source).join(', ')}. Podés crearlo al vuelo abajo.`
    } else if (failed.length > 0) {
      externalNotice.value = `Algunas fuentes externas no respondieron (${failed.map((f) => f.source).join(', ')}).`
    } else if (res.items.length === 0) {
      externalNotice.value =
        options.source === 'OFF'
          ? 'Sin resultados en Open Food Facts para esta búsqueda.'
          : 'Sin resultados en Open Food Facts ni USDA para esta búsqueda.'
    }
  } catch {
    if (seq === externalSearchSeq) {
      externalNotice.value = 'Error al consultar las APIs externas.'
    }
  } finally {
    if (seq === externalSearchSeq) {
      loadingExternal.value = false
    }
  }
}

function selectLocalFood(food: FoodItemDTO, initialGrams?: number) {
  creatingInline.value = false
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
  notFoundBarcode.value = null
  notFoundSources.value = []
  try {
    const res = await $fetch<{
      food: FoodItemDTO
      fromCache: boolean
      source: string
    }>(`/api/foods/barcode/${encodeURIComponent(barcode)}`)
    selectLocalFood(res.food)
    toast.success(
      res.fromCache
        ? `Encontrado en catálogo local (${barcode}).`
        : `Importado desde ${res.source} y cacheado (${barcode}).`
    )
  } catch (err: unknown) {
    const fetchErr = err as {
      statusCode?: number
      data?: { data?: { barcode?: string; attemptedSources?: string[] }; barcode?: string; attemptedSources?: string[] }
    }
    const payload = fetchErr?.data?.data ?? fetchErr?.data
    notFoundBarcode.value = payload?.barcode ?? barcode
    notFoundSources.value = Array.isArray(payload?.attemptedSources) ? payload.attemptedSources : []

    const sourcesHint =
      notFoundSources.value.length > 0
        ? ` (consultado en: ${notFoundSources.value.join(' → ')})`
        : ''
    barcodeMessage.value = `No se encontró el código ${notFoundBarcode.value}${sourcesHint}. Podés cargarlo ahora mismo y registrarlo en 1 paso.`
  } finally {
    loadingBarcode.value = false
  }
}

async function submitInlineCreateAndLog() {
  const name = inlineName.value.trim()
  if (!name) {
    toast.error('Ingresá un nombre para el alimento.')
    return
  }
  if (
    inlineKcal.value === null ||
    inlineProteinG.value === null ||
    inlineCarbsG.value === null ||
    inlineFatG.value === null
  ) {
    toast.error('Completá calorías, proteínas, carbohidratos y grasas.')
    return
  }
  if (
    inlineKcal.value < 0 ||
    inlineProteinG.value < 0 ||
    inlineCarbsG.value < 0 ||
    inlineFatG.value < 0
  ) {
    toast.error('Los valores nutricionales no pueden ser negativos.')
    return
  }
  if (
    inlineInputMode.value === 'perServing' &&
    (!inlineServingGrams.value || inlineServingGrams.value <= 0)
  ) {
    toast.error('Indicá los gramos de la porción.')
    return
  }
  if (effectiveInlineLogGrams.value <= 0) {
    toast.error('Indicá una cantidad mayor a 0 para registrar.')
    return
  }

  submittingInline.value = true
  try {
    const createBody: Record<string, unknown> = {
      name,
      brand: inlineBrand.value.trim() || null,
      barcode: inlineBarcode.value.trim() || null,
      inputMode: inlineInputMode.value,
      kcal: inlineKcal.value,
      proteinG: inlineProteinG.value,
      carbsG: inlineCarbsG.value,
      fatG: inlineFatG.value,
      fiberG: inlineFiberG.value !== null && Number.isFinite(inlineFiberG.value) ? inlineFiberG.value : null
    }

    if (inlineInputMode.value === 'perServing') {
      createBody.servingGrams = inlineServingGrams.value
      createBody.servingLabel = inlineServingLabel.value.trim() || '1 porción'
    }

    const created = await $fetch<{ food: FoodItemDTO }>('/api/foods', {
      method: 'POST',
      body: createBody
    })

    const createdServing = created.food.servings[0]
    const logBody =
      inlineInputMode.value === 'perServing' && createdServing
        ? {
            loggedDate: props.loggedDate,
            mealSlot: selectedSlot.value,
            foodId: created.food.id,
            servingId: createdServing.id,
            servingsCount: inlineLogServings.value
          }
        : {
            loggedDate: props.loggedDate,
            mealSlot: selectedSlot.value,
            foodId: created.food.id,
            quantityG: effectiveInlineLogGrams.value
          }

    await $fetch('/api/diary/logs', {
      method: 'POST',
      body: logBody
    })

    toast.success(`Creado y registrado ${created.food.name} en ${selectedSlot.value}.`)
    emit('logged')
    emit('close')
  } catch (err: unknown) {
    const msg =
      (err as { data?: { statusMessage?: string }; statusMessage?: string })?.data?.statusMessage ||
      (err as { statusMessage?: string })?.statusMessage ||
      'No se pudo crear y registrar el alimento.'
    toast.error(msg)
  } finally {
    submittingInline.value = false
  }
}

async function submitQuickAdd() {
  if (quickKcal.value === null || !Number.isFinite(quickKcal.value) || quickKcal.value < 0) {
    toast.error('Ingresá las calorías estimadas (0 o más).')
    return
  }

  submittingQuick.value = true
  try {
    const label = quickName.value.trim() || 'Carga rápida'
    await $fetch('/api/diary/logs', {
      method: 'POST',
      body: {
        quickAdd: true,
        loggedDate: props.loggedDate,
        mealSlot: selectedSlot.value,
        name: label,
        kcal: quickKcal.value,
        proteinG: quickProteinG.value ?? 0,
        carbsG: quickCarbsG.value ?? 0,
        fatG: quickFatG.value ?? 0
      }
    })
    toast.success(`Carga rápida "${label}" registrada en ${selectedSlot.value}.`)
    emit('logged')
    emit('close')
  } catch {
    toast.error('No se pudo guardar la carga rápida.')
  } finally {
    submittingQuick.value = false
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

function goBackFromSubView() {
  creatingInline.value = false
  selectedFood.value = null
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
  externalSearchSeq += 1
  externalResults.value = []
  externalSearched.value = false
  externalAutoTriggered.value = false
  externalNotice.value = null
  loadingExternal.value = false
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
              v-if="selectedFood || creatingInline"
              type="button"
              class="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="Volver"
              @click="goBackFromSubView"
            >
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 id="add-food-modal-title" class="text-base font-semibold text-zinc-50">
              {{ modalTitle }}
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

        <!-- Subview A: Inline Create & Log Food -->
        <form
          v-if="creatingInline"
          class="flex flex-1 flex-col gap-4 overflow-y-auto p-4"
          @submit.prevent="submitInlineCreateAndLog"
        >
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-2">
              Nombre del alimento *
              <input
                v-model="inlineName"
                type="text"
                required
                maxlength="255"
                placeholder="Ej. Pasta de maní Le-Fit"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              >
            </label>

            <label class="flex flex-col gap-1 text-xs text-zinc-400">
              Marca (opcional)
              <input
                v-model="inlineBrand"
                type="text"
                maxlength="150"
                placeholder="Ej. La Serenísima"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              >
            </label>

            <label class="flex flex-col gap-1 text-xs text-zinc-400">
              Código de barras (opcional)
              <input
                v-model="inlineBarcode"
                type="text"
                inputmode="numeric"
                maxlength="14"
                placeholder="Ej. 7790742351109"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              >
            </label>
          </div>

          <!-- Input Mode: per 100g vs per serving -->
          <div class="grid grid-cols-2 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              class="min-h-9 rounded-md text-xs font-medium transition"
              :class="
                inlineInputMode === 'per100g'
                  ? 'bg-zinc-800 text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              "
              @click="inlineInputMode = 'per100g'"
            >
              Valores por 100 g
            </button>
            <button
              type="button"
              class="min-h-9 rounded-md text-xs font-medium transition"
              :class="
                inlineInputMode === 'perServing'
                  ? 'bg-zinc-800 text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              "
              @click="inlineInputMode = 'perServing'"
            >
              Valores por porción
            </button>
          </div>

          <div v-if="inlineInputMode === 'perServing'" class="grid grid-cols-2 gap-3">
            <label class="flex flex-col gap-1 text-xs text-zinc-400">
              Nombre de porción
              <input
                v-model="inlineServingLabel"
                type="text"
                maxlength="100"
                placeholder="Ej. 1 cucharada"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
            <label class="flex flex-col gap-1 text-xs text-zinc-400">
              Gramos por porción *
              <input
                v-model.number="inlineServingGrams"
                type="number"
                inputmode="decimal"
                step="0.5"
                min="1"
                required
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
          </div>

          <!-- Macros grid -->
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label class="flex flex-col gap-1 text-xs text-zinc-400">
              Kcal *
              <input
                v-model.number="inlineKcal"
                type="number"
                inputmode="decimal"
                step="0.1"
                min="0"
                required
                placeholder="0"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
            <label class="flex flex-col gap-1 text-xs text-sky-400">
              Proteínas (g) *
              <input
                v-model.number="inlineProteinG"
                type="number"
                inputmode="decimal"
                step="0.1"
                min="0"
                required
                placeholder="0"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
            <label class="flex flex-col gap-1 text-xs text-amber-400">
              Carbos (g) *
              <input
                v-model.number="inlineCarbsG"
                type="number"
                inputmode="decimal"
                step="0.1"
                min="0"
                required
                placeholder="0"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
            <label class="flex flex-col gap-1 text-xs text-rose-400">
              Grasas (g) *
              <input
                v-model.number="inlineFatG"
                type="number"
                inputmode="decimal"
                step="0.1"
                min="0"
                required
                placeholder="0"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
            <label class="col-span-2 flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-1">
              Fibra (g)
              <input
                v-model.number="inlineFiberG"
                type="number"
                inputmode="decimal"
                step="0.1"
                min="0"
                placeholder="-"
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </label>
          </div>

          <!-- Normalized 100g hint when perServing -->
          <p
            v-if="inlineInputMode === 'perServing' && inlineHasMacrosInput && inlineServingGrams && inlineServingGrams > 0"
            class="text-[11px] tabular-nums text-zinc-400"
          >
            Normalizado a 100 g: {{ Math.round(inlineNormalizedPer100g.kcal) }} kcal · P {{ inlineNormalizedPer100g.proteinG }}g · C {{ inlineNormalizedPer100g.carbsG }}g · G {{ inlineNormalizedPer100g.fatG }}g
          </p>

          <!-- Soft caloric coherence alert -->
          <div
            v-if="inlineCoherence && !inlineCoherence.isCoherent"
            class="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            Aviso de coherencia: 4P + 4C + 9G da ~{{ Math.round(inlineCoherence.expectedKcal) }} kcal / 100 g vs {{ Math.round(inlineCoherence.declaredKcal) }} kcal declaradas. Podés guardarlo igual si coincide con la etiqueta.
          </div>

          <!-- Quantity to log immediately -->
          <div class="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label
                v-if="inlineInputMode === 'perServing'"
                class="flex items-center gap-2 text-xs text-zinc-300"
              >
                Porciones a registrar ahora:
                <input
                  v-model.number="inlineLogServings"
                  type="number"
                  inputmode="decimal"
                  step="0.25"
                  min="0.1"
                  class="h-9 w-20 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
              </label>
              <label v-else class="flex items-center gap-2 text-xs text-zinc-300">
                Cantidad a registrar ahora (g):
                <input
                  v-model.number="inlineLogGrams"
                  type="number"
                  inputmode="decimal"
                  step="5"
                  min="1"
                  class="h-9 w-24 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
              </label>

              <span v-if="inlineLogPreview" class="text-xs font-semibold tabular-nums text-emerald-400">
                {{ Math.round(inlineLogPreview.kcal) }} kcal ({{ effectiveInlineLogGrams }} g)
              </span>
            </div>
          </div>

          <button
            type="submit"
            :disabled="submittingInline"
            class="min-h-11 w-full rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {{ submittingInline ? 'Guardando y registrando...' : `Crear y agregar a ${selectedSlot}` }}
          </button>
        </form>

        <!-- Subview B: Quantity & Live Macro Preview -->
        <div v-else-if="selectedFood" class="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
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
                {{ formatSourceBadge(selectedFood) }}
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

        <!-- Step 1: Search / Recent / Barcode / Quick Add -->
        <template v-else>
          <!-- Tabs -->
          <div class="grid grid-cols-4 border-b border-zinc-800 px-3 pt-2">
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
              Código
            </button>
            <button
              type="button"
              class="border-b-2 pb-2.5 text-xs font-medium transition"
              :class="
                activeTab === 'quick'
                  ? 'border-emerald-400 text-zinc-50'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              "
              @click="activeTab = 'quick'"
            >
              Carga rápida
            </button>
          </div>

          <!-- Tab: Search -->
          <div v-if="activeTab === 'search'" class="flex flex-1 flex-col overflow-hidden">
            <div class="border-b border-zinc-800/80 p-4">
              <input
                v-model="searchQuery"
                type="search"
                autofocus
                placeholder="Buscar alimento o receta (ej. pasta de maní, pechuga, atún...)"
                class="min-h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              >
              <div v-if="searchQuery.trim().length >= 2" class="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  class="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                  @click="openInlineCreate({ name: searchQuery })"
                >
                  + Crear "{{ searchQuery.trim() }}"
                </button>
                <button
                  type="button"
                  :disabled="loadingExternal"
                  class="rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
                  @click="runExternalSearch({ source: 'all', auto: false })"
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
                  v-if="localResults.length === 0 && !externalSearched && !loadingExternal"
                  class="px-4 py-8 text-center"
                >
                  <p class="text-sm text-zinc-300">No encontramos ese alimento en tu base local.</p>
                  <div class="mt-3 flex flex-wrap justify-center gap-2">
                    <button
                      v-if="searchQuery.trim().length >= 2"
                      type="button"
                      class="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                      @click="openInlineCreate({ name: searchQuery })"
                    >
                      + Crear "{{ searchQuery.trim() }}"
                    </button>
                    <button
                      v-if="searchQuery.trim().length >= 2"
                      type="button"
                      class="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      @click="runExternalSearch({ source: 'all', auto: false })"
                    >
                      Buscar en OFF / USDA
                    </button>
                  </div>
                </div>
              </template>

              <!-- External results section -->
              <div v-if="externalSearched || loadingExternal" class="mt-2 pt-3">
                <p class="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">
                  {{
                    externalAutoTriggered
                      ? 'Fallback automático (Open Food Facts)'
                      : 'Resultados externos (Open Food Facts / USDA)'
                  }}
                </p>

                <div v-if="loadingExternal" class="flex flex-col gap-2 px-3 py-2">
                  <p class="text-xs text-emerald-400">
                    {{
                      externalAutoTriggered
                        ? 'Sin resultados locales. Buscando automáticamente en Open Food Facts...'
                        : 'Consultando fuentes externas...'
                    }}
                  </p>
                  <div v-for="i in 2" :key="i" class="h-11 animate-pulse rounded-lg bg-zinc-800/60" />
                </div>

                <template v-else>
                  <div v-if="externalNotice" class="px-3 py-2">
                    <p class="text-xs text-amber-300">
                      {{ externalNotice }}
                    </p>
                    <button
                      v-if="externalResults.length === 0 && searchQuery.trim().length >= 2"
                      type="button"
                      class="mt-2.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                      @click="openInlineCreate({ name: searchQuery })"
                    >
                      + Crear "{{ searchQuery.trim() }}" y registrar
                    </button>
                  </div>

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
                          Revisar macros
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
                </template>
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
          <div v-else-if="activeTab === 'barcode'" class="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            <BarcodeScanner @detected="handleBarcodeDetected" />
            <p v-if="loadingBarcode" class="text-center text-xs text-emerald-400">
              Buscando producto en catálogo local y fuentes externas...
            </p>
            <div
              v-if="barcodeMessage"
              class="flex flex-col gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200"
            >
              <p>{{ barcodeMessage }}</p>
              <button
                v-if="notFoundBarcode"
                type="button"
                class="min-h-10 w-full rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                @click="openInlineCreate({ barcode: notFoundBarcode })"
              >
                + Cargar código {{ notFoundBarcode }}
              </button>
            </div>
          </div>

          <!-- Tab: Quick Add (food_id = NULL) -->
          <form
            v-else
            class="flex flex-1 flex-col gap-4 overflow-y-auto p-4"
            @submit.prevent="submitQuickAdd"
          >
            <p class="text-xs text-zinc-400">
              Registrá calorías y macros estimados directo en tu diario sin ensuciar el catálogo de alimentos.
            </p>

            <label class="flex flex-col gap-1 text-xs text-zinc-400">
              Descripción (opcional)
              <input
                v-model="quickName"
                type="text"
                maxlength="255"
                placeholder="Ej. Almuerzo afuera, asado con amigos..."
                class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              >
            </label>

            <div class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <label class="text-xs text-zinc-400" for="quick-kcal-input">Calorías (kcal) *</label>
                <button
                  v-if="quickEstimatedKcal !== null"
                  type="button"
                  class="text-[11px] font-medium text-emerald-400 hover:text-emerald-300"
                  @click="quickKcal = quickEstimatedKcal"
                >
                  Usar estimación ({{ quickEstimatedKcal }} kcal)
                </button>
              </div>
              <input
                id="quick-kcal-input"
                v-model.number="quickKcal"
                type="number"
                inputmode="decimal"
                step="1"
                min="0"
                required
                placeholder="Ej. 450"
                class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-base font-medium tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
            </div>

            <div class="grid grid-cols-3 gap-3">
              <label class="flex flex-col gap-1 text-xs text-sky-400">
                Proteínas (g)
                <input
                  v-model.number="quickProteinG"
                  type="number"
                  inputmode="decimal"
                  step="0.5"
                  min="0"
                  placeholder="0"
                  class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
              </label>
              <label class="flex flex-col gap-1 text-xs text-amber-400">
                Carbos (g)
                <input
                  v-model.number="quickCarbsG"
                  type="number"
                  inputmode="decimal"
                  step="0.5"
                  min="0"
                  placeholder="0"
                  class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
              </label>
              <label class="flex flex-col gap-1 text-xs text-rose-400">
                Grasas (g)
                <input
                  v-model.number="quickFatG"
                  type="number"
                  inputmode="decimal"
                  step="0.5"
                  min="0"
                  placeholder="0"
                  class="min-h-10 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
              </label>
            </div>

            <div
              v-if="quickCoherence && !quickCoherence.isCoherent"
              class="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              Nota: los macros ingresados suman ~{{ Math.round(quickCoherence.expectedKcal) }} kcal (vs {{ Math.round(quickCoherence.declaredKcal) }} kcal).
            </div>

            <button
              type="submit"
              :disabled="submittingQuick"
              class="min-h-11 w-full rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {{ submittingQuick ? 'Registrando...' : `Registrar carga rápida en ${selectedSlot}` }}
            </button>
          </form>
        </template>
      </div>
    </div>
  </Teleport>
</template>
