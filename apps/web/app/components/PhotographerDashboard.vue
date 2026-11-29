<script setup lang="ts">
import { useRoute, useRouter } from '#app'
import { computed, onMounted, ref, watch } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideAccount } from '~/composables/useRideAccount'
import { useRideApi } from '~/composables/useRideApi'
import type { DriveCallback } from '~/utils/photographer-batches'
import {
  categoryLabels, localDate, slotLabels, statusLabels,
  type AuthUser, type Category, type Location, type Page, type Proposal, type RideEvent, type RideSession, type Slot,
} from '~/utils/ridephoto'

const props = defineProps<{ account: AuthUser }>()
const { status: accountStatus, refresh: refreshAccount } = useRideAccount()
const api = useRideApi()
const verification = computed(() => props.account.photographer?.status ?? 'PENDING')
const verified = computed(() => verification.value === 'VERIFIED')
const route = useRoute()
const router = useRouter()
const driveResult = route.query.drive
const driveCallback = ref<DriveCallback | undefined>(
  driveResult === 'connected' || driveResult === 'denied' || driveResult === 'error' ? driveResult : undefined,
)
const tab = ref<'sessions' | 'batches' | 'proposals' | 'payouts'>(driveCallback.value && verified.value ? 'batches' : 'sessions')
const tabs = computed(() => ({
  sessions: 'Jadwal saya',
  ...(verified.value ? { batches: 'Batch foto' } : {}),
  proposals: 'Usulan lokasi',
  ...(verified.value ? { payouts: 'Pencairan' } : {}),
}) as const)
const sessions = useDashboardList<RideSession>('/v1/photographer/sessions')
const proposals = useDashboardList<Proposal>('/v1/location-proposals')

const zone = ref<Location | null>(null)
const spot = ref<Location | null>(null)
const date = ref(localDate())
const slot = ref<Slot>('MORNING')
const category = ref<Category>('SUNMORI')
const eventId = ref('')
const events = ref<RideEvent[]>([])
const eventsBusy = ref(false)
const eventsFailed = ref(false)
const eventsReload = ref(0)
const schedule = useDashboardAction()
const proposalZone = ref<Location | null>(null)
const proposalName = ref('')
const notes = ref('')
const proposal = useDashboardAction()

function loadTab() {
  if (tab.value === 'sessions') void sessions.load()
  if (tab.value === 'proposals') void proposals.load()
}

onMounted(() => {
  loadTab()
  if (driveCallback.value) void router.replace({ query: { ...route.query, drive: undefined } })
})
watch(tab, loadTab)
const toast = computed(() => tab.value === 'sessions' ? schedule.success.value : tab.value === 'proposals' ? proposal.success.value : '')
watch(verified, (allowed) => { if (!allowed && (tab.value === 'batches' || tab.value === 'payouts')) tab.value = 'sessions' })
watch(zone, () => { spot.value = null })

watch([zone, date, eventsReload], async ([location, scheduledDate], _, onCleanup) => {
  eventId.value = ''
  events.value = []
  eventsBusy.value = false
  eventsFailed.value = false
  if (!location || !scheduledDate || !verified.value) return

  const request = new AbortController()
  onCleanup(() => request.abort())
  eventsBusy.value = true
  try {
    const result = await api<Page<RideEvent>>('/v1/events', {
      query: { zoneId: location.id, date: scheduledDate, limit: 100 },
      signal: request.signal,
    })
    if (!request.signal.aborted) events.value = result.items
  } catch {
    if (!request.signal.aborted) eventsFailed.value = true
  } finally {
    if (!request.signal.aborted) eventsBusy.value = false
  }
})

async function saveSchedule() {
  if (!zone.value) {
    schedule.success.value = ''
    schedule.error.value = 'Pilih zona dari daftar lokasi.'
    return
  }
  const body = {
    zoneId: zone.value.id, spotId: spot.value?.id, date: date.value,
    slot: slot.value, category: category.value, eventId: eventId.value || undefined,
  }
  if (await schedule.run(() => api('/v1/photographer/sessions', { method: 'POST', body }), 'Jadwal tersimpan.')) {
    await sessions.load(1)
  }
}

async function proposeLocation() {
  if (!proposalZone.value || !proposalName.value.trim()) {
    proposal.success.value = ''
    proposal.error.value = 'Pilih zona dari daftar dan isi nama titik foto.'
    return
  }
  const body = {
    parentId: proposalZone.value.id, name: proposalName.value.trim(), notes: notes.value.trim() || undefined,
  }
  if (await proposal.run(() => api('/v1/location-proposals', { method: 'POST', body }), 'Usulan dikirim ke admin.')) {
    proposalZone.value = null
    proposalName.value = ''
    notes.value = ''
    await proposals.load(1)
  }
}
</script>

<template>
  <div>
    <section class="verification-banner" aria-labelledby="verification-title">
      <div>
        <h2 id="verification-title">Verifikasi fotografer</h2>
        <p v-if="verification === 'PENDING'">Admin sedang meninjau akunmu. Setelah disetujui, kamu bisa membuat jadwal, mengelola batch foto, dan mengusulkan titik foto.</p>
        <p v-else-if="verification === 'REJECTED'">Permintaan verifikasi ditolak. Hubungi admin jika perlu ditinjau ulang.</p>
        <p v-else>Kamu bisa menambahkan jadwal, mengelola batch foto, dan mengusulkan titik foto.</p>
        <p v-if="accountStatus === 'error'" class="message message-error" role="alert">Status gagal dimuat. Coba lagi.</p>
      </div>
      <div class="verification-actions">
        <span class="status-tag" :data-status="verification" role="status">{{ statusLabels[verification] }}</span>
        <button
          class="button button-outline" type="button" :disabled="accountStatus === 'pending'"
          @click="refreshAccount()"
        >
          {{ accountStatus === 'pending' ? 'Memeriksa…' : 'Periksa status' }}
        </button>
      </div>
    </section>

    <div class="photographer-layout">
    <nav class="dashboard-nav photographer-nav" aria-label="Dasbor fotografer">
      <button
        v-for="(label, key) in tabs" :key="key" type="button"
        :aria-current="tab === key ? 'page' : undefined" @click="tab = key"
      >{{ label }}</button>
    </nav>

    <Transition name="workspace" mode="out-in">
    <div :key="tab" class="photographer-panel">
    <section v-if="tab === 'sessions'" class="dashboard-workspace" aria-labelledby="schedule-title">
      <div v-if="verified" class="dashboard-card">
        <h2 id="schedule-title">Buat jadwal</h2>
        <form class="form-stack" :aria-busy="schedule.busy.value" @submit.prevent="saveSchedule">
          <LocationPicker v-model="zone" label="Zona foto" kind="ZONE" required />
          <LocationPicker
            v-if="zone" :key="zone.id" v-model="spot" label="Titik foto (opsional)"
            kind="SPOT" :parent-id="zone.id"
          />
          <div class="field">
            <label for="schedule-date">Tanggal</label>
            <input id="schedule-date" v-model="date" type="date" required>
          </div>
          <div class="form-pair">
            <div class="field">
              <label for="schedule-slot">Slot</label>
              <select id="schedule-slot" v-model="slot" required>
                <option v-for="(label, key) in slotLabels" :key="key" :value="key">{{ label }}</option>
              </select>
            </div>
            <div class="field">
              <label for="schedule-category">Kategori</label>
              <select id="schedule-category" v-model="category" required>
                <option v-for="(label, key) in categoryLabels" :key="key" :value="key">{{ label }}</option>
              </select>
            </div>
          </div>
          <div v-if="zone && date" class="field">
            <label for="schedule-event">Acara resmi (opsional)</label>
            <select id="schedule-event" v-model="eventId" :disabled="eventsBusy || eventsFailed">
              <option value="">{{ eventsBusy ? 'Memuat acara…' : 'Sesi umum' }}</option>
              <option v-for="rideEvent in events" :key="rideEvent.id" :value="rideEvent.id">{{ rideEvent.name }}</option>
            </select>
            <div v-if="eventsFailed" class="inline-message" role="alert">
              <small>Acara gagal dimuat.</small>
              <button class="text-button" type="button" @click="eventsReload++">Coba lagi</button>
            </div>
          </div>
          <p v-if="schedule.error.value" class="message message-error" role="alert">{{ schedule.error.value }}</p>
          <button class="button button-solid" type="submit" :disabled="schedule.busy.value">
            {{ schedule.busy.value ? 'Menyimpan…' : 'Simpan jadwal' }}
          </button>
        </form>
      </div>
      <div class="dashboard-card workspace-list">
        <h2 :id="verified ? undefined : 'schedule-title'">Jadwal saya</h2>
        <DashboardList
          :result="sessions.result.value" :busy="sessions.busy.value" :error="sessions.error.value"
          empty="Belum ada jadwal yang kamu buat."
          @change="sessions.load($event)" @retry="sessions.load()"
        >
          <template #default="{ items }"><SessionList :items="items" /></template>
        </DashboardList>
      </div>
    </section>

    <PhotographerBatches
      v-else-if="tab === 'batches' && verified"
      :drive-callback="driveCallback"
      @schedule="tab = 'sessions'"
      @dismiss-callback="driveCallback = undefined"
    />

    <PhotographerPayouts v-else-if="tab === 'payouts' && verified" :key="account.id" />

    <section v-else-if="tab === 'proposals'" class="dashboard-workspace" aria-labelledby="proposal-title">
      <div v-if="verified" class="dashboard-card">
        <h2 id="proposal-title">Usulkan titik foto</h2>
        <form class="form-stack" :aria-busy="proposal.busy.value" @submit.prevent="proposeLocation">
          <LocationPicker v-model="proposalZone" label="Zona foto" kind="ZONE" required />
          <div class="field">
            <label for="proposal-name">Nama titik foto</label>
            <input id="proposal-name" v-model="proposalName" required maxlength="128">
          </div>
          <div class="field">
            <label for="proposal-notes">Catatan untuk admin (opsional)</label>
            <textarea id="proposal-notes" v-model="notes" rows="3" maxlength="1000" />
          </div>
          <p v-if="proposal.error.value" class="message message-error" role="alert">{{ proposal.error.value }}</p>
          <button class="button button-solid" type="submit" :disabled="proposal.busy.value">
            {{ proposal.busy.value ? 'Mengirim…' : 'Kirim usulan' }}
          </button>
        </form>
      </div>
      <div class="dashboard-card workspace-list">
        <h2 :id="verified ? undefined : 'proposal-title'">Riwayat usulan</h2>
        <DashboardList
          :result="proposals.result.value" :busy="proposals.busy.value" :error="proposals.error.value"
          empty="Belum ada usulan yang kamu kirim."
          @change="proposals.load($event)" @retry="proposals.load()"
        >
          <template #default="{ items }">
            <ul class="session-list">
              <li v-for="item in items" :key="item.id" class="session-row">
                <div>
                  <h3>{{ item.name }}</h3>
                  <p v-if="item.parent">{{ item.parent.name }}</p>
                  <p v-if="item.notes">{{ item.notes }}</p>
                </div>
                <span class="status-tag" :data-status="item.status">{{ statusLabels[item.status] }}</span>
              </li>
            </ul>
          </template>
        </DashboardList>
      </div>
    </section>
    </div>
    </Transition>
    </div>
    <DashboardToast :text="toast" />
  </div>
</template>
