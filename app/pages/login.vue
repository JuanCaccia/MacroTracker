<script setup lang="ts">
definePageMeta({ layout: false })

const route = useRoute()

const errorCode = computed(() =>
  typeof route.query.error === 'string' ? route.query.error : ''
)

const errorMessage = computed(() => {
  if (errorCode.value === 'unauthorized') {
    return 'Tu cuenta de GitHub no está autorizada para acceder a MacroTracker.'
  }
  if (errorCode.value === 'oauth') {
    return 'No se pudo completar el inicio de sesión con GitHub. Intentá nuevamente.'
  }
  return ''
})
</script>

<template>
  <div class="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 text-zinc-100">
    <div class="w-full max-w-sm rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-6 shadow-xl">
      <div class="flex items-center gap-2.5">
        <span
          class="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30"
        >
          <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 3v18m9-9H3" />
          </svg>
        </span>
        <div>
          <h1 class="text-lg font-semibold tracking-tight text-zinc-50">MacroTracker</h1>
          <p class="text-xs text-zinc-400">Acceso restringido a una cuenta autorizada.</p>
        </div>
      </div>

      <div
        v-if="errorMessage"
        role="alert"
        class="mt-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
      >
        {{ errorMessage }}
      </div>

      <a
        href="/auth/github"
        class="mt-6 flex min-h-11 w-full items-center justify-center gap-2.5 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path
            d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55v-2.14c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .3.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
          />
        </svg>
        Iniciar sesión con GitHub
      </a>
    </div>
  </div>
</template>
