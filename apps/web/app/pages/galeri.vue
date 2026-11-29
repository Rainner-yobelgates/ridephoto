<script setup lang="ts">
import { navigateTo, useAsyncData, useRoute, useSeoMeta } from '#app'
import { computed, nextTick, ref, watch } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { useRideCart } from '~/composables/useRideCart'
import { calendarDate, galleryLocation, type GalleryPage, type GalleryScope } from '~/utils/gallery'
import { formatPrice, localDate, prettyDate, type Location } from '~/utils/ridephoto'

useSeoMeta({
  title: 'Galeri foto riding · RidePhoto',
  description: 'Jelajahi foto riding berdasarkan zona foto dan tanggal.',
})

const route = useRoute()
const api = useRideApi()
const { items: cartItems, total: cartTotal } = useRideCart()
const rankedCount = ref<number>()
const dateChip = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const scope = computed<GalleryScope | undefined>(() => {
  const { zoneId, date, sessionId } = route.query
  if (typeof zoneId !== 'string' || !zoneId || zoneId.length > 128 || !calendarDate(date)) return
  return { zoneId, date, sessionId: typeof sessionId === 'string' && sessionId.length <= 128 ? sessionId || undefined : undefined }
})
const cursor = computed(() => typeof route.query.cursor === 'string' ? route.query.cursor : undefined)
const scopeKey = computed(() => scope.value ? JSON.stringify(scope.value) : '')
const editing = ref(!scope.value)
const zone = ref<Location | null>(null)
const zoneEntered = ref(false)
const date = ref(scope.value?.date ?? localDate())
const selectionError = ref('')
const manualGallery = ref<HTMLElement>()
const filterButton = ref<HTMLElement>()
const filterForm = ref<HTMLElement>()

const gallery = await useAsyncData(
  computed(() => `gallery:${scopeKey.value}:${cursor.value ?? ''}`),
  (_, { signal }) => {
    if (!scope.value) return Promise.resolve<GalleryPage>({
      items: [], limit: 24, hasNext: false, nextCursor: null, zone: null, visualSearchEnabled: false,
    })
    return api<GalleryPage>('/v1/gallery', { query: { ...scope.value, cursor: cursor.value, limit: 24 }, signal })
  },
)

const resultTitle = computed(() => {
  if (rankedCount.value !== undefined) return `${rankedCount.value} foto serupa`
  return 'Hasil galeri'
})

watch(scopeKey, () => {
  rankedCount.value = undefined
  zone.value = null
  zoneEntered.value = false
  date.value = scope.value?.date ?? localDate()
  selectionError.value = ''
  editing.value = !scope.value
})

function updateZoneInput(event: Event) {
  zoneEntered.value = !!(event.target as HTMLInputElement).value.trim()
}

async function applyFilters() {
  const zoneId = zone.value?.id ?? scope.value?.zoneId
  if (!zoneId || (!zone.value && zoneEntered.value)) {
    selectionError.value = 'Pilih zona dari daftar lokasi.'
    return
  }
  if (!calendarDate(date.value)) {
    selectionError.value = 'Pilih tanggal riding yang valid.'
    return
  }
  const sessionId = zoneId === scope.value?.zoneId && date.value === scope.value.date ? scope.value.sessionId : undefined
  editing.value = false
  selectionError.value = ''
  await navigateTo(galleryLocation({ zoneId, date: date.value, sessionId }))
  await nextTick()
  manualGallery.value?.focus()
}

async function editFilters() {
  editing.value = true
  await nextTick()
  filterForm.value?.focus()
}

async function cancelFilters() {
  zone.value = null
  zoneEntered.value = false
  date.value = scope.value?.date ?? localDate()
  selectionError.value = ''
  editing.value = false
  await nextTick()
  filterButton.value?.focus()
}

</script>

<template>
  <div class="gallery-page" :class="{ 'gallery-page--scoped': scope, 'gallery-page--cart': scope && cartItems.length }">
    <header v-if="scope" class="gallery-results-header">
      <div class="site-wrap gallery-results-inner">
        <NuxtLink class="gallery-back gallery-icon-button" to="/" aria-label="Kembali ke beranda">
          <span class="gallery-arrow" aria-hidden="true" />
        </NuxtLink>
        <h1>{{ resultTitle }}</h1>
        <NuxtLink class="gallery-cart-link gallery-icon-button" to="/keranjang" :aria-label="`Keranjang, ${cartItems.length} foto`">
          <span class="gallery-bag" aria-hidden="true" />
          <span class="gallery-mono" aria-hidden="true">{{ cartItems.length }}</span>
        </NuxtLink>
      </div>
    </header>

    <header v-else class="dashboard-heading">
      <div class="site-wrap">
        <h1>Galeri foto riding</h1>
        <p>Pilih zona dan tanggal untuk melihat foto dari fotografer riding.</p>
      </div>
    </header>

    <div class="site-wrap gallery-body">
      <div v-if="scope" class="gallery-filter-row">
        <ul class="gallery-chips" aria-label="Filter aktif">
          <li class="gallery-chip gallery-chip-zone">{{ gallery.data.value?.zone?.name ?? 'Zona terpilih' }}</li>
          <li class="gallery-chip gallery-mono">
            <time :datetime="scope.date" :aria-label="prettyDate(scope.date)">{{ dateChip.format(new Date(scope.date)) }}</time>
          </li>
          <li v-if="scope.sessionId" class="gallery-chip">Sesi terpilih</li>
          <li v-if="rankedCount !== undefined" class="gallery-chip gallery-chip-reference">Foto referensi</li>
        </ul>
        <div v-if="!editing" class="gallery-filter-actions">
          <button ref="filterButton" class="button button-outline" type="button" @click="editFilters">Ubah filter</button>
          <NuxtLink
            v-if="scope.sessionId" class="button button-outline"
            :to="galleryLocation({ zoneId: scope.zoneId, date: scope.date })"
          >Semua sesi</NuxtLink>
        </div>
      </div>

      <form v-if="editing" ref="filterForm" class="search-bar gallery-filters" aria-label="Filter galeri" tabindex="-1" @submit.prevent="applyFilters">
        <LocationPicker
          v-model="zone" label="Zona foto" kind="ZONE"
          :placeholder="scope ? gallery.data.value?.zone?.name ?? 'Zona saat ini' : 'Ketik nama zona atau alias'"
          :required="!scope" @input="updateZoneInput"
        />
        <div class="field">
          <label for="gallery-date">Tanggal riding</label>
          <input id="gallery-date" v-model="date" type="date" required>
        </div>
        <button class="button button-solid search-button" type="submit">Lihat galeri</button>
        <button v-if="scope" class="text-button gallery-filter-cancel" type="button" @click="cancelFilters">Batal</button>
        <p v-if="selectionError" class="message message-error" role="alert">{{ selectionError }}</p>
      </form>

      <GallerySearch
        v-if="scope && gallery.data.value?.visualSearchEnabled && gallery.data.value.items.length"
        :key="scopeKey" :scope="scope" @result-count="rankedCount = $event"
      />

      <section v-if="scope" id="galeri-manual" ref="manualGallery" class="gallery-manual" aria-labelledby="gallery-manual-title" tabindex="-1">
        <h2
          id="gallery-manual-title"
          :class="rankedCount === undefined ? 'sr-only' : 'gallery-manual-title'"
        >Galeri manual</h2>
        <div :aria-busy="gallery.status.value === 'pending'">
          <p v-if="gallery.status.value === 'pending'" class="empty-state" role="status">Memuat galeri…</p>
          <div v-else-if="gallery.status.value === 'error'" class="empty-state flex-state">
            <p role="alert">Galeri gagal dimuat.</p>
            <button class="button button-outline" type="button" @click="gallery.refresh()">Coba lagi</button>
          </div>
          <template v-else-if="gallery.data.value?.items.length">
            <GalleryPhotos :items="gallery.data.value.items" />
            <nav v-if="cursor || gallery.data.value.hasNext" class="page-buttons" aria-label="Halaman galeri">
              <NuxtLink v-if="cursor" class="button button-outline" :to="galleryLocation(scope)">Halaman pertama</NuxtLink>
              <NuxtLink v-if="gallery.data.value.nextCursor" class="button button-outline" :to="galleryLocation(scope, gallery.data.value.nextCursor)">Berikutnya</NuxtLink>
            </nav>
          </template>
          <div v-else class="empty-state">
            <strong v-if="cursor">Halaman ini tidak berisi foto.</strong>
            <strong v-else-if="scope.sessionId">Belum ada foto untuk sesi ini.</strong>
            <strong v-else>Belum ada foto untuk lokasi dan tanggal ini.</strong>
            <p v-if="cursor"><NuxtLink class="text-button" :to="galleryLocation(scope)">Buka halaman pertama</NuxtLink></p>
            <p v-else-if="scope.sessionId">Coba tampilkan semua sesi pada tanggal ini.</p>
            <p v-else>Coba tanggal lain atau pilih zona lain.</p>
          </div>
        </div>
      </section>
    </div>

    <Transition name="cart-bar">
    <aside v-if="scope && cartItems.length" class="gallery-cart-bar" aria-label="Ringkasan keranjang">
      <div class="site-wrap gallery-cart-inner">
        <div>
          <p>{{ cartItems.length }} foto di keranjang</p>
          <strong class="gallery-mono">{{ formatPrice(cartTotal) }}</strong>
        </div>
        <NuxtLink class="button button-solid" to="/keranjang">Checkout QRIS</NuxtLink>
      </div>
    </aside>
    </Transition>
  </div>
</template>
