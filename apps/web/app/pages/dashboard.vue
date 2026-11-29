<script setup lang="ts">
import { navigateTo, useSeoMeta } from '#app'
import { computed, ref } from 'vue'
import { useRideAccount } from '~/composables/useRideAccount'
import { useRideApi } from '~/composables/useRideApi'
import { apiMessage, apiStatus, roleLabels } from '~/utils/ridephoto'

useSeoMeta({ title: 'Dasbor · RidePhoto', robots: 'noindex' })

const { data: account, status, refresh } = useRideAccount()
const api = useRideApi()
const busy = ref(false)
const error = ref('')
const heading = computed(() => account.value ? `Dasbor ${roleLabels[account.value.role].toLowerCase()}` : 'Dasbor')

async function logout() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await api<void>('/v1/auth/logout', { method: 'POST' })
  } catch (failure) {
    if (apiStatus(failure) !== 401) {
      error.value = apiMessage(failure)
      return
    }
  } finally {
    busy.value = false
  }
  account.value = null
  await navigateTo('/')
}
</script>

<template>
  <div>
    <header class="dashboard-heading">
      <div class="site-wrap dashboard-heading-inner">
        <div>
          <h1>{{ heading }}</h1>
          <p v-if="account">{{ account.displayName }}</p>
        </div>
        <div v-if="account">
          <button
            class="button button-soft-dark"
            type="button" :disabled="busy"
            @click="logout"
          >
            {{ busy ? 'Sedang keluar…' : 'Keluar' }}
          </button>
          <p v-if="error" class="logout-error" role="alert">{{ error }}</p>
        </div>
      </div>
    </header>

    <div class="site-wrap dashboard-body">
      <template v-if="account">
        <AdminDashboard v-if="account.role === 'ADMIN'" />
        <PhotographerDashboard v-else-if="account.role === 'PHOTOGRAPHER'" :account="account" />
        <div v-else class="batch-workspace">
          <section class="dashboard-card rider-card" aria-labelledby="rider-title">
            <div>
              <h2 id="rider-title">Cari jadwal riding</h2>
              <p class="muted">Lihat sesi foto di lokasi dan tanggal riding kamu.</p>
            </div>
            <NuxtLink class="button button-solid" to="/">Jelajahi zona foto</NuxtLink>
          </section>
          <section class="dashboard-card rider-card" aria-labelledby="rider-orders">
            <div>
              <h2 id="rider-orders">Pesanan foto</h2>
              <p class="muted">Periksa pembayaran dan unduh foto HD yang sudah dibayar.</p>
            </div>
            <NuxtLink class="button button-outline" to="/pesanan">Riwayat pesanan</NuxtLink>
          </section>
        </div>
      </template>
      <p v-else-if="status === 'pending'" class="empty-state" role="status">Memeriksa akun…</p>
      <div v-else-if="status === 'error'" class="empty-state flex-state">
        <p role="alert">Akun gagal dimuat.</p>
        <button class="button button-outline" type="button" @click="refresh()">Coba lagi</button>
      </div>
      <section v-else class="dashboard-card rider-card">
        <div>
          <h2>Masuk untuk membuka dasbor</h2>
          <p class="muted">Kamu juga bisa mencari jadwal tanpa akun.</p>
        </div>
        <NuxtLink class="button button-solid" to="/akun">Masuk</NuxtLink>
      </section>
    </div>
  </div>
</template>
