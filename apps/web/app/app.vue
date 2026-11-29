<script setup lang="ts">
import { callOnce } from '#app'
import { onMounted, onUnmounted } from 'vue'
import { useRideAccount } from '~/composables/useRideAccount'
import { useRideCart } from '~/composables/useRideCart'

const { data: account, refresh } = useRideAccount()
const cart = useRideCart()
onMounted(() => {
  cart.hydrate()
  window.addEventListener('storage', cart.sync)
})
onUnmounted(() => window.removeEventListener('storage', cart.sync))
await callOnce('ridephoto-auth', refresh)
</script>

<template>
  <NuxtRouteAnnouncer />
  <a class="skip-link" href="#konten">Lewati ke konten</a>
  <header class="site-header">
    <div class="site-wrap header-inner">
      <NuxtLink class="wordmark" to="/">
        <span class="brand-mark" aria-hidden="true"><span /></span>
        RidePhoto<span class="logo-dot" aria-hidden="true">.</span>
      </NuxtLink>
      <nav class="main-nav" aria-label="Navigasi utama">
        <NuxtLink class="nav-discover" to="/#zona-foto">Lokasi</NuxtLink>
        <NuxtLink to="/galeri">Galeri</NuxtLink>
        <NuxtLink class="nav-cart" :aria-label="`Keranjang, ${cart.items.value.length} foto`" to="/keranjang">
          <span class="gallery-bag" aria-hidden="true" /><span class="nav-cart-label">Keranjang</span><span v-if="cart.items.value.length" class="cart-nav-count" aria-hidden="true">{{ cart.items.value.length }}</span>
        </NuxtLink>
        <span v-if="cart.ready.value" class="sr-only" role="status">{{ cart.items.value.length }} foto di keranjang</span>
        <NuxtLink v-if="account" class="button button-solid" to="/dashboard">Dasbor</NuxtLink>
        <NuxtLink v-else class="button button-solid" to="/akun">Masuk</NuxtLink>
      </nav>
    </div>
  </header>
  <main id="konten" tabindex="-1"><NuxtPage /></main>
  <footer class="site-footer">
    <div class="site-wrap footer-inner">
      <NuxtLink class="wordmark" to="/">RidePhoto<span class="logo-dot" aria-hidden="true">.</span></NuxtLink>
      <NuxtLink to="/status">Status layanan</NuxtLink>
    </div>
  </footer>
</template>
