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
const wantsVisual = computed(() => route.query.visual === '1')
const { items: cartItems, total: cartTotal } = useRideCart()
const rankedCount = ref<number>()
const dateChip = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const scope = computed<GalleryScope | undefined>(() => {
  const { zoneId, date } = route.query
  if (typeof zoneId !== 'string' || !zoneId || zoneId.length > 128 || !calendarDate(date)) return
  const filters: GalleryScope = { zoneId, date }
  for (const field of ['sessionId', 'albumId', 'passageTime', 'spotId', 'photographerId'] as const) {
    const value = route.query[field]
    if (value !== undefined) {
      if (typeof value !== 'string' || !value || value.length > 128) return
      filters[field] = value
    }
  }
  return filters
})
type Option = { id: string; name: string }
const filterBase = computed(() => {
  if (!scope.value) return
  const { zoneId, date, sessionId, albumId } = scope.value
  return { zoneId, date, sessionId, albumId }
})
const options = await useAsyncData(
  computed(() => 'gallery-options:' + JSON.stringify(filterBase.value)),
  (_, { signal }) => filterBase.value
    ? api<{ spots: Option[]; photographers: Option[] }>('/v1/gallery/filters', { query: filterBase.value, signal })
    : Promise.resolve({ spots: [], photographers: [] }),
)
const passageTime = ref(scope.value?.passageTime ?? '')
const spotId = ref(scope.value?.spotId ?? '')
const photographerId = ref(scope.value?.photographerId ?? '')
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
  if (scope.value?.albumId) {
    const name = options.data.value?.photographers[0]?.name
    return name ? 'Album ' + name : 'Album foto'
  }
  return 'Hasil galeri'
})

watch(scopeKey, () => {
  rankedCount.value = undefined
  zone.value = null
  zoneEntered.value = false
  date.value = scope.value?.date ?? localDate()
  selectionError.value = ''
  editing.value = !scope.value
  restoreDetails()
})

function restoreDetails() {
  passageTime.value = scope.value?.passageTime ?? ''
  spotId.value = scope.value?.spotId ?? ''
  photographerId.value = scope.value?.photographerId ?? ''
}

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
  const sameDay = zoneId === scope.value?.zoneId && date.value === scope.value?.date
  const details = sameDay ? { sessionId: scope.value?.sessionId, albumId: scope.value?.albumId,
    spotId: spotId.value || undefined, photographerId: photographerId.value || undefined } : {}
  editing.value = false
  selectionError.value = ''
  const target = galleryLocation({ zoneId, date: date.value, ...details, passageTime: passageTime.value || undefined })
  await navigateTo({ ...target, query: { ...target.query, visual: wantsVisual.value ? '1' : undefined } })
  if (!wantsVisual.value) {
    await nextTick()
    manualGallery.value?.focus()
  }
}

async function editFilters() {
  editing.value = true
  await nextTick()
  filterForm.value?.focus()
}

async function cancelFilters() {
  restoreDetails()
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
        <NuxtLink class="gallery-back gallery-icon-button" :to="scope.albumId ? '/jelajahi' : '/'" :aria-label="scope.albumId ? 'Kembali ke daftar album' : 'Kembali ke beranda'">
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
        <h1>{{ wantsVisual ? 'Cari pakai foto motor' : 'Galeri foto riding' }}</h1>
        <p v-if="wantsVisual">Pilih zona dan tanggal riding untuk menemukan foto yang bisa dicari dengan referensi motormu.</p>
        <p v-else>Pilih zona dan tanggal untuk melihat foto dari fotografer riding.</p>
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
          <li v-if="scope.passageTime" class="gallery-chip gallery-mono">{{ scope.passageTime }} ±15 menit</li>
          <li v-if="scope.spotId" class="gallery-chip">{{ options.data.value?.spots.find(s => s.id === scope?.spotId)?.name ?? 'Spot terpilih' }}</li>
          <li v-if="scope.photographerId" class="gallery-chip">{{ options.data.value?.photographers.find(p => p.id === scope?.photographerId)?.name ?? 'Fotografer terpilih' }}</li>
          <li v-if="rankedCount !== undefined" class="gallery-chip gallery-chip-reference">Foto referensi</li>
        </ul>
        <div v-if="!editing" class="gallery-filter-actions">
          <button ref="filterButton" class="button button-outline" type="button" @click="editFilters">Ubah filter</button>
          <NuxtLink
            v-if="scope.albumId || scope.photographerId" class="button button-outline"
            :to="galleryLocation({ ...scope, albumId: undefined, photographerId: undefined })"
          >Semua fotografer</NuxtLink>
          <NuxtLink
            v-if="scope.sessionId && !scope.albumId" class="button button-outline"
            :to="galleryLocation({ ...scope, sessionId: undefined })"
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
        <div class="field">
          <label for="passage-time">Saya lewat sekitar</label>
          <input id="passage-time" v-model="passageTime" type="time" aria-describedby="passage-help">
          <small id="passage-help">Opsional · 15 menit sebelum dan sesudah jam ini.</small>
        </div>
        <template v-if="scope && !zoneEntered && date === scope.date">
          <div v-if="options.data.value?.spots.length" class="field">
            <label for="spot-filter">Spot foto</label>
            <select id="spot-filter" v-model="spotId"><option value="">Semua spot</option>
              <option v-for="spot in options.data.value.spots" :key="spot.id" :value="spot.id">{{ spot.name }}</option>
            </select>
          </div>
          <div v-if="!scope.albumId && options.data.value?.photographers.length" class="field">
            <label for="photographer-filter">Fotografer</label>
            <select id="photographer-filter" v-model="photographerId"><option value="">Semua fotografer</option>
              <option v-for="person in options.data.value.photographers" :key="person.id" :value="person.id">{{ person.name }}</option>
            </select>
          </div>
          <button v-if="options.error.value" type="button" class="text-button" @click="options.refresh()">Muat ulang daftar spot dan fotografer</button>
        </template>
        <button class="button button-solid search-button" type="submit">Lihat galeri</button>
        <button v-if="scope" class="text-button gallery-filter-cancel" type="button" @click="cancelFilters">Batal</button>
        <p v-if="selectionError" class="message message-error" role="alert">{{ selectionError }}</p>
      </form>

      <GallerySearch
        v-if="scope && gallery.data.value?.visualSearchEnabled && gallery.data.value.items.length"
        :key="scopeKey + wantsVisual" :scope="scope" :start-open="wantsVisual" @result-count="rankedCount = $event"
      />
      <div
        v-else-if="scope && wantsVisual && gallery.status.value === 'success' && gallery.data.value?.items.length"
        class="dashboard-card gallery-search" role="status"
      >
        <p>Pencarian dengan foto motor belum tersedia untuk pilihan ini.</p>
        <a class="text-button" href="#galeri-manual">Lihat galeri manual</a>
      </div>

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
            <strong v-else-if="scope.passageTime">Belum ada foto dengan jam pemotretan di rentang ini.</strong>
            <strong v-else-if="scope.albumId">Belum ada foto tersedia dengan filter album ini.</strong>
            <strong v-else-if="scope.sessionId">Belum ada foto untuk sesi ini.</strong>
            <strong v-else>Belum ada foto untuk lokasi dan tanggal ini.</strong>
            <p v-if="cursor"><NuxtLink class="text-button" :to="galleryLocation(scope)">Buka halaman pertama</NuxtLink></p>
            <p v-else-if="scope.passageTime"><NuxtLink class="text-button" :to="galleryLocation({ ...scope, passageTime: undefined })">Lihat semua jam, termasuk foto tanpa waktu kamera</NuxtLink></p>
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
