<script setup lang="ts">
import { useFetch, useSeoMeta } from '#app'
import { computed } from 'vue'

const { data, status, refresh } = await useFetch('/api/health', { retry: 0 })
const connected = computed(() => status.value === 'success' && data.value?.status === 'ok')
useSeoMeta({ title: 'Status layanan · RidePhoto', description: 'Periksa koneksi RidePhoto ke API.' })
</script>

<template>
  <div class="site-wrap status-page">
    <h1 class="text-5xl leading-tight font-bold tracking-tight sm:text-7xl">Status layanan</h1>
    <p class="mt-4 max-w-xl text-lg leading-relaxed text-muted">
      Periksa koneksi aplikasi web RidePhoto ke API.
    </p>

    <section aria-labelledby="api-heading" class="mt-12 border-y border-ink/25 py-6">
      <div class="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="api-heading" class="text-xl font-semibold">Koneksi API</h2>
          <p role="status" class="mt-2 flex items-center gap-2 text-muted">
            <span
              aria-hidden="true"
              class="size-2.5 shrink-0 rounded-full"
              :class="status === 'pending' ? 'bg-muted' : connected ? 'bg-green-700' : 'bg-orange-700'"
            ></span>
            <template v-if="status === 'pending'">Memeriksa koneksi…</template>
            <template v-else-if="connected">Terhubung</template>
            <template v-else>API belum dapat dihubungi.</template>
          </p>
        </div>
        <button
          type="button"
          :disabled="status === 'pending'"
          class="min-h-11 cursor-pointer rounded-md bg-ink px-5 py-2.5 font-semibold text-paper hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink disabled:cursor-wait disabled:opacity-65"
          @click="refresh()"
        >
          Periksa lagi
        </button>
      </div>
    </section>
  </div>
</template>
