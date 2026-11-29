<script setup lang="ts">
import { navigateTo, useAsyncData, useRoute, useSeoMeta } from '#app'
import { computed, nextTick, ref, watch } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { calendarDate, galleryLocation, type GalleryPage, type GalleryScope } from '~/utils/gallery'
import { localDate, prettyDate, type Location } from '~/utils/ridephoto'

useSeoMeta({
  title: 'Galeri foto riding · RidePhoto',
  description: 'Jelajahi foto riding berdasarkan zona foto dan tanggal.',
})

const route = useRoute()
const api = useRideApi()
const scope = computed<GalleryScope | undefined>(() => {
  const { zoneId, date, sessionId } = route.query
  if (typeof zoneId !== 'string' || !zoneId || zoneId.length > 128 || !calendarDate(date)) return
  return { zoneId, date, sessionId: typeof sessionId === 'string' && sessionId.length <= 128 ? sessionId || undefined : undefined }
})
const currentPage = computed(() => {
  const page = route.query.page
  return typeof page === 'string' && /^[1-9]\d{0,6}$/.test(page) && Number(page) <= 1000000 ? Number(page) : 1
})
const scopeKey = computed(() => scope.value ? JSON.stringify(scope.value) : '')
const editing = ref(!scope.value)
const zone = ref<Location | null>(null)
const zoneEntered = ref(false)
const date = ref(scope.value?.date ?? localDate())
const selectionError = ref('')
const manualHeading = ref<HTMLElement>()
const filterButton = ref<HTMLElement>()
const filterForm = ref<HTMLElement>()

const gallery = await useAsyncData(
  computed(() => `gallery:${scopeKey.value}:${currentPage.value}`),
  (_, { signal }) => {
    if (!scope.value) return Promise.resolve<GalleryPage>({
      items: [], page: 1, limit: 24, total: 0, zone: null, visualSearchEnabled: false,
    })
    return api<GalleryPage>('/v1/gallery', { query: { ...scope.value, page: currentPage.value, limit: 24 }, signal })
  },
)

watch(scopeKey, () => {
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
  manualHeading.value?.focus()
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

async function changePage(page: number) {
  if (!scope.value) return
  await navigateTo(galleryLocation(scope.value, page))
  await nextTick()
  manualHeading.value?.focus()
}
</script>

<template>
  <div>
    <header class="dashboard-heading gallery-heading">
      <div class="site-wrap">
        <h1>Galeri foto riding</h1>
        <p v-if="scope">
          <span v-if="gallery.data.value?.zone">{{ gallery.data.value.zone.name }} · </span>
          <time :datetime="scope.date">{{ prettyDate(scope.date) }}</time>
          <span v-if="scope.sessionId"> · Sesi terpilih</span>
        </p>
        <p v-else>Pilih zona dan tanggal untuk melihat foto dari fotografer riding.</p>
      </div>
    </header>

    <div class="site-wrap gallery-body">
      <div v-if="scope && !editing" class="gallery-actions">
        <button ref="filterButton" class="button button-outline" type="button" @click="editFilters">Ubah lokasi atau tanggal</button>
        <NuxtLink
          v-if="scope.sessionId" class="button button-outline"
          :to="galleryLocation({ zoneId: scope.zoneId, date: scope.date })"
        >Tampilkan semua sesi</NuxtLink>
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
        v-if="scope && gallery.data.value?.visualSearchEnabled && gallery.data.value.total"
        :key="scopeKey" :scope="scope"
      />

      <section v-if="scope" id="galeri-manual" class="gallery-manual" aria-labelledby="gallery-manual-title" tabindex="-1">
        <div class="gallery-section-heading">
          <div>
            <h2 id="gallery-manual-title" ref="manualHeading" tabindex="-1">Galeri manual</h2>
            <p v-if="gallery.status.value === 'success' && gallery.data.value?.total" class="muted">
              {{ gallery.data.value.total }} foto
            </p>
          </div>
        </div>
        <div :aria-busy="gallery.status.value === 'pending'">
          <p v-if="gallery.status.value === 'pending'" class="empty-state" role="status">Memuat galeri…</p>
          <div v-else-if="gallery.status.value === 'error'" class="empty-state flex-state">
            <p role="alert">Galeri gagal dimuat.</p>
            <button class="button button-outline" type="button" @click="gallery.refresh()">Coba lagi</button>
          </div>
          <template v-else-if="gallery.data.value?.items.length">
            <GalleryPhotos :items="gallery.data.value.items" />
            <PageButtons :result="gallery.data.value" @change="changePage" />
          </template>
          <div v-else class="empty-state">
            <strong v-if="gallery.data.value?.total">Halaman ini tidak berisi foto.</strong>
            <strong v-else-if="scope.sessionId">Belum ada foto untuk sesi ini.</strong>
            <strong v-else>Belum ada foto untuk lokasi dan tanggal ini.</strong>
            <p v-if="gallery.data.value?.total"><NuxtLink class="text-button" :to="galleryLocation(scope)">Buka halaman pertama</NuxtLink></p>
            <p v-else-if="scope.sessionId">Coba tampilkan semua sesi pada tanggal ini.</p>
            <p v-else>Coba tanggal lain atau pilih zona lain.</p>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
