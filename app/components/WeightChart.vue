<script setup lang="ts">
import type { WeightMovingAveragePoint } from '../../domain/types'
import { formatShortDayMonth } from '../utils/local-date'

const props = defineProps<{
  points: WeightMovingAveragePoint[]
}>()

const activeIndex = ref<number | null>(null)

const chartWidth = 640
const chartHeight = 220
const padLeft = 46
const padRight = 16
const padTop = 16
const padBottom = 28

const plotWidth = chartWidth - padLeft - padRight
const plotHeight = chartHeight - padTop - padBottom

const bounds = computed(() => {
  if (props.points.length === 0) return { min: 0, max: 100 }
  const values = props.points.flatMap((p) => [p.weightKg, p.movingAvg7d])
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  const spread = Math.max(rawMax - rawMin, 0.8)
  const margin = spread * 0.18
  return {
    min: Number((rawMin - margin).toFixed(1)),
    max: Number((rawMax + margin).toFixed(1))
  }
})

function xForIndex(index: number): number {
  if (props.points.length <= 1) return padLeft + plotWidth / 2
  return padLeft + (index / (props.points.length - 1)) * plotWidth
}

function yForValue(val: number): number {
  const range = Math.max(bounds.value.max - bounds.value.min, 0.1)
  return padTop + ((bounds.value.max - val) / range) * plotHeight
}

const avgLinePath = computed(() => {
  if (props.points.length === 0) return ''
  return props.points
    .map((point, idx) => `${idx === 0 ? 'M' : 'L'} ${xForIndex(idx).toFixed(1)} ${yForValue(point.movingAvg7d).toFixed(1)}`)
    .join(' ')
})

const dailyLinePath = computed(() => {
  if (props.points.length === 0) return ''
  return props.points
    .map((point, idx) => `${idx === 0 ? 'M' : 'L'} ${xForIndex(idx).toFixed(1)} ${yForValue(point.weightKg).toFixed(1)}`)
    .join(' ')
})

const yTicks = computed(() => {
  const mid = (bounds.value.min + bounds.value.max) / 2
  return [bounds.value.max, mid, bounds.value.min].map((v) => ({
    value: v,
    label: v.toFixed(1),
    y: yForValue(v)
  }))
})

const xTickIndices = computed(() => {
  const n = props.points.length
  if (n === 0) return []
  if (n <= 4) return props.points.map((_, i) => i)
  return [0, Math.floor((n - 1) / 2), n - 1]
})

const selectedPoint = computed(() => {
  if (props.points.length === 0) return null
  const idx = activeIndex.value ?? props.points.length - 1
  return props.points[idx] ?? null
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <div v-if="points.length === 0" class="rounded-xl border border-dashed border-zinc-800 px-4 py-10 text-center">
      <p class="text-sm text-zinc-300">Todavía no hay registros de peso en este período.</p>
      <p class="mt-1 text-xs text-zinc-500">
        Cargá tu peso desde el Dashboard Diario para ver la tendencia de 7 días.
      </p>
    </div>

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div class="flex items-center gap-4 text-zinc-400">
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2 w-2 rounded-full bg-zinc-400" />
            Peso diario
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-0.5 w-4 rounded-full bg-emerald-400" />
            Media móvil 7d
          </span>
        </div>

        <div v-if="selectedPoint" class="flex items-center gap-3 tabular-nums text-zinc-300">
          <span class="text-zinc-500">{{ formatShortDayMonth(selectedPoint.date) }}</span>
          <span>Peso: <strong class="text-zinc-100">{{ selectedPoint.weightKg.toFixed(2) }} kg</strong></span>
          <span>Tendencia: <strong class="text-emerald-400">{{ selectedPoint.movingAvg7d.toFixed(2) }} kg</strong></span>
        </div>
      </div>

      <svg
        :viewBox="`0 0 ${chartWidth} ${chartHeight}`"
        class="h-52 w-full select-none overflow-visible"
        role="img"
        aria-label="Gráfico de peso diario y media móvil de 7 días"
      >
        <!-- Horizontal Grid Lines -->
        <g v-for="tick in yTicks" :key="tick.label">
          <line
            :x1="padLeft"
            :x2="chartWidth - padRight"
            :y1="tick.y"
            :y2="tick.y"
            stroke="#27272a"
            stroke-dasharray="3 3"
          />
          <text
            :x="padLeft - 8"
            :y="tick.y + 4"
            text-anchor="end"
            class="fill-zinc-500 text-[11px] tabular-nums"
          >
            {{ tick.label }}
          </text>
        </g>

        <!-- Daily weight faint connector -->
        <path
          v-if="points.length > 1"
          :d="dailyLinePath"
          fill="none"
          stroke="#52525b"
          stroke-width="1.25"
          stroke-dasharray="2 3"
        />

        <!-- 7-day moving average line -->
        <path
          v-if="points.length > 1"
          :d="avgLinePath"
          fill="none"
          stroke="#34d399"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- Daily points with generous hit target -->
        <g v-for="(point, idx) in points" :key="point.date">
          <circle
            :cx="xForIndex(idx)"
            :cy="yForValue(point.weightKg)"
            r="3.2"
            :class="activeIndex === idx ? 'fill-zinc-100' : 'fill-zinc-400'"
          />
          <circle
            :cx="xForIndex(idx)"
            :cy="yForValue(point.movingAvg7d)"
            r="3.5"
            class="fill-emerald-400"
            v-if="activeIndex === idx || points.length === 1"
          />
          <circle
            :cx="xForIndex(idx)"
            :cy="yForValue(point.weightKg)"
            r="14"
            fill="transparent"
            class="cursor-pointer"
            @mouseenter="activeIndex = idx"
            @click="activeIndex = idx"
          />
        </g>

        <!-- X Axis Labels -->
        <text
          v-for="idx in xTickIndices"
          :key="idx"
          :x="xForIndex(idx)"
          :y="chartHeight - 6"
          text-anchor="middle"
          class="fill-zinc-500 text-[11px] tabular-nums"
        >
          {{ formatShortDayMonth(points[idx]!.date) }}
        </text>
      </svg>
    </template>
  </div>
</template>
