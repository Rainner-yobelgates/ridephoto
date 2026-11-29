<script setup lang="ts">
import { useAsyncData, useSeoMeta, useState } from '#app'
import { nextTick, ref } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { galleryLocation } from '~/utils/gallery'
import { localDate, prettyDate, type Location, type Page, type RideSession } from '~/utils/ridephoto'

useSeoMeta({
  title: 'Jadwal foto riding · RidePhoto',
  description: 'Cari jadwal fotografer dan jelajahi galeri foto riding di zona terverifikasi.',
})

const api = useRideApi()
const date = useState('ridephoto-date', localDate)
const zone = ref<Location | null>(null)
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

async function search(location = zone.value) {
  if (!location) {
    selectionError.value = 'Pilih zona dari daftar lokasi.'
    return
  }
  if (!date.value) {
    selectionError.value = 'Pilih tanggal riding.'
    return
  }
  if (sessionsBusy.value) return
  selectionError.value = ''
  zone.value = location
  filters.value = { zone: location, date: date.value }
  sessions.value = undefined
  const pending = loadSessions()
  await nextTick()
  results.value?.focus()
  await pending
}

async function changeDirectoryPage(page: number) {
  directoryPage.value = page
  await directory.refresh()
}
</script>

<template>
  <div>
    <section class="hero" aria-labelledby="hero-title">
      <div class="site-wrap hero-inner">
        <div class="hero-content">
          <p class="eyebrow hero-eyebrow"><span aria-hidden="true" /> Direktori riding</p>
          <h1 id="hero-title">Jadwal foto<br><em>di jalurmu.</em></h1>
          <p class="hero-description">Pilih lokasi dan tanggal riding untuk melihat jadwal dan galeri foto di jalurmu.</p>
        </div>
        <img class="hero-image" src="/ride-corner.jpg" alt="" fetchpriority="high" width="1536" height="1024">
      </div>
    </section>

    <div class="site-wrap discover">
      <form class="search-bar" aria-label="Cari jadwal foto" @submit.prevent="search()">
        <LocationPicker
          v-model="zone" label="Kamu riding di mana?" kind="ZONE"
          placeholder="Ketik nama zona atau alias"
        />
        <div class="field search-date">
          <label for="ride-date">Tanggal riding</label>
          <input id="ride-date" v-model="date" type="date" required>
        </div>
        <button class="button button-solid search-button" type="submit" :disabled="sessionsBusy">
          <span class="search-icon" aria-hidden="true" />
          Cari jadwal
        </button>
        <p v-if="selectionError" class="message message-error" role="alert">{{ selectionError }}</p>
      </form>

      <section v-if="filters" ref="results" class="content-section" aria-labelledby="sessions-title" tabindex="-1">
        <div class="section-heading">
          <div>
            <h2 id="sessions-title">Jadwal di {{ filters.zone.name }}</h2>
            <p class="muted"><time :datetime="filters.date">{{ prettyDate(filters.date) }}</time></p>
          </div>
          <NuxtLink
            class="button button-solid" :to="galleryLocation({ zoneId: filters.zone.id, date: filters.date })"
          >Lihat galeri zona</NuxtLink>
        </div>
        <div :aria-busy="sessionsBusy">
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

      <section class="content-section" aria-labelledby="zones-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow section-eyebrow">Jelajahi lokasi</p>
            <h2 id="zones-title">Zona foto</h2>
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
              <li v-for="(location, index) in directory.data.value.items" :key="location.id">
                <button
                  class="zone-card" type="button" :disabled="sessionsBusy" :data-variant="index % 3"
                  @click="search(location)"
                >
                  <span class="zone-icon" aria-hidden="true" />
                  <span>
                    <strong>{{ location.name }}</strong>
                    <small v-if="location.parent">{{ location.parent.name }}</small>
                    <small v-else-if="location.aliases.length">{{ location.aliases[0] }}</small>
                  </span>
                  <span class="link-arrow" aria-hidden="true">↗</span>
                </button>
              </li>
            </ul>
            <PageButtons :result="directory.data.value" @change="changeDirectoryPage" />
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
