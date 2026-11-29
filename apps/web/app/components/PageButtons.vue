<script setup lang="ts">
import type { Page } from '~/utils/ridephoto'

defineProps<{ result: Page<unknown>; busy?: boolean }>()
const emit = defineEmits<{ change: [page: number] }>()
</script>

<template>
  <nav v-if="result.total > result.limit" class="page-buttons" aria-label="Halaman hasil">
    <button type="button" class="button button-outline" :disabled="busy || result.page === 1" @click="emit('change', result.page - 1)">
      Sebelumnya
    </button>
    <span>Halaman {{ result.page }} dari {{ Math.ceil(result.total / result.limit) }}</span>
    <button
      type="button" class="button button-outline"
      :disabled="busy || result.page * result.limit >= result.total" @click="emit('change', result.page + 1)"
    >
      Berikutnya
    </button>
  </nav>
</template>
