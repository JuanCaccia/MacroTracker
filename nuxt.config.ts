import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  modules: ['nuxt-auth-utils'],
  nitro: {
    preset: '@aws-amplifygen3/adapter-nuxt/nitro.config'
  },
  devtools: { enabled: process.env.NODE_ENV !== 'production' },
  telemetry: false,
  css: ['~/assets/css/main.css'],
  routeRules: {
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains'
      }
    },
    '/api/**': {
      headers: {
        'Cache-Control': 'private, no-store'
      }
    }
  },
  vite: {
    // @tailwindcss/vite resolves Vite 8 types while Nuxt 4.7 types target Vite 7
    plugins: [tailwindcss() as never]
  },
  app: {
    head: {
      title: 'MacroTracker',
      htmlAttrs: {
        lang: 'es',
        class: 'dark'
      },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#09090b' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'MacroTracker' },
        {
          name: 'description',
          content: 'Seguimiento diario de calorías, macronutrientes, peso corporal y metas nutricionales.'
        }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
        { rel: 'apple-touch-icon', href: '/icon.svg' }
      ]
    }
  },
  runtimeConfig: {
    // Keep secret defaults empty so local .env values are never baked into build bundles.
    // Server code reads runtime process.env first and falls back to NUXT_* runtimeConfig overrides.
    databaseUrl: '',
    databaseSsl: '',
    usdaApiKey: '',
    offUserAgent: 'MacroTracker/0.1 (personal-app)',
    fatsecretClientId: '',
    fatsecretClientSecret: ''
  }
})
