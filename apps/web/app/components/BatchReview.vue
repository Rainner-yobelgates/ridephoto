<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useDashboardList } from '~/composables/useDashboardList'
import { type BatchPhoto, type PhotographerBatch } from '~/utils/photographer-batches'
import { formatPrice } from '~/utils/ridephoto'

const props = defineProps<{ batch: PhotographerBatch; busy: boolean; connected: boolean; error: string; success: string }>()
const emit = defineEmits<{ close: []; publication: [published: boolean]; reindex: [] }>()
const photos = useDashboardList<BatchPhoto>(`/v1/photographer/batches/${encodeURIComponent(props.batch.id)}/photos`)
const title = ref<HTMLElement>()
const failed = reactive(new Set<string>())
const retries = reactive<Record<string, number>>({})
const confirmReindex = ref(false)

onMounted(() => {
  title.value?.focus()
  void photos.load()
})

function previewUrl(photoId: string) {
  return `/v1/photographer/batches/${encodeURIComponent(props.batch.id)}/photos/${encodeURIComponent(photoId)}/preview`
}

function retryPreview(id: string) {
  retries[id] = (retries[id] ?? 0) + 1
  failed.delete(id)
}
</script>

<template>
  <section class="dashboard-card batch-detail" aria-labelledby="batch-review-title">
    <h2 id="batch-review-title" ref="title" tabindex="-1">Tinjau foto</h2>
    <div class="batch-detail-header">
      <div>
        <h3>{{ batch.folderName }}</h3>
        <p class="muted">{{ formatPrice(batch.priceIdr) }} per foto · {{ batch.license }}</p>
      </div>
      <button class="button button-outline" type="button" @click="emit('close')">Tutup peninjauan</button>
    </div>

    <p class="muted">Pratinjau diberi watermark. Foto asli tetap privat di Google Drive.</p>
    <DashboardList
      :result="photos.result.value" :busy="photos.busy.value" :error="photos.error.value" empty="Belum ada foto yang dapat ditinjau."
      @change="photos.load($event)" @retry="photos.load()"
    >
      <template #default="{ items }">
        <ul class="batch-gallery">
          <li v-for="photo in items" :key="photo.id">
            <div v-if="failed.has(photo.id)" class="batch-preview preview-unavailable">
              <p role="status">Pratinjau tidak tersedia.</p>
              <button class="button button-outline" type="button" @click="retryPreview(photo.id)">Muat ulang pratinjau</button>
            </div>
            <img
              v-else :key="retries[photo.id] ?? 0" class="batch-preview"
              :src="previewUrl(photo.id)" :alt="`Pratinjau ber-watermark ${photo.name}`"
              :width="photo.width" :height="photo.height" loading="lazy" decoding="async"
              @error="failed.add(photo.id)"
            >
            <div class="batch-caption">
              <strong>{{ photo.name }}</strong>
              <span>{{ photo.width }} × {{ photo.height }} px</span>
            </div>
          </li>
        </ul>
      </template>
    </DashboardList>

    <p v-if="error" class="message message-error" role="alert">{{ error }}</p>
    <p v-if="success" class="message message-success" role="status">{{ success }}</p>
    <div v-if="confirmReindex" class="message">
      <p>RidePhoto akan memeriksa kembali foto di folder ini. Publikasi akan ditarik sampai kamu menerbitkan batch kembali.</p>
      <div class="row-buttons">
        <button class="button button-outline" type="button" :disabled="busy" @click="confirmReindex = false">Batal</button>
        <button class="button button-solid" type="button" :disabled="busy || !connected" @click="emit('reindex')">
          {{ busy ? 'Menjadwalkan…' : 'Mulai indeks ulang' }}
        </button>
      </div>
    </div>
    <div v-else class="batch-detail-header">
      <p v-if="!batch.published && !connected" class="muted">Hubungkan Google Drive untuk menerbitkan batch.</p>
      <div class="batch-tags">
        <button
          v-if="batch.published" class="button button-outline" type="button" :disabled="busy"
          @click="emit('publication', false)"
        >{{ busy ? 'Menyimpan…' : 'Tarik publikasi' }}</button>
        <button
          v-else class="button button-solid" type="button"
          :disabled="busy || !connected || batch.indexedCount === 0 || !photos.result.value?.total || !!photos.error.value"
          @click="emit('publication', true)"
        >{{ busy ? 'Menerbitkan…' : 'Terbitkan batch' }}</button>
        <button
          class="button button-outline" type="button" :disabled="busy || !connected" @click="confirmReindex = true"
        >Indeks ulang</button>
      </div>
    </div>
  </section>
</template>
