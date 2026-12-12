<script setup lang="ts">
import { roundTo } from '../../domain/nutrition'
import type { ProgressSummaryDTO } from '../../server/utils/tracker-types'
import { getLocalTodayDate } from '../utils/local-date'

const toast = useToast()

const rangeDays = ref<14 | 30 | 90>(30)
const summary = ref<ProgressSummaryDTO | null>(null)
const loading = ref(true)
const loadError = ref<string | null>(null)
const applyingAdjustment = ref(false)

const trendDeltaKg = computed(() => {
  const series = summary.value?.weightSeries ?? []
  if (series.length < 2) return null
  const first = series[0]!.movingAvg7d
  const last = series[series.length - 1]!.movingAvg7d
  return roundTo(last - first, 2)
})

async function fetchProgress() {
  loading.value = true
  loadError.value = null
  try {
    const today = getLocalTodayDate()
    summary.value = await $fetch<ProgressSummaryDTO>('/api/progress/summary', {
      query: { today, rangeDays: rangeDays.value }
    })
  } catch (error) {
    loadError.value =
      error instanceof Error ? error.message : 'No se pudo cargar el resumen de progreso.'
  } finally {
    loading.value = false
  }
}

async function applyAdaptiveAdjustment() {
  const data = summary.value
  if (!data || !data.activeGoal || !data.adaptiveTdee || data.adaptiveTdee.status !== 'READY') {
    return
  }

  const nextKcal = data.adaptiveTdee.suggestedTargetKcal
  const goal = data.activeGoal
  const remainingForCarbs = Math.max(
    0,
    nextKcal - goal.targetProteinG * 4 - goal.targetFatG * 9
  )
  const nextCarbsG = roundTo(remainingForCarbs / 4, 1)

  applyingAdjustment.value = true
  try {
    await $fetch('/api/goals', {
      method: 'POST',
      body: {
        goalType: goal.goalType,
        weeklyRateKg: goal.weeklyRateKg,
        targetKcal: nextKcal,
        targetProteinG: goal.targetProteinG,
        targetCarbsG: nextCarbsG,
        targetFatG: goal.targetFatG,
        effectiveDate: getLocalTodayDate()
      }
    })
    toast.success(`Nueva meta guardada: ${nextKcal} kcal/día.`)
    await fetchProgress()
  } catch {
    toast.error('No se pudo aplicar el ajuste de meta.')
  } finally {
    applyingAdjustment.value = false
  }
}

watch(rangeDays, () => {
  fetchProgress()
})

onMounted(() => {
  fetchProgress()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold tracking-tight text-zinc-50">
        Progreso y Tendencias
      </h1>

      <div class="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-1">
        <button
          v-for="days in [14, 30, 90] as const"
          :key="days"
          type="button"
          class="min-h-8 rounded-md px-3 text-xs font-medium tabular-nums transition"
          :class="
            rangeDays === days
              ? 'bg-zinc-800 text-zinc-50'
              : 'text-zinc-400 hover:text-zinc-200'
          "
          @click="rangeDays = days"
        >
          {{ days }}d
        </button>
      </div>
    </header>

    <div
      v-if="loadError"
      class="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
    >
      {{ loadError }}
    </div>

    <div v-else-if="loading && !summary" class="flex flex-col gap-4">
      <div class="h-64 animate-pulse rounded-2xl bg-zinc-900/70" />
      <div class="h-36 animate-pulse rounded-2xl bg-zinc-900/60" />
      <div class="h-44 animate-pulse rounded-2xl bg-zinc-900/60" />
    </div>

    <template v-else-if="summary">
      <!-- Weight Chart Section -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <div class="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 class="text-sm font-semibold text-zinc-100">Peso corporal y media móvil 7 días</h2>
            <p class="mt-0.5 text-xs text-zinc-400">
              Últimos {{ summary.rangeDays }} días
            </p>
          </div>
          <div v-if="summary.latestWeight" class="flex items-baseline gap-4 tabular-nums">
            <div class="text-right">
              <p class="text-[11px] text-zinc-500">Último peso</p>
              <p class="text-lg font-semibold text-zinc-100">
                {{ summary.latestWeight.weightKg.toFixed(2) }} kg
              </p>
            </div>
            <div v-if="trendDeltaKg !== null" class="text-right">
              <p class="text-[11px] text-zinc-500">Variación tendencia</p>
              <p
                class="text-sm font-semibold"
                :class="
                  trendDeltaKg < 0
                    ? 'text-emerald-400'
                    : trendDeltaKg > 0
                      ? 'text-sky-400'
                      : 'text-zinc-300'
                "
              >
                {{ trendDeltaKg > 0 ? `+${trendDeltaKg.toFixed(2)}` : trendDeltaKg.toFixed(2) }} kg
              </p>
            </div>
          </div>
        </div>

        <WeightChart :points="summary.weightSeries" />
      </section>

      <!-- Weekly Adherence -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-sm font-semibold text-zinc-100">Adherencia semanal</h2>
          <span class="text-xs tabular-nums text-zinc-400">
            {{ summary.weeklyAdherence.daysLogged }} / 7 días registrados
          </span>
        </div>

        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <MacroProgressBar
            label="Promedio diario de calorías"
            :consumed="summary.weeklyAdherence.avgKcal"
            :target="summary.weeklyAdherence.targetKcal"
            unit="kcal"
            color="emerald"
          />
          <MacroProgressBar
            label="Promedio diario de proteínas"
            :consumed="summary.weeklyAdherence.avgProteinG"
            :target="summary.weeklyAdherence.targetProteinG"
            unit="g"
            color="sky"
          />
        </div>
      </section>

      <!-- Adaptive TDEE Card -->
      <section class="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-zinc-100">TDEE Adaptativo (14 días)</h2>
          <span
            v-if="summary.initialTdeeKcal"
            class="text-xs tabular-nums text-zinc-400"
          >
            TDEE teórico inicial: <strong class="text-zinc-200">{{ summary.initialTdeeKcal }} kcal</strong>
          </span>
        </div>

        <!-- Missing prerequisites -->
        <div v-if="summary.adaptiveTdeeUnavailableReason" class="mt-3 text-xs leading-relaxed text-zinc-400">
          <p v-if="summary.adaptiveTdeeUnavailableReason === 'MISSING_PROFILE'">
            Configurá tu perfil biométrico en
            <NuxtLink to="/perfil" class="font-medium text-emerald-400 underline">Perfil y Metas</NuxtLink>
            para activar la estimación adaptativa de gasto calórico.
          </p>
          <p v-else-if="summary.adaptiveTdeeUnavailableReason === 'MISSING_WEIGHT'">
            Registrá tu peso corporal en el
            <NuxtLink to="/" class="font-medium text-emerald-400 underline">Dashboard Diario</NuxtLink>
            para comenzar a calcular el gasto real.
          </p>
          <p v-else>
            Creá una meta nutricional activa en
            <NuxtLink to="/perfil" class="font-medium text-emerald-400 underline">Perfil y Metas</NuxtLink>
            para recibir sugerencias de ajuste calórico.
          </p>
        </div>

        <!-- Insufficient 14-day data diagnostics -->
        <div
          v-else-if="summary.adaptiveTdee?.status === 'INSUFFICIENT_DATA'"
          class="mt-3 flex flex-col gap-3"
        >
          <p class="text-xs leading-relaxed text-zinc-300">
            <template v-if="summary.adaptiveTdee.reason === 'INSUFFICIENT_WEIGHT_DATA'">
              Todavía faltan registros de peso en las últimas dos semanas (mínimo 3 pesajes por semana) para calcular una tendencia confiable.
            </template>
            <template v-else>
              Faltan días completos de calorías (mínimo 5 días válidos por semana por encima de
              <span class="tabular-nums font-medium text-zinc-100">{{ summary.adaptiveTdee.diagnostics.minValidKcalThreshold }} kcal</span>)
              para evitar que días incompletos distorsionen el TDEE real.
            </template>
          </p>

          <dl class="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
            <div class="rounded-lg bg-zinc-950 p-3">
              <dt class="text-zinc-500">Peso sem. 1</dt>
              <dd class="mt-1 font-semibold tabular-nums text-zinc-100">
                {{ summary.adaptiveTdee.diagnostics.week1WeightDays }} / 3+ días
              </dd>
            </div>
            <div class="rounded-lg bg-zinc-950 p-3">
              <dt class="text-zinc-500">Peso sem. 2</dt>
              <dd class="mt-1 font-semibold tabular-nums text-zinc-100">
                {{ summary.adaptiveTdee.diagnostics.week2WeightDays }} / 3+ días
              </dd>
            </div>
            <div class="rounded-lg bg-zinc-950 p-3">
              <dt class="text-zinc-500">Kcal válidas sem. 1</dt>
              <dd class="mt-1 font-semibold tabular-nums text-zinc-100">
                {{ summary.adaptiveTdee.diagnostics.week1ValidCalorieDays }} / 5+ días
              </dd>
            </div>
            <div class="rounded-lg bg-zinc-950 p-3">
              <dt class="text-zinc-500">Kcal válidas sem. 2</dt>
              <dd class="mt-1 font-semibold tabular-nums text-zinc-100">
                {{ summary.adaptiveTdee.diagnostics.week2ValidCalorieDays }} / 5+ días
              </dd>
            </div>
          </dl>

          <p
            v-if="summary.adaptiveTdee.diagnostics.excludedIncompleteCalorieDays > 0"
            class="text-[11px] text-zinc-500"
          >
            Se excluyeron {{ summary.adaptiveTdee.diagnostics.excludedIncompleteCalorieDays }} día(s) incompletos automáticamente.
          </p>
        </div>

        <!-- Ready Adaptive TDEE Suggestion -->
        <div
          v-else-if="summary.adaptiveTdee?.status === 'READY'"
          class="mt-4 flex flex-col gap-4"
        >
          <dl class="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div class="rounded-xl bg-zinc-950 p-3">
              <dt class="text-zinc-500">TDEE real estimado</dt>
              <dd class="mt-1 text-base font-semibold tabular-nums text-emerald-400">
                {{ summary.adaptiveTdee.estimatedTdeeKcal }} kcal
              </dd>
            </div>
            <div class="rounded-xl bg-zinc-950 p-3">
              <dt class="text-zinc-500">Ingesta promedio válida</dt>
              <dd class="mt-1 text-base font-semibold tabular-nums text-zinc-100">
                {{ summary.adaptiveTdee.avgDailyIntakeKcal }} kcal
              </dd>
            </div>
            <div class="rounded-xl bg-zinc-950 p-3">
              <dt class="text-zinc-500">Ritmo real de peso</dt>
              <dd class="mt-1 text-base font-semibold tabular-nums text-zinc-100">
                {{
                  summary.adaptiveTdee.observedWeeklyWeightChangeKg > 0
                    ? `+${summary.adaptiveTdee.observedWeeklyWeightChangeKg.toFixed(2)}`
                    : summary.adaptiveTdee.observedWeeklyWeightChangeKg.toFixed(2)
                }}
                kg/sem
              </dd>
            </div>
            <div class="rounded-xl bg-zinc-950 p-3">
              <dt class="text-zinc-500">Ajuste sugerido</dt>
              <dd
                class="mt-1 text-base font-semibold tabular-nums"
                :class="
                  summary.adaptiveTdee.suggestedKcalAdjustment === 0
                    ? 'text-zinc-200'
                    : summary.adaptiveTdee.suggestedKcalAdjustment > 0
                      ? 'text-sky-400'
                      : 'text-amber-400'
                "
              >
                {{
                  summary.adaptiveTdee.suggestedKcalAdjustment === 0
                    ? 'Mantener'
                    : summary.adaptiveTdee.suggestedKcalAdjustment > 0
                      ? `+${summary.adaptiveTdee.suggestedKcalAdjustment} kcal`
                      : `${summary.adaptiveTdee.suggestedKcalAdjustment} kcal`
                }}
              </dd>
            </div>
          </dl>

          <div
            v-if="summary.adaptiveTdee.suggestedKcalAdjustment !== 0"
            class="flex flex-col gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p class="text-xs text-emerald-100">
              Meta sugerida para mantener tu objetivo actual:
              <strong class="tabular-nums">{{ summary.adaptiveTdee.suggestedTargetKcal }} kcal/día</strong>.
            </p>
            <button
              type="button"
              :disabled="applyingAdjustment"
              class="min-h-9 shrink-0 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              @click="applyAdaptiveAdjustment"
            >
              {{ applyingAdjustment ? 'Aplicando...' : 'Aplicar ajuste sugerido' }}
            </button>
          </div>
          <p v-else class="text-xs text-zinc-400">
            Tu progreso coincide con el ritmo esperado para tu meta actual. No hace falta ajustar calorías todavía.
          </p>
        </div>
      </section>
    </template>
  </div>
</template>
