import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: true,
  devtools: { enabled: false },
  css: ['~/assets/main.css'],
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
    '/galeri': { headers: { 'cache-control': 'private, no-store' } },
    '/keranjang': { headers: { 'cache-control': 'private, no-store' } },
    '/pesanan': { headers: { 'cache-control': 'private, no-store' } },
    '/pesanan/**': { headers: { 'cache-control': 'private, no-store' } },
    '/akun': { headers: { 'cache-control': 'private, no-store' } },
    '/status': { headers: { 'cache-control': 'private, no-store' } },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'RidePhoto',
      meta: [
        { name: 'description', content: 'Cari jadwal foto riding berdasarkan lokasi dan tanggal.' },
        { name: 'theme-color', content: '#171a17' },
      ],
    },
  },
})
