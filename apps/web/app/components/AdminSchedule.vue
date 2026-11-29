<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { localDate, prettyDate, type Location, type RideEvent, type RideSession } from '~/utils/ridephoto'

const props = defineProps<{ section: 'events' | 'sessions' }>()
const api = useRideApi()
const sessions = useDashboardList<RideSession>('/v1/admin/sessions')
const events = useDashboardList<RideEvent>('/v1/admin/events')
const create = useDashboardAction()
const zone = ref<Location | null>(null)
const name = ref('')
const date = ref(localDate())

function loadSection() {
  if (props.section === 'events') void events.load()
  else void sessions.load()
}

onMounted(loadSection)
watch(() => props.section, loadSection)

async function createEvent() {
  if (!zone.value || !name.value.trim()) {
    create.success.value = ''
    create.error.value = 'Pilih zona dari daftar dan isi nama acara.'
    return
  }
  const body = { name: name.value.trim(), zoneId: zone.value.id, date: date.value }
  if (await create.run(() => api('/v1/admin/events', { method: 'POST', body }), 'Acara resmi ditambahkan.')) {
    name.value = ''
    await events.load(1)
  }
}
</script>

<template>
  <section v-if="section === 'events'" class="dashboard-workspace" aria-labelledby="event-title">
    <div class="dashboard-card">
      <h2 id="event-title">Tambah acara resmi</h2>
      <form class="form-stack" :aria-busy="create.busy.value" @submit.prevent="createEvent">
        <div class="field">
          <label for="event-name">Nama acara</label>
          <input id="event-name" v-model="name" required maxlength="128">
        </div>
        <LocationPicker v-model="zone" label="Zona foto" kind="ZONE" required />
        <div class="field">
          <label for="event-date">Tanggal acara</label>
          <input id="event-date" v-model="date" type="date" required>
        </div>
        <p v-if="create.error.value" class="message message-error" role="alert">{{ create.error.value }}</p>
        <p v-if="create.success.value" class="message message-success" role="status">{{ create.success.value }}</p>
        <button class="button button-solid" type="submit" :disabled="create.busy.value">
          {{ create.busy.value ? 'Menyimpan…' : 'Tambah acara' }}
        </button>
      </form>
    </div>
    <div class="dashboard-card workspace-list">
      <h2>Acara resmi</h2>
      <DashboardList
        :result="events.result.value" :busy="events.busy.value" :error="events.error.value"
        empty="Belum ada acara resmi." @change="events.load($event)" @retry="events.load()"
      >
        <template #default="{ items }">
          <ul class="session-list">
            <li v-for="item in items" :key="item.id" class="session-row">
              <div>
                <h3>{{ item.name }}</h3>
                <p><time :datetime="item.date">{{ prettyDate(item.date) }}</time><span v-if="item.zone"> · {{ item.zone.name }}</span></p>
              </div>
            </li>
          </ul>
        </template>
      </DashboardList>
    </div>
  </section>

  <section v-else class="dashboard-card" aria-labelledby="shared-title">
    <h2 id="shared-title">Sesi foto</h2>
    <DashboardList
      :result="sessions.result.value" :busy="sessions.busy.value" :error="sessions.error.value"
      empty="Belum ada sesi foto." @change="sessions.load($event)" @retry="sessions.load()"
    >
      <template #default="{ items }"><SessionList :items="items" /></template>
    </DashboardList>
  </section>
</template>
