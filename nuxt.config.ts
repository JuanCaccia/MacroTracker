import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  telemetry: false,
  css: ['~/assets/css/main.css'],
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
    databaseUrl: process.env.DATABASE_URL || '',
    databaseSsl: process.env.DATABASE_SSL || 'false',
    usdaApiKey: process.env.USDA_API_KEY || '',
    offUserAgent: process.env.OFF_USER_AGENT || 'MacroTracker/0.1 (personal-app)',
    fatsecretClientId: process.env.FATSECRET_CLIENT_ID || '',
    fatsecretClientSecret: process.env.FATSECRET_CLIENT_SECRET || ''
  }
})
