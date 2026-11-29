<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { apiMessage, formatPrice, type Page } from '~/utils/ridephoto'
import {
  driveStatusLabels, indexErrorLabel, indexStatusLabels,
  type DriveCallback, type DriveConnection, type PhotographerBatch,
} from '~/utils/photographer-batches'

defineProps<{ driveCallback?: DriveCallback }>()
const emit = defineEmits<{ schedule: []; dismissCallback: [] }>()
const api = useRideApi()
const drive = ref<DriveConnection>()
const driveBusy = ref(true)
const driveError = ref('')
const driveAction = useDashboardAction()
const redirecting = ref(false)
const confirmDisconnect = ref(false)
const connected = computed(() => drive.value?.status === 'CONNECTED')
const callbackLabels: Record<DriveCallback, string> = {
  connected: 'Google Drive berhasil dihubungkan.',
  denied: 'Izin Google Drive tidak diberikan.',
  error: 'Google Drive gagal dihubungkan. Coba hubungkan lagi.',
}
let driveRequest: AbortController | undefined

const path = '/v1/photographer/batches'
const batches = useDashboardList<PhotographerBatch>(path)
const batchAction = useDashboardAction()
const actionId = ref('')
const reviewId = ref('')
const shareStatus = ref<{ id: string; message: string }>()
async function copyAlbum(id: string) {
  try {
    await navigator.clipboard.writeText(new URL('/album/' + encodeURIComponent(id), window.location.origin).href)
    shareStatus.value = { id, message: 'Tautan album disalin.' }
  } catch {
    shareStatus.value = { id, message: 'Buka album untuk menyalin alamatnya dari browser.' }
  }
}
const listTitle = ref<HTMLElement>()
const reviewBatch = computed(() => batches.result.value?.items.find(batch => batch.id === reviewId.value && batch.indexStatus === 'READY'))
const pending = computed(() => batches.result.value?.items.some(batch => batch.indexStatus === 'QUEUED' || batch.indexStatus === 'PROCESSING'))
const pollPaused = ref(false)
let reviewTrigger: HTMLElement | null = null

onMounted(() => {
  void loadDrive()
  void batches.load()
})
onScopeDispose(() => driveRequest?.abort())

watch(
  [() => batches.result.value?.page, pending, batches.busy, batchAction.busy],
  ([page, hasPending, loading, changing], _, onCleanup) => {
    pollPaused.value = false
    if (!page || !hasPending || loading || changing) return
    const request = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let remaining = 30
    onCleanup(() => {
      clearTimeout(timer)
      request.abort()
    })

    async function refresh() {
      try {
        const result = await api<Page<PhotographerBatch>>(path, {
          query: { page, limit: batches.result.value?.limit }, signal: request.signal,
        })
        if (request.signal.aborted) return
        batches.result.value = result
        if (--remaining > 0 && pending.value) timer = setTimeout(refresh, 3000)
        else if (pending.value) pollPaused.value = true
      } catch {
        if (!request.signal.aborted) pollPaused.value = true
      }
    }
    timer = setTimeout(refresh, 3000)
  },
)

async function loadDrive() {
  driveRequest?.abort()
  const request = new AbortController()
  driveRequest = request
  driveBusy.value = !drive.value
  driveError.value = ''
  try {
    const status = await api<DriveConnection>('/v1/photographer/drive', { signal: request.signal })
    if (!request.signal.aborted) drive.value = status
  } catch (error) {
    if (!request.signal.aborted) driveError.value = apiMessage(error)
  } finally {
    if (!request.signal.aborted) driveBusy.value = false
  }
}

function connectDrive() {
  emit('dismissCallback')
  return driveAction.run(async () => {
    const { url } = await api<{ url: string }>('/v1/photographer/drive/connect', { method: 'POST' })
    window.location.assign(url)
    redirecting.value = true
  }, '')
}

async function disconnectDrive() {
  emit('dismissCallback')
  if (await driveAction.run(() => api('/v1/photographer/drive', { method: 'DELETE' }), 'Koneksi Google Drive diputus.')) {
    confirmDisconnect.value = false
    if (drive.value) drive.value = { ...drive.value, status: 'DISCONNECTED' }
    await Promise.all([loadDrive(), batches.load()])
  }
}

async function changePage(page = batches.result.value?.page ?? 1) {
  reviewId.value = ''
  await batches.load(page)
}

function upsertBatch(batch: PhotographerBatch) {
  const previous = batches.result.value
  if (!previous) return
  batches.result.value = {
    ...previous,
    items: previous.items.map(item => item.id === batch.id ? batch : item),
  }
}

function openReview(event: MouseEvent, batch: PhotographerBatch) {
  if (reviewId.value === batch.id) {
    void closeReview()
    return
  }
  reviewTrigger = event.currentTarget as HTMLElement
  reviewId.value = batch.id
}

async function closeReview() {
  reviewId.value = ''
  await nextTick()
  if (reviewTrigger?.isConnected) reviewTrigger.focus()
  else listTitle.value?.focus()
}

async function mutateBatch(batch: PhotographerBatch, published?: boolean) {
  if (batchAction.busy.value) return
  actionId.value = batch.id
  const batchPath = `${path}/${encodeURIComponent(batch.id)}` as const
  const message = published === undefined ? 'Batch dijadwalkan untuk diindeks ulang.'
    : published ? 'Batch diterbitkan.' : 'Publikasi batch ditarik.'
  const updated = await batchAction.run(async () => {
    const result = published === undefined
      ? await api<PhotographerBatch>(`${batchPath}/retry`, { method: 'POST' })
      : await api<PhotographerBatch>(`${batchPath}/publication`, { method: 'PATCH', body: { published } })
    upsertBatch(result)
    if (published === undefined && reviewId.value === batch.id) await closeReview()
  }, message)
  if (!updated) await loadDrive()
}
</script>

<template>
  <section class="batch-workspace" aria-label="Batch foto">
    <section class="dashboard-card" aria-labelledby="drive-title">
      <h2 id="drive-title">Google Drive</h2>
      <p v-if="driveCallback" class="message" :class="driveCallback === 'connected' ? 'message-success' : 'message-error'" role="status">
        {{ callbackLabels[driveCallback] }}
      </p>
      <p v-if="driveBusy" class="muted" role="status">Memeriksa koneksi…</p>
      <div v-else-if="driveError" class="empty-state flex-state">
        <p role="alert">{{ driveError }}</p>
        <button class="button button-outline" type="button" @click="loadDrive">Periksa koneksi</button>
      </div>
      <p v-else-if="drive && !drive.configured" class="message" role="status">Integrasi Google Drive belum tersedia.</p>
      <div v-else-if="drive" class="batch-drive-row">
        <span class="status-tag" :data-status="drive.status" role="status">{{ driveStatusLabels[drive.status] }}</span>
        <div v-if="confirmDisconnect" class="batch-disconnect">
          <p>Memutus koneksi akan menghentikan akses RidePhoto ke foto asli dari Google Drive.</p>
          <div class="row-buttons">
            <button class="button button-outline" type="button" :disabled="driveAction.busy.value" @click="confirmDisconnect = false">Batal</button>
            <button class="button button-solid" type="button" :disabled="driveAction.busy.value" @click="disconnectDrive">
              {{ driveAction.busy.value ? 'Memutus koneksi…' : 'Putuskan Google Drive' }}
            </button>
          </div>
        </div>
        <button
          v-else-if="connected" class="button button-outline" type="button"
          :disabled="driveAction.busy.value" @click="confirmDisconnect = true"
        >Putuskan koneksi</button>
        <button
          v-else class="button button-solid" type="button" :disabled="driveAction.busy.value || redirecting"
          @click="connectDrive"
        >{{ driveAction.busy.value || redirecting ? 'Membuka Google Drive…'
          : drive.status === 'RECONNECT_REQUIRED' ? 'Hubungkan ulang Google Drive' : 'Hubungkan Google Drive' }}</button>
      </div>
      <p v-if="driveAction.error.value" class="message message-error" role="alert">{{ driveAction.error.value }}</p>
      <p v-if="driveAction.success.value" class="message message-success" role="status">{{ driveAction.success.value }}</p>
    </section>

    <div class="dashboard-workspace">
      <section class="dashboard-card" aria-labelledby="create-batch-title">
        <h2 id="create-batch-title">Buat batch</h2>
        <BatchForm v-if="connected && drive?.configured" @saved="changePage(1)" @schedule="emit('schedule')" @check-drive="loadDrive" />
        <p v-else-if="driveBusy" class="empty-state" role="status">Memeriksa ketersediaan folder…</p>
        <p v-else-if="!drive?.configured" class="empty-state">Pemilihan folder akan tersedia setelah integrasi Google Drive aktif.</p>
        <p v-else class="empty-state">Hubungkan Google Drive untuk memilih folder foto.</p>
      </section>

      <section class="dashboard-card workspace-list" aria-labelledby="batches-title">
        <h2 id="batches-title" ref="listTitle" tabindex="-1">Batch saya</h2>
        <div v-if="pending" class="batch-drive-row">
          <p v-if="pollPaused" class="muted" role="status">Pembaruan otomatis dijeda. Muat ulang untuk melihat status terbaru.</p>
          <button class="button button-outline" type="button" :disabled="batches.busy.value || batchAction.busy.value" @click="batches.load()">
            Muat ulang status
          </button>
        </div>
        <DashboardList
          :result="batches.result.value" :busy="batches.busy.value" :error="batches.error.value" empty="Belum ada batch foto."
          @change="changePage" @retry="batches.load()"
        >
          <template #default="{ items }">
            <ul class="admin-list">
              <li v-for="batch in items" :key="batch.id" class="admin-row">
                <div class="admin-row-heading">
                  <h3>{{ batch.folderName }}</h3>
                  <div class="batch-tags" aria-live="polite">
                    <span class="status-tag" :data-status="batch.indexStatus">{{ indexStatusLabels[batch.indexStatus] }}</span>
                    <span class="status-tag" :data-status="batch.published ? 'PUBLISHED' : undefined">
                      {{ batch.published ? 'Terbit' : 'Belum terbit' }}
                    </span>
                  </div>
                </div>
                <p>{{ formatPrice(batch.priceIdr) }} per foto · {{ batch.license }}</p>
                <p class="batch-counts">
                  <MotionCount :value="batch.indexedCount" /> foto diindeks · <MotionCount :value="batch.skippedCount" /> dilewati
                </p>
                <div v-if="batch.indexStatus === 'PROCESSING'" class="batch-progress" role="progressbar" aria-label="Sedang mengindeks foto" />
                <p v-if="batch.indexStatus === 'FAILED'" class="message message-error">{{ indexErrorLabel(batch.errorCode) }}</p>
                <p v-if="actionId === batch.id && reviewId !== batch.id && batchAction.error.value" class="message message-error" role="alert">{{ batchAction.error.value }}</p>
                <p v-if="actionId === batch.id && reviewId !== batch.id && batchAction.success.value" class="message message-success" role="status">{{ batchAction.success.value }}</p>
                <div v-if="batch.indexStatus === 'FAILED' || batch.indexStatus === 'READY'" class="row-buttons">
                  <button
                    v-if="batch.indexStatus === 'FAILED'" class="button button-outline" type="button"
                    :disabled="!connected || batchAction.busy.value" @click="mutateBatch(batch)"
                  >Ulangi pengindeksan</button>
                  <button
                    v-if="batch.indexStatus === 'READY'" class="button button-outline" type="button"
                    :aria-expanded="reviewId === batch.id" @click="openReview($event, batch)"
                  >Tinjau foto</button>
                  <template v-if="batch.published && connected && batch.indexStatus === 'READY'">
                    <NuxtLink class="button button-outline" :to="'/album/' + batch.id">Buka album</NuxtLink>
                    <button class="text-button" type="button" @click="copyAlbum(batch.id)">Salin tautan album</button>
                    <span v-if="shareStatus?.id === batch.id" role="status">{{ shareStatus.message }}</span>
                  </template>
                </div>
              </li>
            </ul>
          </template>
        </DashboardList>
      </section>
    </div>

    <BatchReview
      v-if="reviewBatch" :key="reviewBatch.id" :batch="reviewBatch" :busy="batchAction.busy.value" :connected="connected"
      :error="actionId === reviewBatch.id ? batchAction.error.value : ''" :success="actionId === reviewBatch.id ? batchAction.success.value : ''"
      @close="closeReview" @publication="mutateBatch(reviewBatch, $event)" @reindex="mutateBatch(reviewBatch)"
    />
  </section>
</template>
