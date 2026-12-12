<script setup lang="ts">
const { toasts, dismiss } = useToast()
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>

  <!-- Toast notifications -->
  <div
    aria-live="polite"
    class="pointer-events-none fixed inset-x-0 bottom-20 z-50 mx-auto flex max-w-md flex-col gap-2 px-4 md:bottom-6"
  >
    <div
      v-for="toast in toasts"
      :key="toast.id"
      role="status"
      class="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm shadow-lg transition"
      :class="
        toast.tone === 'success'
          ? 'border-emerald-500/30 bg-zinc-900 text-emerald-300'
          : toast.tone === 'error'
            ? 'border-rose-500/40 bg-zinc-900 text-rose-300'
            : 'border-zinc-700 bg-zinc-900 text-zinc-100'
      "
    >
      <span>{{ toast.text }}</span>
      <button
        type="button"
        class="rounded-md px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        aria-label="Cerrar notificación"
        @click="dismiss(toast.id)"
      >
        Cerrar
      </button>
    </div>
  </div>
</template>
