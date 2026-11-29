<script setup lang="ts">
import { useAsyncData, useRoute, useSeoMeta } from '#app'
import { computed, ref, watch } from 'vue'
import { useRideAccount } from '~/composables/useRideAccount'
import { useRideApi } from '~/composables/useRideApi'
import { allowedQrisUrl, orderErrorData, orderStatusLabels, prettyOrderDate, type RiderOrder } from '~/utils/orders'
import { apiMessage, apiStatus, formatPrice } from '~/utils/ridephoto'

useSeoMeta({ title: 'Detail pesanan · RidePhoto', robots: 'noindex' })

const route = useRoute()
const api = useRideApi()
const { data: account, status: accountStatus, refresh: refreshAccount } = useRideAccount()
const id = computed(() => typeof route.params.id === 'string' ? route.params.id : '')
const orderPath = computed(() => `/v1/orders/${encodeURIComponent(id.value)}` as const)
const orderRequest = await useAsyncData(
  computed(() => `ridephoto-order:${account.value?.id ?? 'guest'}:${id.value}`),
  (_, { signal }) => account.value?.role === 'RIDER' ? api<RiderOrder>(orderPath.value, { signal }) : Promise.resolve(null),
)
const order = computed(() => orderRequest.data.value?.id === id.value ? orderRequest.data.value : undefined)
const qrUrl = computed(() => order.value?.status === 'PENDING' ? allowedQrisUrl(order.value.qrUrl) : undefined)
const qrUnavailable = ref(false)
const qrLoaded = ref(false)
const qrImage = ref<HTMLImageElement>()
const qrAttempt = ref(0)
const refreshing = ref(false)
const refreshError = ref('')
const refreshMessage = ref('')
const downloading = ref('')
const downloadErrors = ref<Record<string, string>>({})

watch(qrImage, (image) => {
  if (!image?.complete) return
  qrLoaded.value = image.naturalWidth > 0
  qrUnavailable.value = !qrLoaded.value
})
watch(qrUrl, () => { qrUnavailable.value = false; qrLoaded.value = false })
watch(id, () => {
  qrUnavailable.value = false
  refreshError.value = ''
  refreshMessage.value = ''
  downloadErrors.value = {}
})

async function refreshOrder() {
  if (refreshing.value || !order.value) return
  const currentId = id.value
  refreshing.value = true
  refreshError.value = ''
  refreshMessage.value = ''
  try {
    const updated = await api<RiderOrder>(`${orderPath.value}/refresh`, { method: 'POST', timeout: 20000 })
    if (currentId !== id.value) return
    orderRequest.data.value = updated
    qrUnavailable.value = false
    qrLoaded.value = false
    qrAttempt.value++
    refreshMessage.value = 'Status pembayaran diperbarui.'
  } catch (failure) {
    if (currentId === id.value) refreshError.value = apiMessage(failure)
  } finally {
    refreshing.value = false
  }
}

async function download(itemId: string) {
  if (downloading.value || order.value?.status !== 'PAID') return
  const currentId = id.value
  const path = `${orderPath.value}/items/${encodeURIComponent(itemId)}/download` as const
  downloading.value = itemId
  downloadErrors.value[itemId] = ''
  try {
    const grant = await api<{ url: string; expiresAt: string }>(path, { method: 'POST' })
    if (currentId !== id.value) return
    if (!grant.url.startsWith(`${path}?token=`)) throw new Error('Invalid download URL')
    const url = new URL(grant.url, window.location.origin)
    if (url.origin !== window.location.origin || url.pathname !== path || url.hash ||
        url.searchParams.size !== 1 || !url.searchParams.get('token')) {
      throw new Error('Invalid download URL')
    }
    window.location.assign(url.href)
  } catch (failure) {
    if (currentId !== id.value) return
    const code = orderErrorData(failure)?.code
    downloadErrors.value[itemId] = code === 'ORIGINAL_UNAVAILABLE' ? 'Foto asli tidak tersedia untuk diunduh.'
      : code === 'ORDER_NOT_PAID' ? 'Periksa status pembayaran sebelum mengunduh foto.'
        : code === 'DELIVERY_UNAVAILABLE' ? 'Layanan unduhan sedang tidak tersedia. Coba lagi sebentar.'
          : apiMessage(failure)
  } finally {
    downloading.value = ''
  }
}
</script>

<template>
  <div>
    <header class="checkout-heading">
      <div class="site-wrap checkout-wrap">
        <NuxtLink class="checkout-back text-button" to="/pesanan">Riwayat pesanan</NuxtLink>
        <h1>Detail pesanan</h1>
        <p v-if="order"><time :datetime="order.createdAt">{{ prettyOrderDate(order.createdAt) }} WIB</time></p>
      </div>
    </header>
    <div class="site-wrap checkout-wrap gallery-body">
      <p v-if="accountStatus === 'pending'" class="empty-state" role="status">Memeriksa akun…</p>
      <div v-else-if="accountStatus === 'error'" class="empty-state flex-state">
        <p role="alert">Akun gagal dimuat.</p>
        <button class="button button-outline" type="button" @click="refreshAccount()">Coba lagi</button>
      </div>
      <section v-else-if="!account" class="dashboard-card rider-card" aria-labelledby="order-login">
        <h2 id="order-login">Masuk untuk melihat pesanan</h2>
        <NuxtLink class="button button-solid" to="/akun?lanjut=pesanan">Masuk</NuxtLink>
      </section>
      <p v-else-if="account.role !== 'RIDER'" class="empty-state">Detail pesanan tersedia untuk akun rider.</p>
      <p v-else-if="orderRequest.status.value === 'pending'" class="empty-state" role="status">Memuat pesanan…</p>
      <div v-else-if="orderRequest.status.value === 'error'" class="empty-state flex-state">
        <p v-if="apiStatus(orderRequest.error.value) === 404" role="alert">Pesanan tidak ditemukan.</p>
        <p v-else role="alert">{{ apiMessage(orderRequest.error.value) }}</p>
        <button class="button button-outline" type="button" @click="orderRequest.refresh()">Coba lagi</button>
      </div>
      <div v-else-if="order" class="cart-grid">
        <section class="dashboard-card" aria-labelledby="order-items">
          <h2 id="order-items">Foto dalam pesanan</h2>
          <ul class="session-list">
            <li v-for="(item, index) in order.items" :key="item.id" class="session-row order-item">
              <div>
                <h3>Foto {{ index + 1 }} · {{ item.photographerName }}</h3>
                <p>{{ item.license }}</p>
                <p class="checkout-item-price">{{ formatPrice(item.priceIdr) }}</p>
              </div>
              <button
                v-if="order.status === 'PAID'" class="button button-solid" type="button" :disabled="!!downloading"
                :aria-describedby="downloadErrors[item.id] ? `download-error-${item.id}` : undefined"
                @click="download(item.id)"
              >{{ downloading === item.id ? 'Menyiapkan…' : 'Unduh foto HD' }}</button>
              <p
                v-if="downloadErrors[item.id]" :id="`download-error-${item.id}`"
                class="message message-error" role="alert"
              >{{ downloadErrors[item.id] }}</p>
            </li>
          </ul>
        </section>
        <section class="dashboard-card checkout-panel" :data-payment-status="order.status" aria-labelledby="order-payment">
          <h2 id="order-payment">Pembayaran QRIS</h2>
          <p class="cart-total"><span>Total pesanan</span><strong>{{ formatPrice(order.totalIdr) }}</strong></p>
          <span class="status-tag" :data-status="order.status" role="status">{{ orderStatusLabels[order.status] }}</span>
          <p v-if="order.status === 'PAID'" class="payment-success message message-success" role="status">
            <span class="payment-check" aria-hidden="true">&#10003;</span>
            Pembayaran diterima. Unduh foto HD dari daftar pesanan.
          </p>
          <template v-else-if="order.status === 'PENDING'">
            <p v-if="qrUrl && !qrUnavailable" class="muted">Pindai kode dengan aplikasi yang mendukung QRIS. Setelah membayar, periksa status pembayaran.</p>
            <p v-else-if="qrUnavailable" class="message">Kode QRIS gagal dimuat. Periksa status pembayaran untuk mencoba lagi.</p>
            <p v-else class="message">Kode QRIS belum tersedia. Periksa status pembayaran untuk memuatnya.</p>
            <div v-if="qrUrl && !qrUnavailable" class="qris-frame" :aria-busy="!qrLoaded">
              <p v-if="!qrLoaded" class="qris-loading" role="status"><span class="loading-spinner" aria-hidden="true" /> Memuat kode QRIS</p>
              <img
                ref="qrImage" :key="qrAttempt" class="qris-image" :src="qrUrl"
                alt="Kode QRIS Midtrans" width="256" height="256" referrerpolicy="no-referrer"
                @load="qrLoaded = true" @error="qrUnavailable = true"
              >
            </div>
          </template>
          <p v-else-if="order.status === 'REVIEW'" class="message">Pembayaran sedang ditinjau. Periksa lagi untuk melihat status terbaru.</p>
          <p v-else-if="order.status === 'EXPIRED'" class="message">Kode QRIS pesanan ini sudah kedaluwarsa.</p>
          <p v-if="refreshError" class="message message-error" role="alert">{{ refreshError }}</p>
          <p v-if="refreshMessage" class="message message-success" role="status">{{ refreshMessage }}</p>
          <button
            v-if="order.status === 'PENDING' || order.status === 'REVIEW'" class="button button-outline" type="button"
            :disabled="refreshing" @click="refreshOrder"
          ><span v-if="refreshing" class="loading-spinner" aria-hidden="true" />{{ refreshing ? 'Memeriksa…' : 'Periksa status pembayaran' }}</button>
        </section>
      </div>
      <p v-else class="empty-state" role="alert">Pesanan tidak ditemukan.</p>
    </div>
  </div>
</template>
