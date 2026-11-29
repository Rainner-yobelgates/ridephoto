<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ text: string }>()
const visible = ref(false)

watch(() => props.text, (text, _, onCleanup) => {
  visible.value = !!text
  if (!text) return
  const timer = setTimeout(() => { visible.value = false }, 5000)
  onCleanup(() => clearTimeout(timer))
}, { immediate: true })
</script>

<template>
  <div role="status" aria-atomic="true" class="dashboard-toast-region">
    <Transition name="toast">
      <div v-if="visible" class="dashboard-toast">
        <p>{{ text }}</p>
        <button class="button button-outline" type="button" @click="visible = false">Tutup</button>
      </div>
    </Transition>
  </div>
</template>
