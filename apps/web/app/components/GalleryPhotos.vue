<script setup lang="ts">
import { navigateTo } from '#app'
import { computed, reactive } from 'vue'
import { cartLimit, useRideCart } from '~/composables/useRideCart'
import type { GalleryPhoto } from '~/utils/gallery'
import { formatPrice } from '~/utils/ridephoto'

defineProps<{ items: GalleryPhoto[] }>()
const unavailable = reactive(new Set<string>())
const attempts = reactive<Record<string, number>>({})
const cart = useRideCart()
const inCart = computed(() => new Set(cart.items.value.map(item => item.id)))

function retry(id: string) {
  attempts[id] = (attempts[id] ?? 0) + 1
  unavailable.delete(id)
}

function selectPhoto(photo: GalleryPhoto) {
  if (inCart.value.has(photo.id)) return navigateTo('/keranjang')
  cart.add(photo)
}
</script>

<template>
  <ul class="rider-photo-grid">
    <li v-for="(photo, index) in items" :key="photo.id" class="rider-photo-card">
      <div v-if="unavailable.has(photo.id)" class="rider-photo-image preview-unavailable">
        <p>Pratinjau tidak tersedia.</p>
        <button class="button button-outline" type="button" @click="retry(photo.id)">Muat ulang pratinjau</button>
      </div>
      <a
        v-else :href="photo.previewUrl" target="_blank" rel="noopener"
        :aria-label="`Buka pratinjau foto ${index + 1} oleh ${photo.photographerName} di tab baru`"
      >
        <img
          :key="attempts[photo.id] ?? 0" class="rider-photo-image" :src="photo.previewUrl"
          :alt="`Foto riding oleh ${photo.photographerName}`" :width="photo.width" :height="photo.height"
          loading="lazy" decoding="async" @error="unavailable.add(photo.id)"
        >
      </a>
      <div class="rider-photo-caption">
        <div>
          <h3>{{ photo.photographerName }}</h3>
          <p>{{ photo.license }}</p>
        </div>
        <strong>{{ formatPrice(photo.priceIdr) }}</strong>
      </div>
      <div class="rider-photo-cart">
        <button
          class="button button-outline" type="button"
          :disabled="!cart.ready.value || (!inCart.has(photo.id) && cart.items.value.length >= cartLimit)"
          @click="selectPhoto(photo)"
        >{{ inCart.has(photo.id) ? 'Lihat di keranjang' : cart.items.value.length >= cartLimit ? 'Keranjang penuh' : 'Tambah ke keranjang' }}</button>
      </div>
    </li>
  </ul>
</template>
