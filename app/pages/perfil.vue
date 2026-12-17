<script setup lang="ts">
import {
  calculateBiometricsEnergy,
  calculateNutritionGoalTargets
} from '../../domain/energy'
import { checkCaloricCoherence } from '../../domain/nutrition'
import type { ActivityLevel, GoalType, Sex } from '../../domain/types'
import {
  DEFAULT_MEAL_SLOTS,
  type NutritionGoalDTO,
  type UserProfileDTO,
  type WeightLogDTO
} from '../../server/utils/tracker-types'
import { getLocalTodayDate } from '../utils/local-date'

const toast = useToast()
const { user, clear } = useUserSession()

const loading = ref(true)
const savingProfile = ref(false)
const savingGoal = ref(false)
const loggingOut = ref(false)

// Biometrics & meal slots state
const sex = ref<Sex>('MALE')
const birthDate = ref('1995-05-15')
const heightCm = ref<number>(178)
const activityLevel = ref<ActivityLevel>('MODERATE')
const referenceWeightKg = ref<number>(78)
const mealSlots = ref<string[]>([...DEFAULT_MEAL_SLOTS])
const newSlotName = ref('')

// Goals state
const goalType = ref<GoalType>('MAINTAIN')
const weeklyRateKg = ref<number>(0)
const targetKcal = ref<number>(2400)
const targetProteinG = ref<number>(160)
const targetCarbsG = ref<number>(260)
const targetFatG = ref<number>(80)
const wasClampedWarning = ref(false)
const goalHistory = ref<NutritionGoalDTO[]>([])

const goalOptions: Array<{ value: GoalType; label: string; defaultRate: number; hint: string }> = [
  { value: 'CUT', label: 'Déficit (CUT)', defaultRate: -0.5, hint: 'Pérdida de grasa controlada' },
  { value: 'MAINTAIN', label: 'Mantenimiento', defaultRate: 0, hint: 'Sostener peso actual' },
  { value: 'RECOMP', label: 'Recomposición', defaultRate: -0.1, hint: 'Déficit leve y proteína alta' },
  { value: 'BULK', label: 'Volumen (BULK)', defaultRate: 0.25, hint: 'Superávit controlado' }
]

const activityOptions: Array<{ value: ActivityLevel; label: string }> = [
  { value: 'SEDENTARY', label: 'Sedentario (oficina / poca actividad)' },
  { value: 'LIGHT', label: 'Ligero (entreno 1–3 días/sem)' },
  { value: 'MODERATE', label: 'Moderado (entreno 3–5 días/sem)' },
  { value: 'ACTIVE', label: 'Activo (entreno 6–7 días/sem)' }
]

const biometricsPreview = computed(() => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate.value)) return null
  if (heightCm.value < 100 || referenceWeightKg.value <= 0) return null
  try {
    return calculateBiometricsEnergy({
      sex: sex.value,
      birthDate: birthDate.value,
      heightCm: heightCm.value,
      weightKg: referenceWeightKg.value,
      activityLevel: activityLevel.value,
      referenceDate: getLocalTodayDate()
    })
  } catch {
    return null
  }
})

const goalCoherence = computed(() =>
  checkCaloricCoherence({
    kcal: targetKcal.value,
    proteinG: targetProteinG.value,
    carbsG: targetCarbsG.value,
    fatG: targetFatG.value
  })
)

function selectGoalType(next: GoalType) {
  goalType.value = next
  const option = goalOptions.find((o) => o.value === next)
  if (option) {
    weeklyRateKg.value = option.defaultRate
  }
  recalculateGoalTargets()
}

function recalculateGoalTargets() {
  if (!biometricsPreview.value || referenceWeightKg.value <= 0) return
  try {
    const calculated = calculateNutritionGoalTargets({
      tdeeKcal: biometricsPreview.value.tdeeKcal,
      weightKg: referenceWeightKg.value,
      sex: sex.value,
      goalType: goalType.value,
      weeklyRateKg: weeklyRateKg.value
    })
    weeklyRateKg.value = calculated.signedWeeklyRateKg
    targetKcal.value = calculated.targetKcal
    targetProteinG.value = calculated.targetProteinG
    targetCarbsG.value = calculated.targetCarbsG
    targetFatG.value = calculated.targetFatG
    wasClampedWarning.value = calculated.wasClampedToFloor
  } catch {
    // Wait for valid inputs
  }
}

function addMealSlot() {
  const trimmed = newSlotName.value.trim()
  if (!trimmed) return
  if (mealSlots.value.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
    toast.error('Ya existe un bloque con ese nombre.')
    return
  }
  mealSlots.value.push(trimmed)
  newSlotName.value = ''
}

function moveSlot(index: number, direction: -1 | 1) {
  const target = index + direction
  if (target < 0 || target >= mealSlots.value.length) return
  const next = [...mealSlots.value]
  const current = next[index]!
  next[index] = next[target]!
  next[target] = current
  mealSlots.value = next
}

function removeSlot(index: number) {
  if (mealSlots.value.length <= 1) {
    toast.error('Debés mantener al menos un bloque de comida.')
    return
  }
  mealSlots.value = mealSlots.value.filter((_, i) => i !== index)
}

async function fetchProfileAndGoals() {
  loading.value = true
  try {
    const [profileRes, goalsRes, weightRes] = await Promise.all([
      $fetch<{ profile: UserProfileDTO | null; defaultMealSlots: string[] }>('/api/profile'),
      $fetch<{ activeGoal: NutritionGoalDTO | null; history: NutritionGoalDTO[] }>('/api/goals'),
      $fetch<{ logs: WeightLogDTO[] }>('/api/weight')
    ])

    if (profileRes.profile) {
      sex.value = profileRes.profile.sex
      birthDate.value = profileRes.profile.birthDate
      heightCm.value = profileRes.profile.heightCm
      activityLevel.value = profileRes.profile.activityLevel
      mealSlots.value = [...profileRes.profile.mealSlots]
    } else {
      mealSlots.value = [...profileRes.defaultMealSlots]
    }

    const latestWeight = weightRes.logs[weightRes.logs.length - 1]
    if (latestWeight) {
      referenceWeightKg.value = latestWeight.weightKg
    }

    goalHistory.value = goalsRes.history
    if (goalsRes.activeGoal) {
      goalType.value = goalsRes.activeGoal.goalType
      weeklyRateKg.value = goalsRes.activeGoal.weeklyRateKg
      targetKcal.value = goalsRes.activeGoal.targetKcal
      targetProteinG.value = goalsRes.activeGoal.targetProteinG
      targetCarbsG.value = goalsRes.activeGoal.targetCarbsG
      targetFatG.value = goalsRes.activeGoal.targetFatG
    } else {
      recalculateGoalTargets()
    }
  } catch {
    toast.error('No se pudieron cargar los datos de perfil y metas.')
  } finally {
    loading.value = false
  }
}

async function saveProfile() {
  const cleanedSlots = mealSlots.value.map((s) => s.trim()).filter(Boolean)
  if (cleanedSlots.length === 0) {
    toast.error('Agregá al menos un bloque de comida válido.')
    return
  }

  savingProfile.value = true
  try {
    const res = await $fetch<{ profile: UserProfileDTO }>('/api/profile', {
      method: 'PUT',
      body: {
        sex: sex.value,
        birthDate: birthDate.value,
        heightCm: heightCm.value,
        activityLevel: activityLevel.value,
        mealSlots: cleanedSlots
      }
    })
    mealSlots.value = [...res.profile.mealSlots]

    // Also store reference weight for today if user has never logged weight yet
    if (referenceWeightKg.value > 0) {
      const today = getLocalTodayDate()
      await $fetch(`/api/weight/${today}`, {
        method: 'PUT',
        body: { weightKg: referenceWeightKg.value }
      })
    }

    toast.success('Perfil y bloques de comida guardados.')
  } catch (error) {
    const msg =
      typeof error === 'object' && error !== null && 'statusMessage' in error
        ? String((error as { statusMessage?: string }).statusMessage)
        : 'No se pudo guardar el perfil.'
    toast.error(msg)
  } finally {
    savingProfile.value = false
  }
}

async function saveNewGoal() {
  savingGoal.value = true
  try {
    await $fetch('/api/goals', {
      method: 'POST',
      body: {
        goalType: goalType.value,
        weeklyRateKg: weeklyRateKg.value,
        targetKcal: targetKcal.value,
        targetProteinG: targetProteinG.value,
        targetCarbsG: targetCarbsG.value,
        targetFatG: targetFatG.value,
        effectiveDate: getLocalTodayDate()
      }
    })
    toast.success('Nueva meta activada. La meta anterior quedó guardada en el historial.')
    await fetchProfileAndGoals()
  } catch (error) {
    const msg =
      typeof error === 'object' && error !== null && 'statusMessage' in error
        ? String((error as { statusMessage?: string }).statusMessage)
        : 'No se pudo guardar la meta.'
    toast.error(msg)
  } finally {
    savingGoal.value = false
  }
}

async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true

  try {
    await $fetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // Best effort: still clear the local session and return to login.
  }

  try {
    await clear()
  } catch {
    // Ignore session clear transport errors; navigation still happens below.
  }

  loggingOut.value = false
  await navigateTo('/login')
}

onMounted(() => {
  fetchProfileAndGoals()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex items-start justify-between gap-4">
      <div>
        <h1 class="text-xl font-semibold tracking-tight text-zinc-50">
          Perfil y Metas
        </h1>
        <p class="mt-1 text-xs text-zinc-400">
          Configurá tus datos biométricos, bloques de comida diarios y metas nutricionales versionadas.
        </p>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <div v-if="user" class="hidden items-center gap-2 sm:flex">
          <img
            v-if="user.avatarUrl"
            :src="user.avatarUrl"
            :alt="`Avatar de ${user.login}`"
            class="h-7 w-7 rounded-full ring-1 ring-zinc-700"
            loading="lazy"
          >
          <span class="text-xs font-medium text-zinc-400">@{{ user.login }}</span>
        </div>
        <button
          type="button"
          :disabled="loggingOut"
          class="min-h-9 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 text-xs font-medium text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50"
          @click="logout"
        >
          {{ loggingOut ? 'Cerrando sesión...' : 'Cerrar sesión' }}
        </button>
      </div>
    </header>

    <div v-if="loading" class="flex flex-col gap-4">
      <div class="h-56 animate-pulse rounded-2xl bg-zinc-900/70" />
      <div class="h-64 animate-pulse rounded-2xl bg-zinc-900/60" />
    </div>

    <template v-else>
      <!-- Biometrics & Meal Slots -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <h2 class="text-sm font-semibold text-zinc-100">Biometría y bloques de comida</h2>

        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
            Sexo biológico (Mifflin-St Jeor)
            <select
              v-model="sex"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="MALE">Masculino</option>
              <option value="FEMALE">Femenino</option>
            </select>
          </label>

          <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
            Fecha de nacimiento
            <input
              v-model="birthDate"
              type="date"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
          </label>

          <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
            Altura (cm)
            <input
              v-model.number="heightCm"
              type="number"
              inputmode="numeric"
              min="100"
              max="250"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
          </label>

          <label class="flex flex-col gap-1.5 text-xs text-zinc-400">
            Peso de referencia (kg)
            <input
              v-model.number="referenceWeightKg"
              type="number"
              inputmode="decimal"
              step="0.1"
              min="25"
              max="350"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
          </label>

          <label class="flex flex-col gap-1.5 text-xs text-zinc-400 sm:col-span-2">
            Nivel de actividad física
            <select
              v-model="activityLevel"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option v-for="opt in activityOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </label>
        </div>

        <!-- Live BMR / TDEE Preview -->
        <div
          v-if="biometricsPreview"
          class="mt-4 grid grid-cols-3 gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs"
        >
          <div>
            <p class="text-zinc-500">Edad</p>
            <p class="mt-0.5 text-sm font-semibold tabular-nums text-zinc-100">
              {{ biometricsPreview.ageYears }} años
            </p>
          </div>
          <div>
            <p class="text-zinc-500">TMB (Mifflin-St Jeor)</p>
            <p class="mt-0.5 text-sm font-semibold tabular-nums text-zinc-100">
              {{ biometricsPreview.bmrKcal }} kcal
            </p>
          </div>
          <div>
            <p class="text-zinc-500">TDEE estimado</p>
            <p class="mt-0.5 text-sm font-semibold tabular-nums text-emerald-400">
              {{ biometricsPreview.tdeeKcal }} kcal
            </p>
          </div>
        </div>

        <!-- Meal Slots Editor -->
        <div class="mt-6 border-t border-zinc-800 pt-5">
          <h3 class="text-xs font-semibold text-zinc-200">Comidas del día (meal slots)</h3>
          <p class="mt-0.5 text-xs text-zinc-500">
            Renombrá, reordená o agregá bloques; el Dashboard Diario se adapta automáticamente.
          </p>

          <ul class="mt-3 flex flex-col gap-2">
            <li
              v-for="(slot, idx) in mealSlots"
              :key="idx"
              class="flex items-center gap-2"
            >
              <input
                v-model="mealSlots[idx]"
                type="text"
                maxlength="50"
                aria-label="Nombre del bloque de comida"
                class="h-10 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
              <button
                type="button"
                :disabled="idx === 0"
                class="flex h-10 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
                aria-label="Subir"
                @click="moveSlot(idx, -1)"
              >
                ↑
              </button>
              <button
                type="button"
                :disabled="idx === mealSlots.length - 1"
                class="flex h-10 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
                aria-label="Bajar"
                @click="moveSlot(idx, 1)"
              >
                ↓
              </button>
              <button
                type="button"
                class="h-10 rounded-lg border border-zinc-800 px-2.5 text-xs text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
                @click="removeSlot(idx)"
              >
                Quitar
              </button>
            </li>
          </ul>

          <form class="mt-3 flex gap-2" @submit.prevent="addMealSlot">
            <input
              v-model="newSlotName"
              type="text"
              placeholder="Nuevo bloque (ej. Pre-entreno, Colación...)"
              class="h-10 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            >
            <button
              type="submit"
              class="h-10 rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
            >
              + Agregar
            </button>
          </form>
        </div>

        <div class="mt-5 flex justify-end">
          <button
            type="button"
            :disabled="savingProfile"
            class="min-h-10 rounded-lg bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            @click="saveProfile"
          >
            {{ savingProfile ? 'Guardando...' : 'Guardar perfil y bloques' }}
          </button>
        </div>
      </section>

      <!-- Nutrition Goal Configurator -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold text-zinc-100">Configurador de meta nutricional</h2>
            <p class="mt-0.5 text-xs text-zinc-400">
              Al guardar, se cierra la meta anterior y se crea una nueva conservando tu historial.
            </p>
          </div>
          <button
            type="button"
            class="min-h-9 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
            @click="recalculateGoalTargets"
          >
            Calcular automáticamente
          </button>
        </div>

        <!-- Goal Type Selector -->
        <div class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <button
            v-for="opt in goalOptions"
            :key="opt.value"
            type="button"
            class="rounded-xl border p-3 text-left transition"
            :class="
              goalType === opt.value
                ? 'border-emerald-500/60 bg-emerald-500/10 text-zinc-50'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
            "
            @click="selectGoalType(opt.value)"
          >
            <p class="text-xs font-semibold">{{ opt.label }}</p>
            <p class="mt-0.5 text-[11px] text-zinc-500">{{ opt.hint }}</p>
          </button>
        </div>

        <!-- Weekly Rate & Manual Macro Overrides -->
        <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <label class="col-span-2 flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-1">
            Ritmo (kg/sem)
            <input
              v-model.number="weeklyRateKg"
              type="number"
              inputmode="decimal"
              step="0.05"
              min="-1.5"
              max="1.0"
              :disabled="goalType === 'MAINTAIN'"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 disabled:opacity-50"
              @change="recalculateGoalTargets"
            >
          </label>
          <label class="flex flex-col gap-1 text-xs text-zinc-400">
            Kcal meta
            <input
              v-model.number="targetKcal"
              type="number"
              inputmode="numeric"
              step="10"
              min="800"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm font-semibold tabular-nums text-zinc-100"
            >
          </label>
          <label class="flex flex-col gap-1 text-xs text-sky-400">
            Proteínas (g)
            <input
              v-model.number="targetProteinG"
              type="number"
              inputmode="decimal"
              step="1"
              min="0"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100"
            >
          </label>
          <label class="flex flex-col gap-1 text-xs text-amber-400">
            Carbos (g)
            <input
              v-model.number="targetCarbsG"
              type="number"
              inputmode="decimal"
              step="1"
              min="0"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100"
            >
          </label>
          <label class="flex flex-col gap-1 text-xs text-rose-400">
            Grasas (g)
            <input
              v-model.number="targetFatG"
              type="number"
              inputmode="decimal"
              step="1"
              min="0"
              class="min-h-11 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100"
            >
          </label>
        </div>

        <p v-if="wasClampedWarning" class="mt-3 text-xs text-amber-300">
          El ritmo elegido llevaba las calorías por debajo del piso mínimo de seguridad y se acotó automáticamente.
        </p>

        <p v-if="!goalCoherence.isCoherent" class="mt-2 text-xs text-amber-300">
          Nota: tus macros suman <span class="tabular-nums font-medium">{{ Math.round(goalCoherence.expectedKcal) }} kcal</span> frente a la meta declarada de <span class="tabular-nums font-medium">{{ targetKcal }} kcal</span>.
        </p>

        <div class="mt-5 flex justify-end">
          <button
            type="button"
            :disabled="savingGoal"
            class="min-h-10 rounded-lg bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            @click="saveNewGoal"
          >
            {{ savingGoal ? 'Guardando...' : 'Activar nueva meta' }}
          </button>
        </div>
      </section>

      <!-- Goal History -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-5">
        <h2 class="text-sm font-semibold text-zinc-100">Historial de metas</h2>

        <p v-if="goalHistory.length === 0" class="mt-3 text-xs text-zinc-500">
          Todavía no activaste ninguna meta nutricional.
        </p>

        <ul v-else class="mt-3 divide-y divide-zinc-800/70">
          <li
            v-for="goal in goalHistory"
            :key="goal.id"
            class="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
          >
            <div class="flex items-center gap-2">
              <span
                class="rounded px-2 py-0.5 text-[11px] font-semibold"
                :class="
                  goal.endDate === null
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                "
              >
                {{ goal.endDate === null ? 'Activa' : 'Cerrada' }}
              </span>
              <span class="font-medium text-zinc-100">{{ goal.goalType }}</span>
              <span class="tabular-nums text-zinc-500">
                {{ goal.startDate }} → {{ goal.endDate ?? 'Presente' }}
              </span>
            </div>
            <div class="tabular-nums text-zinc-300">
              <strong class="text-zinc-100">{{ goal.targetKcal }} kcal</strong>
              · P {{ goal.targetProteinG }}g · C {{ goal.targetCarbsG }}g · G {{ goal.targetFatG }}g
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
