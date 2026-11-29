<script setup lang="ts">
import { createError, definePageMeta, navigateTo } from '#imports'
import { useRideApi } from '~/composables/useRideApi'
import { galleryLocation, type GalleryScope } from '~/utils/gallery'
import { apiStatus } from '~/utils/ridephoto'

definePageMeta({
  middleware: async to => {
    const id = String(to.params.id)
    let scope: GalleryScope
    try {
      scope = await useRideApi()<GalleryScope>(`/v1/gallery/albums/${encodeURIComponent(id)}`)
    } catch (error) {
      const missing = apiStatus(error) === 404
      throw createError({ statusCode: missing ? 404 : 503, statusMessage: missing ? 'Album tidak tersedia' : 'Album gagal dimuat' })
    }
    return navigateTo(galleryLocation(scope), { replace: true })
  },
})
</script>

<template><div /></template>
