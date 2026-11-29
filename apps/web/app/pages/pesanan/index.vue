<script setup lang="ts">
import { useSeoMeta } from '#app'
import { onMounted, watch } from 'vue'
import { useDashboardList } from '~/composables/useDashboardList'
import { useRideAccount } from '~/composables/useRideAccount'
import { orderStatusLabels, prettyOrderDate, type RiderOrder } from '~/utils/orders'
import { formatPrice } from '~/utils/ridephoto'

useSeoMeta({ title: 'Riwayat pesanan · RidePhoto', robots: 'noindex' })

const { data: account, status, refresh } = useRideAccount()
const orders = useDashboardList<RiderOrder>('/v1/orders')

function loadOrders() {
  if (account.value?.role === 'RIDER') void orders.load(1)
}
onMounted(loadOrders)
watch(account, loadOrders)
</script>

<template>
  <div>
    <header class="dashboard-heading">
      <div class="site-wrap">
        <h1>Riwayat pesanan</h1>
        <p>Lihat pembayaran dan unduhan foto riding kamu.</p>
      </div>
    </header>
    <div class="site-wrap dashboard-body">
      <p v-if="status === 'pending'" class="empty-state" role="status">Memeriksa akun…</p>
      <div v-else-if="status === 'error'" class="empty-state flex-state">
        <p role="alert">Akun gagal dimuat.</p>
        <button class="button button-outline" type="button" @click="refresh()">Coba lagi</button>
      </div>
      <section v-else-if="!account" class="dashboard-card rider-card" aria-labelledby="orders-login">
        <h2 id="orders-login">Masuk untuk melihat pesanan</h2>
        <NuxtLink class="button button-solid" to="/akun?lanjut=pesanan">Masuk</NuxtLink>
      </section>
      <p v-else-if="account.role !== 'RIDER'" class="empty-state">Riwayat pesanan tersedia untuk akun rider.</p>
      <section v-else class="dashboard-card" aria-labelledby="orders-title">
        <h2 id="orders-title">Pesanan saya</h2>
        <DashboardList
          :result="orders.result.value" :busy="orders.busy.value" :error="orders.error.value"
          empty="Belum ada pesanan foto." @change="orders.load($event)" @retry="orders.load()"
        >
          <template #default="{ items }">
            <ul class="session-list">
              <li v-for="order in items" :key="order.id" class="session-row">
                <div>
                  <h3><time :datetime="order.createdAt">{{ prettyOrderDate(order.createdAt) }} WIB</time></h3>
                  <p>{{ order.items.length }} foto · {{ formatPrice(order.totalIdr) }}</p>
                </div>
                <div class="gallery-actions">
                  <span class="status-tag" :data-status="order.status">{{ orderStatusLabels[order.status] }}</span>
                  <NuxtLink class="button button-outline" :to="`/pesanan/${encodeURIComponent(order.id)}`">Lihat pesanan</NuxtLink>
                </div>
              </li>
            </ul>
          </template>
        </DashboardList>
        <NuxtLink class="button button-outline" to="/galeri">Kembali ke galeri</NuxtLink>
      </section>
    </div>
  </div>
</template>
