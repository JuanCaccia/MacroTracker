<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string
    consumed: number
    target: number | null
    unit?: string
    color?: 'emerald' | 'sky' | 'amber' | 'rose'
  }>(),
  {
    unit: 'g',
    color: 'emerald'
  }
)

const safeTarget = computed(() => (props.target && props.target > 0 ? props.target : 0))
const rawPercentage = computed(() =>
  safeTarget.value > 0 ? (props.consumed / safeTarget.value) * 100 : 0
)
const clampedWidth = computed(() => `${Math.min(Math.max(rawPercentage.value, 0), 100)}%`)
const isOver = computed(() => safeTarget.value > 0 && props.consumed > safeTarget.value * 1.05)

const barColorClass = computed(() => {
  if (isOver.value) return 'bg-rose-400'
  switch (props.color) {
    case 'sky':
      return 'bg-sky-400'
    case 'amber':
      return 'bg-amber-400'
    case 'rose':
      return 'bg-rose-400'
    default:
      return 'bg-emerald-400'
  }
})
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div class="flex items-baseline justify-between gap-2 text-xs">
      <span class="font-medium text-zinc-300">{{ label }}</span>
      <span class="tabular-nums text-zinc-400">
        <strong class="font-semibold text-zinc-100">{{ Math.round(consumed) }}</strong>
        <template v-if="safeTarget > 0">
          / {{ Math.round(safeTarget) }} {{ unit }}
        </template>
        <template v-else>
          {{ unit }}
        </template>
      </span>
    </div>
    <div class="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
      <div
        class="h-full rounded-full transition-[width] duration-200 ease-out"
        :class="barColorClass"
        :style="{ width: clampedWidth }"
      />
    </div>
  </div>
</template>
