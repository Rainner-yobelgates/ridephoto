import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: true,
  devtools: { enabled: false },
  css: ['~/assets/main.css', '~/assets/motion.css'],
  vite: { plugins: [tailwindcss()] },
  runtimeConfig: {
    apiBase: 'http://127.0.0.1:3001',
  },
  nitro: {
    devProxy: {
      '/v1': { target: new URL('/v1', process.env.NUXT_API_BASE ?? 'http://127.0.0.1:3001').href },
    },
  },
  routeRules: {
    '/': { headers: { 'cache-control': 'private, no-store' } },
    '/dashboard': { headers: { 'cache-control': 'private, no-store' } },
    '/jelajahi': { headers: { 'cache-control': 'private, no-store' } },
    '/album/**': { headers: { 'cache-control': 'private, no-store' } },
    '/galeri': { headers: { 'cache-control': 'private, no-store' } },
    '/keranjang': { headers: { 'cache-control': 'private, no-store' } },
    '/pesanan': { headers: { 'cache-control': 'private, no-store' } },
    '/pesanan/**': { headers: { 'cache-control': 'private, no-store' } },
    '/akun': { headers: { 'cache-control': 'private, no-store' } },
    '/status': { headers: { 'cache-control': 'private, no-store' } },
  },
  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'RidePhoto',
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Alatsi&family=Instrument+Sans:wght@400..700&family=Source+Code+Pro:wght@500;600&display=swap' },
      ],
      meta: [
        { name: 'description', content: 'Cari jadwal foto riding berdasarkan lokasi dan tanggal.' },
        { name: 'theme-color', content: '#101216' },
      ],
    },
  },
})
