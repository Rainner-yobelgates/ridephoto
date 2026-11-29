<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { apiMessage, categoryLabels, prettyDate, slotLabels, type RideSession } from '~/utils/ridephoto'
import { type DriveFolder, type DriveFolderPage, type PhotographerBatch } from '~/utils/photographer-batches'

const emit = defineEmits<{ saved: [batch: PhotographerBatch]; schedule: []; checkDrive: [] }>()
const api = useRideApi()
const sessions = useDashboardList<RideSession>('/v1/photographer/sessions')
const session = ref<RideSession | null>(null)
const folders = ref<DriveFolder[]>([])
const folder = ref<DriveFolder | null>(null)
const folderSearch = ref('')
const pageToken = ref<string>()
const foldersBusy = ref(false)
const foldersError = ref('')
const price = ref<number | ''>('')
const license = ref('')
const rightsConfirmed = ref(false)
const save = useDashboardAction()
let appliedSearch = ''
let folderRequest: AbortController | undefined

onMounted(() => {
  void sessions.load()
  void searchFolders()
})
onScopeDispose(() => folderRequest?.abort())

function sessionLabel(item: RideSession) {
  return [item.zone.name, prettyDate(item.date), slotLabels[item.slot], categoryLabels[item.category], item.event?.name]
    .filter(Boolean).join(' · ')
}

function chooseSession(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  session.value = sessions.result.value?.items.find(item => item.id === id) ?? null
}

function chooseFolder(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  folder.value = folders.value.find(item => item.id === id) ?? null
}

function searchFolders() {
  appliedSearch = folderSearch.value.trim()
  return loadFolders()
}

async function loadFolders(next?: string) {
  folderRequest?.abort()
  const request = new AbortController()
  folderRequest = request
  foldersBusy.value = true
  foldersError.value = ''
  if (!next) {
    folders.value = []
    pageToken.value = undefined
  }
  try {
    const result = await api<DriveFolderPage>('/v1/photographer/drive/folders', {
      query: { q: appliedSearch || undefined, pageToken: next },
      signal: request.signal,
    })
    if (request.signal.aborted) return
    const seen = new Set(folders.value.map(item => item.id))
    folders.value = [...folders.value, ...result.items.filter(item => !seen.has(item.id))]
    pageToken.value = result.nextPageToken
  } catch (error) {
    if (!request.signal.aborted) {
      foldersError.value = apiMessage(error)
      emit('checkDrive')
    }
  } finally {
    if (!request.signal.aborted) foldersBusy.value = false
  }
}

async function createBatch() {
  if (!session.value || !folder.value || !Number.isInteger(price.value) || !license.value.trim() || !rightsConfirmed.value) {
    save.error.value = 'Pilih sesi dan folder, isi harga serta lisensi, lalu nyatakan hak jual.'
    return
  }
  const body = {
    sessionId: session.value.id, folderId: folder.value.id, priceIdr: price.value,
    license: license.value.trim(), rightsConfirmed: true,
  }
  const saved = await save.run(async () => {
    const batch = await api<PhotographerBatch>('/v1/photographer/batches', { method: 'POST', body })
    folder.value = null
    price.value = ''
    license.value = ''
    rightsConfirmed.value = false
    emit('saved', batch)
  }, 'Batch ditambahkan ke antrean.')
  if (!saved) emit('checkDrive')
}
</script>

<template>
  <form class="form-stack" :aria-busy="save.busy.value" @submit.prevent="createBatch">
    <div class="field">
      <label for="batch-session">Sesi tujuan</label>
      <select
        id="batch-session" :value="session?.id ?? ''" required
        :disabled="sessions.busy.value || !!sessions.error.value || !sessions.result.value?.items.length || save.busy.value"
        @change="chooseSession"
      >
        <option value="">{{ sessions.busy.value ? 'Memuat sesi…' : 'Pilih sesi' }}</option>
        <option v-if="session && !sessions.result.value?.items.some(item => item.id === session?.id)" :value="session.id">
          {{ sessionLabel(session) }}
        </option>
        <option v-for="item in sessions.result.value?.items" :key="item.id" :value="item.id">{{ sessionLabel(item) }}</option>
      </select>
      <div v-if="sessions.error.value" class="inline-message" role="alert">
        <small>{{ sessions.error.value }}</small>
        <button class="text-button" type="button" @click="sessions.load()">Muat ulang sesi</button>
      </div>
      <div v-else-if="sessions.result.value?.total === 0" class="inline-message">
        <small>Buat jadwal untuk memilih sesi tujuan.</small>
        <button class="text-button" type="button" @click="emit('schedule')">Buat jadwal</button>
      </div>
      <PageButtons
        v-if="sessions.result.value" :result="sessions.result.value" :busy="sessions.busy.value || save.busy.value"
        @change="sessions.load($event)"
      />
    </div>

    <div class="field">
      <label for="folder-query">Cari folder di Google Drive</label>
      <div class="folder-search">
        <input
          id="folder-query" v-model="folderSearch" type="search" maxlength="120" autocomplete="off"
          :disabled="save.busy.value" @keydown.enter.prevent="searchFolders"
        >
        <button class="button button-outline" type="button" :disabled="save.busy.value" @click="searchFolders">Cari</button>
      </div>
    </div>
    <div class="field" :aria-busy="foldersBusy">
      <label for="batch-folder">Folder foto</label>
      <select
        id="batch-folder" :value="folder?.id ?? ''" required
        :disabled="foldersBusy || (!folders.length && !folder) || save.busy.value" @change="chooseFolder"
      >
        <option value="">{{ foldersBusy ? 'Memuat folder…' : 'Pilih folder' }}</option>
        <option v-if="folder && !folders.some(item => item.id === folder?.id)" :value="folder.id">{{ folder.name }}</option>
        <option v-for="item in folders" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <div v-if="foldersError" class="inline-message" role="alert">
        <small>{{ foldersError }}</small>
        <button class="text-button" type="button" @click="loadFolders(pageToken)">Muat ulang folder</button>
      </div>
      <small v-else-if="!foldersBusy && !folders.length" role="status">Tidak ada folder yang cocok.</small>
      <button
        v-if="pageToken" class="button button-outline folder-more" type="button"
        :disabled="foldersBusy || save.busy.value" @click="loadFolders(pageToken)"
      >Tampilkan folder lainnya</button>
    </div>

    <div class="field">
      <label for="batch-price">Harga per foto (Rp)</label>
      <input id="batch-price" v-model="price" type="number" inputmode="numeric" min="1" max="2147483647" step="1" required :disabled="save.busy.value">
    </div>
    <div class="field">
      <label for="batch-license">Lisensi</label>
      <textarea id="batch-license" v-model="license" maxlength="300" rows="3" required :disabled="save.busy.value" />
    </div>
    <label class="rights-check">
      <input v-model="rightsConfirmed" type="checkbox" required :disabled="save.busy.value">
      <span>Saya memiliki hak untuk menjual foto dalam folder ini.</span>
    </label>
    <p v-if="save.error.value" class="message message-error" role="alert">{{ save.error.value }}</p>
    <p v-if="save.success.value" class="message message-success" role="status">{{ save.success.value }}</p>
    <button
      class="button button-solid" type="submit"
      :disabled="save.busy.value || !sessions.result.value?.total || (!folder && !folders.length)"
    >{{ save.busy.value ? 'Menyimpan batch…' : 'Mulai pengindeksan' }}</button>
  </form>
</template>
