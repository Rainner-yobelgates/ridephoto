<script setup lang="ts">
import { navigateTo } from '#app'
import { computed, nextTick, onScopeDispose, reactive, ref, useId, watch } from 'vue'
import { cartLimit, useRideCart } from '~/composables/useRideCart'
import type { GalleryPhoto } from '~/utils/gallery'
import { formatPrice } from '~/utils/ridephoto'

const props = defineProps<{ items: Array<GalleryPhoto & { score?: number }>; ranked?: boolean }>()
const viewer = ref<HTMLDialogElement>()
const viewerTitle = useId()
const activeIndex = ref<number>()
const activePhoto = computed(() => activeIndex.value === undefined ? undefined : props.items[activeIndex.value])
const viewerImageFailed = ref(false)
const galleryList = ref<HTMLElement>()
const added = ref<{ id: string; name: string }>()
let feedbackTimer: ReturnType<typeof setTimeout> | undefined
const formatSimilarity = new Intl.NumberFormat('id-ID', { style: 'percent' }).format
const unavailable = reactive(new Set<string>())
const attempts = reactive<Record<string, number>>({})
const loaded = reactive(new Set<string>())
const cart = useRideCart()
const inCart = computed(() => new Set(cart.items.value.map(item => item.id)))

function retry(id: string) {
  attempts[id] = (attempts[id] ?? 0) + 1
  unavailable.delete(id)
}

function selectPhoto(photo: GalleryPhoto) {
  if (inCart.value.has(photo.id)) return navigateTo('/keranjang')
  cart.add(photo)
  if (!inCart.value.has(photo.id)) return
  added.value = { id: photo.id, name: photo.photographerName }
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => { added.value = undefined }, 2500)
}

async function openViewer(index: number) {
  activeIndex.value = index
  viewerImageFailed.value = false
  await nextTick()
  viewer.value?.showModal()
}

function moveViewer(direction: number) {
  const index = (activeIndex.value ?? 0) + direction
  if (index < 0 || index >= props.items.length) return
  activeIndex.value = index
  viewerImageFailed.value = false
}

function closeViewer() {
  viewer.value?.close()
}

function markAlreadyLoaded() {
  // A cached image can finish loading before Vue hydrates its event handlers.
  galleryList.value?.querySelectorAll<HTMLImageElement>('img[data-photo-id]').forEach(image => {
    if (!image.complete || !image.dataset.photoId) return
    if (image.naturalWidth) loaded.add(image.dataset.photoId)
    else unavailable.add(image.dataset.photoId)
  })
}

watch(galleryList, markAlreadyLoaded, { flush: 'post' })
watch(() => props.items, closeViewer)
onScopeDispose(() => clearTimeout(feedbackTimer))
</script>

<template>
  <ul ref="galleryList" class="rider-photo-grid" :class="{ 'rider-photo-grid--ranked': ranked }">
    <li v-for="(photo, index) in items" :key="photo.id" class="rider-photo-card"
      :style="{ '--photo-index': Math.min(index, 5), '--photo-ratio': photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1.6 }"
    >
      <div v-if="unavailable.has(photo.id)" class="rider-photo-image preview-unavailable">
        <p>Pratinjau tidak tersedia.</p>
        <button class="button button-outline" type="button" @click="retry(photo.id)">Muat ulang pratinjau</button>
      </div>
      <a
        v-else class="rider-photo-preview" :class="{ 'photo-loading': !loaded.has(photo.id) }" :href="photo.previewUrl" target="_blank" rel="noopener"
        :aria-label="`Perbesar foto ${index + 1} oleh ${photo.photographerName}`"
        @click.exact.prevent="openViewer(index)"
      >
        <img
          :key="attempts[photo.id] ?? 0" class="rider-photo-image" :src="photo.previewUrl"
          :alt="`Foto riding oleh ${photo.photographerName}`" :width="photo.width" :height="photo.height"
          :data-photo-id="photo.id" :loading="index === 0 ? 'eager' : 'lazy'" decoding="async"
          @load="loaded.add(photo.id)" @error="unavailable.add(photo.id)"
        >
        <span v-if="photo.score !== undefined" class="rider-photo-tag rider-photo-match">
          Kemiripan {{ formatSimilarity(photo.score) }}
        </span>
        <span class="rider-photo-tag rider-photo-watermark">Ber-watermark</span>
      </a>
      <div class="rider-photo-caption">
        <div class="rider-photo-details">
          <p class="rider-photo-credit">{{ photo.photographerName }}</p>
          <p class="rider-photo-price">{{ formatPrice(photo.priceIdr) }}</p>
          <p class="rider-photo-license">{{ photo.license }}</p>
        </div>
        <button
          class="button rider-photo-action" :class="[inCart.has(photo.id) ? 'button-outline button-selected' : 'button-solid', { 'photo-added': added?.id === photo.id }]" type="button"
          :disabled="!cart.ready.value || (!inCart.has(photo.id) && cart.items.value.length >= cartLimit)"
          :aria-label="`${inCart.has(photo.id) ? 'Lihat' : 'Tambah'} foto ${index + 1} oleh ${photo.photographerName} ${inCart.has(photo.id) ? 'di' : 'ke'} keranjang`"
          @click="selectPhoto(photo)"
        >{{ inCart.has(photo.id) ? 'Di keranjang' : cart.items.value.length >= cartLimit ? 'Keranjang penuh' : 'Tambah foto' }}</button>
      </div>
    </li>
  </ul>
  <div class="gallery-live" role="status" aria-atomic="true">
    <Transition name="toast">
      <p v-if="added" :key="added.id" class="gallery-toast">Foto {{ added.name }} ditambahkan ke keranjang.</p>
    </Transition>
  </div>
  <dialog
    ref="viewer" class="photo-viewer" :aria-labelledby="viewerTitle"
    @click.self="closeViewer" @keydown.left.prevent="moveViewer(-1)" @keydown.right.prevent="moveViewer(1)"
  >
    <div v-if="activePhoto" class="photo-viewer-inner">
      <header>
        <h2 :id="viewerTitle">Foto oleh {{ activePhoto.photographerName }}</h2>
        <button type="button" class="button button-outline" autofocus @click="closeViewer">Tutup</button>
      </header>
      <img
        v-if="!viewerImageFailed" :key="activePhoto.id" :src="activePhoto.previewUrl"
        :alt="`Foto riding oleh ${activePhoto.photographerName}`" @error="viewerImageFailed = true"
      >
      <p v-else class="empty-state">Pratinjau foto gagal dimuat.</p>
      <footer aria-label="Navigasi pratinjau">
        <button type="button" class="button button-outline" :disabled="activeIndex === 0" @click="moveViewer(-1)">Sebelumnya</button>
        <span class="gallery-mono" aria-live="polite">{{ (activeIndex ?? 0) + 1 }} / {{ items.length }}</span>
        <button type="button" class="button button-outline" :disabled="activeIndex === items.length - 1" @click="moveViewer(1)">Berikutnya</button>
      </footer>
    </div>
  </dialog>
</template>
