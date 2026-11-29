<script setup lang="ts">
import { navigateTo, useAsyncData, useSeoMeta, useState } from '#app'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { calendarDate, galleryLocation } from '~/utils/gallery'
import { localDate, prettyDate, type Location, type Page, type RideSession } from '~/utils/ridephoto'

useSeoMeta({
  title: 'Temukan foto riding · RidePhoto',
  description: 'Cari jadwal fotografer dan jelajahi galeri foto riding di zona terverifikasi.',
})

const locationImages: Partial<Record<string, string>> = {
  'ciwidey-rancabali': 'ciwidey',
  'jalur-puncak': 'puncak',
  'kawasan-sentul': 'sentul',
  'lembang-ciater': 'lembang',
  'koridor-senayan': 'senayan',
}
const locationCredits = [
  { title: 'Rancabali', author: 'Felicia Tejo', file: 'Rancabali_1.jpg', license: 'by-sa/4.0' },
  { title: 'Puncak Pass', author: 'Azharfarhanr', file: 'Kebun_Teh_Puncak_Pass_Bogor_Jawa_Barat_Indonesia.jpg', license: 'by-sa/4.0' },
  { title: 'Sentul International Circuit 2009', author: 'Agus Wiyandoko', file: 'Sentul_International_Circuit_2009.jpg', license: 'by/2.0' },
  { title: 'Hutan pinus Lembang', author: 'Pijri Paijar', file: 'Hutan_pinus_tampak_bawah.jpg', license: 'by-sa/4.0' },
  { title: 'Plaza Senayan', author: 'Thank You (25 Millions ) views', file: 'Plaza_Senayan_(53107882178).jpg', license: 'by/2.0' },
]

const api = useRideApi()
const date = useState('ridephoto-date', localDate)
const zone = ref<Location | null>(null)
const visualSearchTarget = computed(() => ({
  path: '/galeri',
  query: zone.value && calendarDate(date.value)
    ? { zoneId: zone.value.id, date: date.value, visual: '1' }
    : { visual: '1' },
}))
const selectionError = ref('')
const directoryPage = ref(1)
const directory = await useAsyncData(
  'ridephoto-zone-directory',
  () => api<Page<Location>>('/v1/locations', { query: { kind: 'ZONE', limit: 6, page: directoryPage.value } }),
)

const filters = ref<{ zone: Location; date: string }>()
const sessions = ref<Page<RideSession>>()
const sessionsBusy = ref(false)
const sessionsFailed = ref(false)
const results = ref<HTMLElement | null>(null)
const hero = ref<HTMLElement | null>(null)
const zoneDirectory = ref<HTMLElement | null>(null)
let revealObserver: IntersectionObserver | undefined
let pointerMotion: MediaQueryList | undefined
let pointerFrame = 0

onMounted(() => {
  pointerMotion = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
  if (!zoneDirectory.value || !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  revealObserver = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return
    entry.target.classList.add('is-revealed')
    revealObserver?.disconnect()
  }, { threshold: .08 })
  revealObserver.observe(zoneDirectory.value)
})

onUnmounted(() => {
  revealObserver?.disconnect()
  if (pointerFrame) cancelAnimationFrame(pointerFrame)
})

function moveHero(event: PointerEvent) {
  if (!hero.value || event.pointerType !== 'mouse' || !pointerMotion?.matches) return
  const section = hero.value
  const bounds = section.getBoundingClientRect()
  const x = (event.clientX - bounds.left) / bounds.width - .5
  const y = (event.clientY - bounds.top) / bounds.height - .5
  if (pointerFrame) cancelAnimationFrame(pointerFrame)
  pointerFrame = requestAnimationFrame(() => {
    pointerFrame = 0
    section.style.setProperty('--hero-x', `${x * 14}px`)
    section.style.setProperty('--hero-y', `${y * 10}px`)
  })
}

function resetHero() {
  if (pointerFrame) cancelAnimationFrame(pointerFrame)
  pointerFrame = 0
  hero.value?.style.removeProperty('--hero-x')
  hero.value?.style.removeProperty('--hero-y')
}

async function loadSessions(page = 1) {
  if (!filters.value || sessionsBusy.value) return
  sessionsBusy.value = true
  sessionsFailed.value = false
  try {
    sessions.value = await api<Page<RideSession>>('/v1/sessions', {
      query: { zoneId: filters.value.zone.id, date: filters.value.date, page, limit: 12 },
    })
  } catch {
    sessionsFailed.value = true
  } finally {
    sessionsBusy.value = false
  }
}

function selectedScope(location: Location | null) {
  if (!location) {
    selectionError.value = 'Pilih zona dari daftar lokasi.'
    return
  }
  if (!calendarDate(date.value)) {
    selectionError.value = 'Pilih tanggal riding.'
    return
  }
  selectionError.value = ''
  return { zone: location, date: date.value }
}

function openGallery() {
  const selected = selectedScope(zone.value)
  if (selected) return navigateTo(galleryLocation({ zoneId: selected.zone.id, date: selected.date }))
}

async function search(location = zone.value) {
  if (sessionsBusy.value) return
  const selected = selectedScope(location)
  if (!selected) return
  zone.value = selected.zone
  filters.value = selected
  sessions.value = undefined
  const pending = loadSessions()
  await nextTick()
  results.value?.focus({ preventScroll: true })
  results.value?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  await pending
}

async function changeDirectoryPage(page: number) {
  directoryPage.value = page
  await directory.refresh()
}
</script>

<template>
  <div>
    <section ref="hero" class="hero" aria-labelledby="hero-title" @pointermove="moveHero" @pointerleave="resetHero">
      <div class="hero-media" aria-hidden="true">
        <img class="hero-image" src="/ride-corner.jpg" alt="" fetchpriority="high" width="1536" height="1024">
      </div>
      <div class="site-wrap hero-inner">
        <div class="hero-content">
          <h1 id="hero-title">
            <span>Temukan foto</span>
            <span><em>riding</em> kamu</span>
          </h1>
          <p class="hero-description">Pilih lokasi dan tanggal untuk menemukan foto dari fotografer di jalurmu.</p>
        </div>

        <form class="search-bar home-search" aria-label="Cari foto riding" @submit.prevent="openGallery">
          <LocationPicker
            v-model="zone" label="Lokasi riding" kind="ZONE"
            placeholder="Ketik nama zona atau alias"
          />
          <div class="field search-date">
            <label for="ride-date">Tanggal riding</label>
            <input id="ride-date" v-model="date" type="date" required>
          </div>
          <div class="home-search-actions">
            <button class="button button-outline search-button" type="button" :disabled="sessionsBusy" @click="search()">Lihat jadwal</button>
            <button class="button button-solid search-button" type="submit">
              <span class="search-icon" aria-hidden="true" />
              Cari foto
            </button>
          </div>
          <p v-if="selectionError" class="message message-error" role="alert">{{ selectionError }}</p>
        </form>
        <div class="hero-gallery-links">
          <NuxtLink class="button button-outline" :to="visualSearchTarget">Cari pakai foto motor</NuxtLink>
          <NuxtLink class="button button-outline" to="/jelajahi">Jelajahi album terbaru</NuxtLink>
        </div>
      </div>
    </section>

    <div class="site-wrap">

      <section v-if="filters" ref="results" class="content-section" aria-labelledby="sessions-title" tabindex="-1">
        <div class="location-detail">
          <div class="location-detail-hero">
            <img
              v-if="locationImages[filters.zone.slug]" class="location-detail-image"
              :src="`/locations/${locationImages[filters.zone.slug]}.jpg`" alt="" decoding="async"
            >
            <div>
              <a class="text-button" href="#zona-foto">Zona foto</a>
              <h2 id="sessions-title">{{ filters.zone.name }}</h2>
              <p v-if="filters.zone.parent" class="muted">{{ filters.zone.parent.name }}</p>
            </div>
            <NuxtLink
              class="button button-solid" :to="galleryLocation({ zoneId: filters.zone.id, date: filters.date })"
            >Lihat galeri zona</NuxtLink>
          </div>
          <form class="location-date-strip" aria-label="Ubah tanggal sesi" @submit.prevent="search(filters.zone)">
            <div class="field">
              <label for="location-date">Tanggal riding</label>
              <input id="location-date" v-model="date" type="date" required>
            </div>
            <button class="button button-outline search-button" type="submit" :disabled="sessionsBusy">Ubah tanggal</button>
          </form>
        </div>
        <div class="location-sessions" :aria-busy="sessionsBusy">
          <div class="location-sessions-heading">
            <h3>Sesi foto</h3>
            <time class="gallery-mono muted" :datetime="filters.date">{{ prettyDate(filters.date) }}</time>
          </div>
          <p v-if="sessionsBusy" class="empty-state" role="status">Memuat jadwal…</p>
          <div v-else-if="sessionsFailed" class="empty-state flex-state">
            <p role="alert">Jadwal gagal dimuat.</p>
            <button class="button button-outline" type="button" @click="loadSessions(sessions?.page)">Coba lagi</button>
          </div>
          <template v-else-if="sessions?.items.length">
            <SessionList :items="sessions.items" gallery />
            <PageButtons :result="sessions" :busy="sessionsBusy" @change="loadSessions" />
          </template>
          <div v-else class="empty-state">
            <strong>Belum ada jadwal di zona ini.</strong>
            <p>Coba tanggal lain atau pilih zona lain.</p>
          </div>
        </div>
      </section>

      <section id="zona-foto" ref="zoneDirectory" class="content-section" aria-labelledby="zones-title">
        <div class="section-heading">
          <div>
            <h2 id="zones-title">Jelajahi lokasi riding</h2>
          </div>
          <p class="muted">Pilih zona terverifikasi untuk melihat jadwalnya.</p>
        </div>
        <div :aria-busy="directory.status.value === 'pending'">
          <p v-if="directory.status.value === 'pending'" class="empty-state" role="status">Memuat zona foto…</p>
          <div v-else-if="directory.error.value" class="empty-state flex-state">
            <p role="alert">Zona foto gagal dimuat.</p>
            <button class="button button-outline" type="button" @click="directory.refresh()">Coba lagi</button>
          </div>
          <template v-else-if="directory.data.value?.items.length">
            <ul class="zone-grid">
              <li v-for="(location, index) in directory.data.value.items" :key="location.id" :style="{ '--zone-index': index }">
                <button
                  class="zone-card" type="button" :disabled="sessionsBusy"
                  :class="{ 'zone-card--photo': locationImages[location.slug] }"
                  :aria-current="location.id === filters?.zone.id ? 'location' : undefined"
                  @click="search(location)"
                >
                  <img
                    v-if="locationImages[location.slug]" class="zone-image" :src="`/locations/${locationImages[location.slug]}.jpg`"
                    alt="" loading="lazy" decoding="async" width="384" height="216"
                  >
                  <span v-else class="zone-icon" aria-hidden="true" />
                  <span class="zone-label">
                    <strong>{{ location.name }}</strong>
                    <small v-if="location.parent">{{ location.parent.name }}</small>
                    <small v-else-if="location.aliases.length">{{ location.aliases[0] }}</small>
                  </span>
                  <span class="link-arrow" aria-hidden="true">↗</span>
                </button>
              </li>
            </ul>
            <PageButtons :result="directory.data.value" @change="changeDirectoryPage" />
            <details class="location-credits">
              <summary>Kredit foto lokasi</summary>
              <p>Foto dari Wikimedia Commons. Foto ditampilkan dengan crop sesuai ukuran kartu.</p>
              <ul>
                <li v-for="credit in locationCredits" :key="credit.file">
                  <a class="text-button" :href="`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(credit.file)}`">{{ credit.title }}</a>
                  oleh {{ credit.author }} · <a class="text-button" :href="`https://creativecommons.org/licenses/${credit.license}/`">CC {{ credit.license.toUpperCase().replace('/', ' ') }}</a>
                </li>
              </ul>
            </details>
          </template>
          <div v-else class="empty-state flex-state">
            <div class="empty-with-icon">
              <span class="zone-icon" aria-hidden="true" />
              <div>
                <strong>Belum ada zona terverifikasi.</strong>
                <p>Zona akan muncul setelah diperiksa admin.</p>
              </div>
            </div>
            <NuxtLink class="button button-outline" to="/akun?daftar=1&peran=fotografer">Daftar sebagai fotografer</NuxtLink>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
