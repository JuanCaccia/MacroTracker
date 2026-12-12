<script setup lang="ts">
const route = useRoute()

const navItems = [
  { to: '/', label: 'Diario', icon: 'diary' },
  { to: '/recetas', label: 'Recetas', icon: 'recipes' },
  { to: '/progreso', label: 'Progreso', icon: 'progress' },
  { to: '/perfil', label: 'Perfil', icon: 'profile' }
] as const

function isActive(path: string): boolean {
  if (path === '/') return route.path === '/'
  return route.path.startsWith(path)
}
</script>

<template>
  <div class="min-h-dvh bg-zinc-950 text-zinc-100 md:flex">
    <!-- Desktop Sidebar -->
    <aside
      class="hidden border-r border-zinc-800/80 bg-zinc-950 md:sticky md:top-0 md:flex md:h-dvh md:w-56 md:shrink-0 md:flex-col md:px-4 md:py-6"
    >
      <NuxtLink to="/" class="flex items-center gap-2.5 px-2.5 py-1 text-zinc-50">
        <span
          class="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 3v18m9-9H3" />
          </svg>
        </span>
        <span class="text-base font-semibold tracking-tight">MacroTracker</span>
      </NuxtLink>

      <nav aria-label="Navegación principal" class="mt-8 flex flex-col gap-1">
        <NuxtLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-emerald-400"
          :class="
            isActive(item.to)
              ? 'bg-zinc-900 text-zinc-50 ring-1 ring-zinc-800'
              : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
          "
        >
          <!-- Diary Icon -->
          <svg
            v-if="item.icon === 'diary'"
            class="h-4 w-4 shrink-0"
            :class="isActive(item.to) ? 'text-emerald-400' : 'text-zinc-500'"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <rect x="4" y="4" width="16" height="16" rx="2.5" />
            <path stroke-linecap="round" d="M8 9h8M8 13h8M8 17h5" />
          </svg>
          <!-- Recipes Icon -->
          <svg
            v-else-if="item.icon === 'recipes'"
            class="h-4 w-4 shrink-0"
            :class="isActive(item.to) ? 'text-emerald-400' : 'text-zinc-500'"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M4 11h16M6 11v6a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-6M9 7V5a3 3 0 0 1 6 0v2" />
          </svg>
          <!-- Progress Icon -->
          <svg
            v-else-if="item.icon === 'progress'"
            class="h-4 w-4 shrink-0"
            :class="isActive(item.to) ? 'text-emerald-400' : 'text-zinc-500'"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M4 19h16M6 15l4-4 4 3 5-7" />
          </svg>
          <!-- Profile Icon -->
          <svg
            v-else
            class="h-4 w-4 shrink-0"
            :class="isActive(item.to) ? 'text-emerald-400' : 'text-zinc-500'"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <circle cx="12" cy="8" r="3.5" />
            <path stroke-linecap="round" d="M5 20a7 7 0 0 1 14 0" />
          </svg>
          <span>{{ item.label }}</span>
        </NuxtLink>
      </nav>
    </aside>

    <!-- Main Content -->
    <div class="flex min-w-0 flex-1 flex-col">
      <main class="mx-auto w-full max-w-3xl flex-1 px-4 pt-5 pb-24 sm:px-6 md:py-8">
        <slot />
      </main>
    </div>

    <!-- Mobile Bottom Navigation -->
    <nav
      aria-label="Navegación móvil"
      class="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
    >
      <div class="mx-auto grid max-w-lg grid-cols-4">
        <NuxtLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium transition"
          :class="isActive(item.to) ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'"
        >
          <svg
            v-if="item.icon === 'diary'"
            class="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <rect x="4" y="4" width="16" height="16" rx="2.5" />
            <path stroke-linecap="round" d="M8 9h8M8 13h8M8 17h5" />
          </svg>
          <svg
            v-else-if="item.icon === 'recipes'"
            class="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M4 11h16M6 11v6a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-6M9 7V5a3 3 0 0 1 6 0v2" />
          </svg>
          <svg
            v-else-if="item.icon === 'progress'"
            class="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M4 19h16M6 15l4-4 4 3 5-7" />
          </svg>
          <svg
            v-else
            class="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
          >
            <circle cx="12" cy="8" r="3.5" />
            <path stroke-linecap="round" d="M5 20a7 7 0 0 1 14 0" />
          </svg>
          <span>{{ item.label }}</span>
        </NuxtLink>
      </div>
    </nav>
  </div>
</template>
