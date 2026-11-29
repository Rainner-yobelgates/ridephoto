<script setup lang="ts">
import { useAsyncData, useRoute, useSeoMeta } from '#app'
import { computed } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { formatPrice, prettyDate, slotLabels, type Slot } from '~/utils/ridephoto'

type Album = { id: string; zone: string; date: string; photographer: string; slot: Slot; coverId: string; priceIdr: number }
const route = useRoute()
const api = useRideApi()
useSeoMeta({ title: 'Jelajahi album riding · RidePhoto' })
const slot = computed(() => typeof route.query.slot === 'string' ? route.query.slot : undefined)
const cursor = computed(() => typeof route.query.cursor === 'string' ? route.query.cursor : undefined)
const catalog = await useAsyncData(computed(() => 'albums:' + JSON.stringify([slot.value, cursor.value])),
  (_, { signal }) => api<{ items: Album[]; nextCursor: string | null }>('/v1/gallery/albums', {
    query: { slot: slot.value, cursor: cursor.value }, signal,
  }))
const days = computed(() => {
  const groups = new Map<string, Album[]>()
  for (const album of catalog.data.value?.items ?? []) {
    const group = groups.get(album.date) ?? []
    group.push(album)
    groups.set(album.date, group)
  }
  return Array.from(groups.entries())
})
</script>

<template>
  <div class="site-wrap content-section">
    <NuxtLink class="text-button" to="/">Beranda</NuxtLink>
    <h1>Jelajahi album riding</h1>
    <nav class="album-slots" aria-label="Filter sesi riding">
      <NuxtLink class="button" :class="slot ? 'button-outline' : 'button-solid'" :aria-current="!slot ? 'page' : undefined" to="/jelajahi">Semua jam</NuxtLink>
      <NuxtLink v-for="(label, key) in slotLabels" :key="key" class="button" :class="slot === key ? 'button-solid' : 'button-outline'"
        :aria-current="slot === key ? 'page' : undefined" :to="{ path: '/jelajahi', query: { slot: key } }">{{ label }}</NuxtLink>
    </nav>
    <p v-if="catalog.status.value === 'pending'" role="status">Memuat album…</p>
    <div v-else-if="catalog.error.value" class="empty-state"><p role="alert">Album gagal dimuat.</p>
      <button class="button button-outline" @click="catalog.refresh()">Coba lagi</button>
    </div>
    <template v-else>
      <section v-for="[day, albums] in days" :key="day">
        <h2>{{ prettyDate(day) }}</h2>
        <div class="album-catalog">
          <NuxtLink v-for="album in albums" :key="album.id" class="dashboard-card album-card" :to="'/album/' + album.id">
            <img :src="'/v1/gallery/' + album.coverId + '/preview'" width="480" height="320" loading="lazy" alt="">
            <h3>{{ album.zone }} · {{ slotLabels[album.slot] }}</h3>
            <span>{{ album.photographer }}</span><span>{{ formatPrice(album.priceIdr) }} per foto</span>
          </NuxtLink>
        </div>
      </section>
      <div v-if="!days.length" class="empty-state"><p>Belum ada album terbit di pilihan ini.</p>
        <NuxtLink class="text-button" to="/">Cari jadwal fotografer</NuxtLink>
      </div>
      <nav class="page-buttons" aria-label="Halaman album">
        <NuxtLink v-if="cursor" class="button button-outline" :to="{ path: '/jelajahi', query: { slot } }">Album terbaru</NuxtLink>
        <NuxtLink v-if="catalog.data.value?.nextCursor" class="button button-outline"
          :to="{ path: '/jelajahi', query: { slot, cursor: catalog.data.value.nextCursor } }">Album berikutnya</NuxtLink>
      </nav>
    </template>
  </div>
</template>
