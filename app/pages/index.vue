<script setup lang="ts">
import { addDays } from '../../domain/date'
import type { CalendarDate } from '../../domain/types'
import type { DiaryDayDTO, FoodLogDTO } from '../../server/utils/tracker-types'
import { formatCalendarDateLabel, getLocalTodayDate } from '../utils/local-date'

const toast = useToast()

const today = ref<CalendarDate>(getLocalTodayDate())
const selectedDate = ref<CalendarDate>(today.value)

const diary = ref<DiaryDayDTO | null>(null)
const loading = ref(true)
const loadError = ref<string | null>(null)

// Quick weight input
const weightInput = ref<string>('')
const savingWeight = ref(false)

// Add food modal
const modalOpen = ref(false)
const modalSlot = ref<string>('Desayuno')

// Inline log editing
const editingLogId = ref<string | null>(null)
const editQuantityG = ref<number>(100)
const editMealSlot = ref<string>('')
const savingEdit = ref(false)
const deletingLogId = ref<string | null>(null)

const dateLabel = computed(() => formatCalendarDateLabel(selectedDate.value, today.value))
const isToday = computed(() => selectedDate.value === today.value)

const caloriesProgress = computed(() => {
  const consumed = diary.value?.summary.totals.kcal ?? 0
  const target = diary.value?.activeGoal?.targetKcal ?? 0
  const remaining = target > 0 ? Math.round(target - consumed) : 0
  const pct = target > 0 ? Math.min(Math.max((consumed / target) * 100, 0), 100) : 0
  return {
    consumed: Math.round(consumed),
    target: Math.round(target),
    remaining,
    pct,
    isOver: target > 0 && consumed > target
  }
})

async function fetchDiary(date: CalendarDate) {
  loading.value = true
  loadError.value = null
  try {
    const data = await $fetch<DiaryDayDTO>(`/api/diary/${date}`)
    diary.value = data
    weightInput.value = data.weightLog ? String(data.weightLog.weightKg) : ''
  } catch (error) {
    loadError.value =
      error instanceof Error
        ? error.message
        : 'No se pudo cargar el diario. Verificá que PostgreSQL esté activo.'
  } finally {
    loading.value = false
  }
}

function goPrevDay() {
  selectedDate.value = addDays(selectedDate.value, -1)
}

function goNextDay() {
  selectedDate.value = addDays(selectedDate.value, 1)
}

function goToday() {
  today.value = getLocalTodayDate()
  selectedDate.value = today.value
}

function onNativeDateChange(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    selectedDate.value = value
  }
}

function openAddModal(slot: string) {
  modalSlot.value = slot
  modalOpen.value = true
}

async function saveQuickWeight() {
  const parsed = Number(weightInput.value.replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= 500) {
    toast.error('Ingresá un peso válido en kg (ej. 78.4).')
    return
  }

  savingWeight.value = true
  try {
    await $fetch(`/api/weight/${selectedDate.value}`, {
      method: 'PUT',
      body: { weightKg: parsed }
    })
    toast.success(`Peso guardado (${parsed.toFixed(1)} kg).`)
    await fetchDiary(selectedDate.value)
  } catch {
    toast.error('No se pudo guardar el peso.')
  } finally {
    savingWeight.value = false
  }
}

function startEditLog(log: FoodLogDTO) {
  editingLogId.value = log.id
  editQuantityG.value = log.quantityG
  editMealSlot.value = log.mealSlot
}

function cancelEditLog() {
  editingLogId.value = null
}

async function saveEditLog(logId: string) {
  if (!Number.isFinite(editQuantityG.value) || editQuantityG.value <= 0) {
    toast.error('La cantidad en gramos debe ser mayor a 0.')
    return
  }

  savingEdit.value = true
  try {
    await $fetch(`/api/diary/logs/${logId}`, {
      method: 'PATCH',
      body: {
        quantityG: editQuantityG.value,
        mealSlot: editMealSlot.value
      }
    })
    editingLogId.value = null
    toast.success('Registro actualizado.')
    await fetchDiary(selectedDate.value)
  } catch {
    toast.error('No se pudo actualizar el registro.')
  } finally {
    savingEdit.value = false
  }
}

async function removeLog(log: FoodLogDTO) {
  deletingLogId.value = log.id
  try {
    await $fetch(`/api/diary/logs/${log.id}`, { method: 'DELETE' })
    toast.info(`Eliminado ${log.foodNameSnapshot}.`)
    await fetchDiary(selectedDate.value)
  } catch {
    toast.error('No se pudo eliminar el registro.')
  } finally {
    deletingLogId.value = null
  }
}

watch(selectedDate, (newDate) => {
  editingLogId.value = null
  fetchDiary(newDate)
})

onMounted(() => {
  today.value = getLocalTodayDate()
  selectedDate.value = today.value
  fetchDiary(selectedDate.value)
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <!-- Date Navigation Header -->
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-50"
          aria-label="Día anterior"
          @click="goPrevDay"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <div class="relative">
          <label class="sr-only" for="diary-date-picker">Seleccionar fecha</label>
          <div
            class="flex min-h-10 items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 text-sm font-semibold text-zinc-100"
          >
            <span>{{ dateLabel }}</span>
            <span class="text-xs font-normal tabular-nums text-zinc-500">{{ selectedDate }}</span>
            <input
              id="diary-date-picker"
              type="date"
              :value="selectedDate"
              class="absolute inset-0 cursor-pointer opacity-0"
              @change="onNativeDateChange"
            >
          </div>
        </div>

        <button
          type="button"
          class="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-50"
          aria-label="Día siguiente"
          @click="goNextDay"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>

        <button
          v-if="!isToday"
          type="button"
          class="ml-1 min-h-10 rounded-lg border border-zinc-800 px-3 text-xs font-medium text-emerald-400 transition hover:bg-zinc-900"
          @click="goToday"
        >
          Hoy
        </button>
      </div>

      <!-- Discreet Quick Weight Input -->
      <form class="flex items-center gap-1.5" @submit.prevent="saveQuickWeight">
        <label for="quick-weight-input" class="text-xs text-zinc-400">Peso</label>
        <div class="relative flex items-center">
          <input
            id="quick-weight-input"
            v-model="weightInput"
            type="text"
            inputmode="decimal"
            placeholder="0.0"
            class="h-9 w-20 rounded-lg border border-zinc-800 bg-zinc-900 pr-7 pl-2.5 text-right text-sm tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          >
          <span class="pointer-events-none absolute right-2 text-xs text-zinc-500">kg</span>
        </div>
        <button
          type="submit"
          :disabled="savingWeight || !weightInput.trim()"
          class="h-9 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
        >
          {{ savingWeight ? '...' : 'Guardar' }}
        </button>
      </form>
    </header>

    <!-- Error state -->
    <div
      v-if="loadError"
      class="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
    >
      <p>{{ loadError }}</p>
      <button
        type="button"
        class="mt-3 rounded-lg border border-rose-400/40 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/20"
        @click="fetchDiary(selectedDate)"
      >
        Reintentar
      </button>
    </div>

    <!-- Loading skeleton -->
    <div v-else-if="loading && !diary" class="flex flex-col gap-4">
      <div class="h-44 animate-pulse rounded-2xl bg-zinc-900/80" />
      <div v-for="i in 3" :key="i" class="h-24 animate-pulse rounded-xl bg-zinc-900/60" />
    </div>

    <template v-else-if="diary">
      <!-- Onboarding empty-profile callout -->
      <section
        v-if="diary.needsOnboarding"
        class="flex flex-col gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <h1 class="text-sm font-semibold text-emerald-200">
            Configurá tu perfil y meta nutricional
          </h1>
          <p class="mt-0.5 text-xs text-emerald-100/80">
            Cargá tu biometría y objetivo (déficit, volumen, mantenimiento o recomposición) para activar las metas diarias y el TDEE adaptativo.
          </p>
        </div>
        <NuxtLink
          to="/perfil"
          class="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          Ir a Perfil y Metas
        </NuxtLink>
      </section>

      <!-- Daily Nutrition Summary -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-5">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-xs text-zinc-400">Calorías del día</p>
            <div class="mt-1 flex items-baseline gap-2 tabular-nums">
              <span class="text-3xl font-semibold tracking-tight text-zinc-50">
                {{ caloriesProgress.consumed }}
              </span>
              <span v-if="caloriesProgress.target > 0" class="text-sm text-zinc-400">
                / {{ caloriesProgress.target }} kcal
              </span>
              <span v-else class="text-sm text-zinc-400">kcal</span>
            </div>
          </div>

          <div v-if="caloriesProgress.target > 0" class="text-right tabular-nums">
            <p class="text-xs text-zinc-400">
              {{ caloriesProgress.isOver ? 'Excedente' : 'Restantes' }}
            </p>
            <p
              class="mt-0.5 text-lg font-semibold"
              :class="caloriesProgress.isOver ? 'text-rose-400' : 'text-emerald-400'"
            >
              {{
                caloriesProgress.isOver
                  ? `+${Math.abs(caloriesProgress.remaining)}`
                  : caloriesProgress.remaining
              }}
              <span class="text-xs font-normal text-zinc-400">kcal</span>
            </p>
          </div>
        </div>

        <!-- Primary Calorie Bar -->
        <div class="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            class="h-full rounded-full transition-[width] duration-200 ease-out"
            :class="caloriesProgress.isOver ? 'bg-rose-400' : 'bg-emerald-400'"
            :style="{ width: `${caloriesProgress.pct}%` }"
          />
        </div>

        <!-- 3 Horizontal Macro Progress Bars -->
        <div class="mt-5 grid gap-3.5 sm:grid-cols-3">
          <MacroProgressBar
            label="Proteínas"
            :consumed="diary.summary.totals.proteinG"
            :target="diary.activeGoal?.targetProteinG ?? null"
            color="sky"
          />
          <MacroProgressBar
            label="Carbohidratos"
            :consumed="diary.summary.totals.carbsG"
            :target="diary.activeGoal?.targetCarbsG ?? null"
            color="amber"
          />
          <MacroProgressBar
            label="Grasas"
            :consumed="diary.summary.totals.fatG"
            :target="diary.activeGoal?.targetFatG ?? null"
            color="rose"
          />
        </div>
      </section>

      <!-- Dynamic Meal Slot Blocks -->
      <section class="flex flex-col gap-4">
        <article
          v-for="block in diary.blocks"
          :key="block.mealSlot"
          class="overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/40"
        >
          <header class="flex items-center justify-between gap-3 border-b border-zinc-800/70 px-4 py-3">
            <div>
              <h2 class="text-sm font-semibold text-zinc-100">{{ block.mealSlot }}</h2>
              <p class="mt-0.5 text-xs tabular-nums text-zinc-400">
                <strong class="font-medium text-zinc-200">{{ Math.round(block.subtotal.kcal) }} kcal</strong>
                · P {{ Math.round(block.subtotal.proteinG) }}g · C {{ Math.round(block.subtotal.carbsG) }}g · G {{ Math.round(block.subtotal.fatG) }}g
              </p>
            </div>
            <button
              type="button"
              class="min-h-9 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-emerald-400 transition hover:border-emerald-500/40 hover:bg-zinc-800"
              @click="openAddModal(block.mealSlot)"
            >
              + Agregar
            </button>
          </header>

          <div v-if="block.items.length === 0" class="px-4 py-4 text-xs text-zinc-500">
            Sin alimentos registrados en {{ block.mealSlot.toLowerCase() }}.
          </div>

          <ul v-else class="divide-y divide-zinc-800/60">
            <li
              v-for="item in block.items"
              :key="item.id"
              class="px-4 py-3"
            >
              <!-- Inline edit mode -->
              <form
                v-if="editingLogId === item.id"
                class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
                @submit.prevent="saveEditLog(item.id)"
              >
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium text-zinc-100">
                    {{ item.foodNameSnapshot }}
                  </p>
                  <div class="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      v-model.number="editQuantityG"
                      type="number"
                      inputmode="decimal"
                      step="1"
                      min="1"
                      aria-label="Cantidad en gramos"
                      class="h-9 w-24 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    >
                    <span class="text-xs text-zinc-400">g</span>
                    <select
                      v-model="editMealSlot"
                      aria-label="Mover a comida"
                      class="h-9 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
                    >
                      <option v-for="slot in diary.mealSlots" :key="slot" :value="slot">
                        {{ slot }}
                      </option>
                    </select>
                  </div>
                </div>
                <div class="flex items-center gap-2">
                  <button
                    type="submit"
                    :disabled="savingEdit"
                    class="h-9 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    Guardar
                  </button>
                  <button
                    type="button"
                    class="h-9 rounded-lg border border-zinc-700 px-3 text-xs text-zinc-300 hover:bg-zinc-800"
                    @click="cancelEditLog"
                  >
                    Cancelar
                  </button>
                </div>
              </form>

              <!-- Default display mode -->
              <div v-else class="flex items-center justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <p class="truncate text-sm font-medium text-zinc-100">
                      {{ item.foodNameSnapshot }}
                    </p>
                    <span
                      v-if="!item.foodId"
                      class="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400"
                    >
                      Rápida
                    </span>
                  </div>
                  <p class="mt-0.5 text-xs tabular-nums text-zinc-400">
                    <span v-if="item.foodId">{{ item.quantityG }} g · </span>P {{ item.proteinSnapshot }}g · C {{ item.carbsSnapshot }}g · G {{ item.fatSnapshot }}g
                  </p>
                </div>

                <div class="flex shrink-0 items-center gap-2">
                  <span class="text-sm font-semibold tabular-nums text-zinc-100">
                    {{ Math.round(item.kcalSnapshot) }}
                    <span class="text-[11px] font-normal text-zinc-500">kcal</span>
                  </span>

                  <button
                    type="button"
                    class="rounded-md p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                    aria-label="Editar registro"
                    @click="startEditLog(item)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    :disabled="deletingLogId === item.id"
                    class="rounded-md p-1.5 text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
                    aria-label="Eliminar registro"
                    @click="removeLog(item)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
                    </svg>
                  </button>
                </div>
              </div>
            </li>
          </ul>
        </article>
      </section>
    </template>

    <AddFoodModal
      :open="modalOpen"
      :logged-date="selectedDate"
      :meal-slot="modalSlot"
      :available-slots="diary?.mealSlots ?? ['Desayuno', 'Almuerzo', 'Merienda', 'Cena']"
      @close="modalOpen = false"
      @logged="fetchDiary(selectedDate)"
    />
  </div>
</template>
