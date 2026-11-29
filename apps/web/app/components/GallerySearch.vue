<script setup lang="ts">
import { nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import type { GalleryScope, GallerySearchResult } from '~/utils/gallery'
import { apiStatus } from '~/utils/ridephoto'

const props = defineProps<{ scope: GalleryScope; startOpen?: boolean }>()
const emit = defineEmits<{ 'result-count': [count: number | undefined] }>()
const api = useRideApi()
const open = ref(!!props.startOpen)
const searchTitle = ref<HTMLElement>()
onMounted(() => {
  if (props.startOpen) searchTitle.value?.focus()
})
const fileInput = ref<HTMLInputElement>()
const resultsTitle = ref<HTMLElement>()
const selected = ref<File>()
const referencePreview = ref<string>()
watch(selected, (file, _, onCleanup) => {
  referencePreview.value = file ? URL.createObjectURL(file) : undefined
  const url = referencePreview.value
  if (url) onCleanup(() => URL.revokeObjectURL(url))
})
const error = ref('')
const canceled = ref(false)
const busy = ref(false)
const result = ref<GallerySearchResult>()
const mimeTypes = ['image/jpeg', 'image/png', 'image/webp']
const maxSize = 8 * 1024 * 1024
let request: AbortController | undefined

watch([open, result], ([visible, matches]) => emit('result-count', visible ? matches?.total : undefined))

function abortSearch() {
  request?.abort()
  request = undefined
  busy.value = false
}

onScopeDispose(abortSearch)

async function toggleSearch() {
  open.value = !open.value
  if (!open.value && busy.value) cancelSearch()
  if (open.value) {
    await nextTick()
    fileInput.value?.focus()
  }
}

function selectFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.item(0)
  abortSearch()
  selected.value = undefined
  error.value = ''
  canceled.value = false
  result.value = undefined
  if (!file) return
  if (!mimeTypes.includes(file.type)) error.value = 'Pilih foto berformat JPEG, PNG, atau WebP.'
  else if (file.size > maxSize) error.value = 'Ukuran foto paling banyak 8 MB.'
  else if (!file.size) error.value = 'File foto kosong. Pilih foto lain.'
  else selected.value = file
  if (!selected.value) input.value = ''
}

function cancelSearch() {
  abortSearch()
  canceled.value = true
}

function searchError(failure: unknown) {
  switch (apiStatus(failure)) {
    case 400: return 'Foto ini tidak bisa diproses. Coba gambar JPEG, PNG, atau WebP yang lain.'
    case 413: return 'Ukuran foto paling banyak 8 MB.'
    case 429: return 'Terlalu banyak pencarian. Tunggu sebentar atau buka galeri manual.'
    default: return 'Pencarian visual sedang tidak tersedia. Coba lagi atau buka galeri manual.'
  }
}

async function search() {
  if (!selected.value || busy.value) return
  const body = new FormData()
  body.append('image', selected.value)
  for (const [field, value] of Object.entries(props.scope)) {
    if (value) body.append(field, value)
  }

  const activeRequest = new AbortController()
  request = activeRequest
  busy.value = true
  result.value = undefined
  error.value = ''
  canceled.value = false
  try {
    const matches = await api<GallerySearchResult>('/v1/gallery/search', {
      method: 'POST', body, signal: activeRequest.signal, timeout: 20000,
    })
    if (request !== activeRequest) return
    result.value = matches
    busy.value = false
    await nextTick()
    resultsTitle.value?.focus()
  } catch (failure) {
    if (request === activeRequest) error.value = searchError(failure)
  } finally {
    if (request === activeRequest) {
      request = undefined
      busy.value = false
    }
  }
}
</script>

<template>
  <section class="dashboard-card gallery-search" aria-labelledby="gallery-search-title">
    <div class="gallery-search-heading">
      <h2 id="gallery-search-title" ref="searchTitle" tabindex="-1">Cari foto serupa</h2>
      <p class="muted">Gunakan foto motormu sebagai referensi.</p>
    </div>
    <button
      class="button button-outline" type="button"
      :aria-expanded="open" aria-controls="gallery-search-panel" @click="toggleSearch"
    >{{ open ? 'Tutup' : 'Pilih foto referensi' }}</button>
    <Transition name="reveal-panel">
    <div v-show="open" id="gallery-search-panel">
      <form class="gallery-upload" :aria-busy="busy" @submit.prevent="search">
        <div class="field">
          <label for="gallery-reference">Foto referensi</label>
          <div class="gallery-file-picker">
            <input
              id="gallery-reference" ref="fileInput" type="file" :accept="mimeTypes.join(',')"
              aria-describedby="gallery-file-hint gallery-privacy" @change="selectFile"
            >
            <span class="button button-outline" aria-hidden="true">Pilih foto</span>
            <span class="gallery-filename" aria-hidden="true">{{ selected?.name ?? 'Belum ada foto' }}</span>
          </div>
          <small id="gallery-file-hint">JPEG, PNG, atau WebP. Maksimal 8 MB.</small>
        </div>
        <figure v-if="referencePreview" class="reference-preview" :class="{ 'reference-preview--scanning': busy }">
          <img :src="referencePreview" alt="Pratinjau foto referensi yang dipilih">
        </figure>
        <p id="gallery-privacy" class="muted">
          Dengan memilih “Cari foto serupa”, kamu mengizinkan RidePhoto memproses foto ini untuk mencari kemiripan.
          Foto diproses sementara dan tidak disimpan.
        </p>
        <div class="gallery-actions">
          <button class="button button-solid" type="submit" :disabled="busy || !selected">
            {{ busy ? 'Sedang mencari…' : 'Cari foto serupa' }}
          </button>
          <button v-if="busy" class="button button-outline" type="button" @click="cancelSearch">Batalkan pencarian</button>
        </div>
      </form>

      <p v-if="busy" class="message search-busy" role="status"><span class="loading-spinner" aria-hidden="true" /> Mencari foto serupa di galeri ini…</p>
      <p v-if="canceled" class="message" role="status">Pencarian dibatalkan.</p>
      <div v-if="error" class="message message-error flex-state">
        <p role="alert">{{ error }}</p>
        <a class="text-button" href="#galeri-manual">Lihat galeri manual</a>
      </div>
      <section v-if="result?.items.length" class="gallery-ranked" aria-labelledby="gallery-ranked-title">
        <div class="gallery-section-heading">
          <div>
            <h3 id="gallery-ranked-title" ref="resultsTitle" tabindex="-1">Hasil paling mirip</h3>
            <p class="muted">Kandidat diurutkan menurut kemiripan visual.</p>
          </div>
          <a class="button button-outline" href="#galeri-manual">Lihat galeri manual</a>
        </div>
        <GalleryPhotos :items="result.items" ranked />
      </section>
      <div v-else-if="result" class="empty-state flex-state">
        <p ref="resultsTitle" tabindex="-1"><strong>Belum ada foto yang cukup mirip.</strong></p>
        <a class="button button-outline" href="#galeri-manual">Lihat galeri manual</a>
      </div>
    </div>
    </Transition>
  </section>
</template>
