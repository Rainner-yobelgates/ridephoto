<script setup lang="ts" generic="T">
import type { Page } from '~/utils/ridephoto'

defineProps<{
  result?: Page<T>
  busy: boolean
  error: string
  empty: string
}>()

const emit = defineEmits<{ change: [page: number]; retry: [] }>()
</script>

<template>
  <div :aria-busy="busy" class="dashboard-list">
    <p v-if="busy" class="empty-state" role="status">Memuat daftar…</p>
    <div v-else-if="error" class="empty-state flex-state">
      <p role="alert">{{ error }}</p>
      <button class="button button-outline" type="button" @click="emit('retry')">Coba lagi</button>
    </div>
    <template v-else-if="result?.items.length">
      <slot :items="result.items" />
      <PageButtons :result="result" @change="emit('change', $event)" />
    </template>
    <p v-else class="empty-state">{{ empty }}</p>
  </div>
</template>
