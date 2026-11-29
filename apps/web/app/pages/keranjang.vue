<script setup lang="ts">
import { navigateTo, useAsyncData, useSeoMeta } from '#app'
import { computed, ref } from 'vue'
import { useRideAccount } from '~/composables/useRideAccount'
import { useRideApi } from '~/composables/useRideApi'
import { useRideCart } from '~/composables/useRideCart'
import { maxOrderIdr, orderErrorData, type RiderOrder } from '~/utils/orders'
import { apiMessage, apiStatus, formatPrice } from '~/utils/ridephoto'

useSeoMeta({ title: 'Keranjang · RidePhoto', robots: 'noindex' })

const api = useRideApi()
const { data: account, status: accountStatus, refresh: refreshAccount } = useRideAccount()
const { items, ready, total, remove, checkoutKey, updatePrices } = useRideCart()
const config = await useAsyncData('ridephoto-orders-config', () => api<{ enabled: boolean }>('/v1/orders/config'))
const busy = ref(false)
const error = ref('')
const priceChanged = ref(false)
const sessionExpired = ref(false)
const overLimit = computed(() => total.value > maxOrderIdr)

function removePhoto(photoId: string) {
  remove([photoId])
  error.value = ''
  priceChanged.value = false
}

async function checkout() {
  if (!account.value || account.value.role !== 'RIDER' || !ready.value || !items.value.length ||
      busy.value || overLimit.value || !config.data.value?.enabled) return
  busy.value = true
  error.value = ''
  priceChanged.value = false
  const photoIds = items.value.map(item => item.id)

  try {
    const order = await api<RiderOrder>('/v1/orders', {
      method: 'POST', timeout: 20000,
      body: { photoIds, expectedTotalIdr: total.value, idempotencyKey: checkoutKey(account.value.id) },
    })
    remove(photoIds)
    await navigateTo(`/pesanan/${encodeURIComponent(order.id)}`)
  } catch (failure) {
    const data = orderErrorData(failure)
    if (apiStatus(failure) === 409 && data?.code === 'PRICE_CHANGED' && updatePrices(data.items, data.totalIdr)) {
      priceChanged.value = true
    } else if (apiStatus(failure) === 401) {
      sessionExpired.value = true
      account.value = null
    } else if (apiStatus(failure) === 409) {
      error.value = 'Pilihan tidak bisa dipesan. Periksa riwayat pesanan atau ubah isi keranjang.'
    } else {
      error.value = apiMessage(failure)
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <header class="checkout-heading">
      <div class="site-wrap checkout-wrap">
        <NuxtLink class="checkout-back text-button" to="/galeri">Kembali ke galeri</NuxtLink>
        <h1>Keranjang &amp; pembayaran QRIS</h1>
        <p>Tinjau foto dan harga sebelum membayar dengan QRIS.</p>
      </div>
    </header>
    <div class="site-wrap checkout-wrap dashboard-body">
      <p v-if="!ready" class="empty-state" role="status">Memuat keranjang…</p>
      <section v-else-if="!items.length" class="dashboard-card rider-card" aria-labelledby="cart-empty">
        <div>
          <h2 id="cart-empty">Keranjang masih kosong</h2>
          <p class="muted">Tambahkan foto dari galeri.</p>
        </div>
        <NuxtLink class="button button-solid" to="/galeri">Lihat galeri</NuxtLink>
      </section>
      <div v-else class="cart-grid">
        <section class="dashboard-card" aria-labelledby="cart-photos">
          <h2 id="cart-photos">Foto pilihan</h2>
          <ul class="session-list">
            <li v-for="(item, index) in items" :key="item.id" class="session-row cart-item">
              <img
                :src="`/v1/gallery/${encodeURIComponent(item.id)}/preview`" alt=""
                width="100" height="75" loading="lazy" decoding="async"
              >
              <div>
                <h3>Foto {{ index + 1 }} · {{ item.photographerName }}</h3>
                <p>{{ item.license }}</p>
                <p class="checkout-item-price">{{ formatPrice(item.priceIdr) }}</p>
              </div>
              <button
                class="button button-outline" type="button" :disabled="busy"
                :aria-label="`Hapus foto ${index + 1} oleh ${item.photographerName}`" @click="removePhoto(item.id)"
              >Hapus</button>
            </li>
          </ul>
        </section>
        <section class="dashboard-card checkout-panel" aria-labelledby="cart-total">
          <h2 id="cart-total">Ringkasan pembayaran</h2>
          <p class="cart-total">
            <span>{{ items.length }} foto</span>
            <strong>{{ formatPrice(total) }}</strong>
          </p>
          <p v-if="priceChanged" class="message" role="status">
            Harga berubah. Periksa harga terbaru sebelum membuat pesanan.
          </p>
          <p v-if="sessionExpired" class="message" role="status">Sesi masuk berakhir. Masuk kembali untuk melanjutkan.</p>
          <p v-if="error" class="message message-error" role="alert">{{ error }}</p>
          <p v-if="overLimit" class="message message-error" role="alert">
            Total pesanan melebihi batas {{ formatPrice(maxOrderIdr) }}. Kurangi jumlah foto untuk melanjutkan.
          </p>
          <p v-if="config.status.value === 'pending'" class="muted search-busy" role="status"><span class="loading-spinner" aria-hidden="true" /> Memeriksa pembayaran QRIS…</p>
          <div v-else-if="config.status.value === 'error'" class="message message-error">
            <p role="alert">Pembayaran QRIS gagal diperiksa.</p>
            <button class="text-button" type="button" @click="config.refresh()">Coba lagi</button>
          </div>
          <p v-else-if="!config.data.value?.enabled" class="message" role="status">Pembayaran QRIS belum tersedia.</p>
          <p v-else-if="accountStatus === 'pending'" class="muted" role="status">Memeriksa akun…</p>
          <div v-else-if="accountStatus === 'error'" class="message message-error">
            <p role="alert">Akun gagal dimuat.</p>
            <button class="text-button" type="button" @click="refreshAccount()">Periksa akun</button>
          </div>
          <NuxtLink v-else-if="!account" class="button button-solid" to="/akun?lanjut=keranjang">Masuk untuk bayar</NuxtLink>
          <p v-else-if="account.role !== 'RIDER'" class="message">Pembayaran tersedia untuk akun rider.</p>
          <button v-else class="button button-solid" type="button" :disabled="busy || overLimit" @click="checkout">
            <span v-if="busy" class="loading-spinner" aria-hidden="true" />
            {{ busy ? 'Membuat pesanan…' : 'Buat pesanan QRIS' }}
          </button>
          <div class="gallery-actions">
            <NuxtLink v-if="account?.role === 'RIDER'" class="text-button" to="/pesanan">Riwayat pesanan</NuxtLink>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
