<script setup lang="ts">
defineProps<{ status: 'REQUESTED' | 'PAID' | 'REJECTED' }>()

const labels = {
  REQUESTED: 'Menunggu peninjauan',
  PAID: 'Transfer tercatat',
  REJECTED: 'Ditolak',
}
</script>

<template>
  <span class="status-tag" :data-status="status === 'REQUESTED' ? 'PENDING' : status">{{ labels[status] }}</span>
</template>
