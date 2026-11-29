<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue'

const props = defineProps<{ value: number }>()
const displayed = ref(props.value)
const format = new Intl.NumberFormat('id-ID').format
let frame = 0

watch(() => props.value, (next) => {
  cancelAnimationFrame(frame)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    displayed.value = next
    return
  }
  const from = displayed.value
  const started = performance.now()

  function advance(now: number) {
    const progress = Math.min(1, (now - started) / 360)
    displayed.value = Math.round(from + (next - from) * (1 - (1 - progress) ** 3))
    if (progress < 1) frame = requestAnimationFrame(advance)
  }

  frame = requestAnimationFrame(advance)
})

onScopeDispose(() => {
  if (frame) cancelAnimationFrame(frame)
})
</script>

<template>
  <span>
    <span aria-hidden="true">{{ format(displayed) }}</span>
    <span class="sr-only">{{ format(value) }}</span>
  </span>
</template>
