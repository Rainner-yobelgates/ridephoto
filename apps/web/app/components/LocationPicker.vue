<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { type Location, type LocationKind, type Page } from '~/utils/ridephoto'

const props = defineProps<{
  label: string
  kind: LocationKind
  scope?: 'public' | 'admin'
  parentId?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
}>()

const selected = defineModel<Location | null>({ required: true })
const id = useId()
const listId = `${id}-options`
const text = ref(selected.value?.name ?? '')
const items = ref<Location[]>([])
const open = ref(false)
const focused = ref(false)
const active = ref(-1)
const loading = ref(false)
const failed = ref(false)
const api = useRideApi()

const expanded = computed(() => open.value && !props.disabled && !loading.value && !!items.value.length)

watch(selected, (location) => {
  if (location || !focused.value) text.value = location?.name ?? ''
})

watch(
  [open, text, () => props.kind, () => props.parentId],
  ([visible, query, kind, parentId], _, onCleanup) => {
    if (!visible) return
    const request = new AbortController()
    active.value = -1
    items.value = []
    failed.value = false
    loading.value = true

    const timer = setTimeout(async () => {
      try {
        const path = props.scope === 'admin' ? '/v1/admin/locations' : '/v1/locations'
        const response = await api<Page<Location>>(path, {
          query: { q: query.trim() || undefined, kind, parentId, limit: 7 },
          signal: request.signal,
        })
        if (!request.signal.aborted) items.value = response.items
      } catch {
        if (!request.signal.aborted) failed.value = true
      } finally {
        if (!request.signal.aborted) loading.value = false
      }
    }, 180)

    onCleanup(() => {
      clearTimeout(timer)
      request.abort()
    })
  },
)

function choose(item: Location) {
  selected.value = item
  text.value = item.name
  open.value = false
}

function blur() {
  focused.value = false
  open.value = false
  text.value = selected.value?.name ?? text.value
}

function move(offset: number) {
  open.value = true
  if (!items.value.length) return
  const start = active.value === -1 && offset < 0 ? 0 : active.value
  active.value = (start + offset + items.value.length) % items.value.length
}

function enter(event: KeyboardEvent) {
  const match = active.value >= 0 ? items.value[active.value] : (!selected.value ? items.value[0] : null)
  if (open.value && match) {
    event.preventDefault()
    choose(match)
  }
}
</script>

<template>
  <div class="field location-picker">
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      :value="text"
      type="text"
      :placeholder="placeholder ?? 'Ketik nama lokasi'"
      autocomplete="off"
      maxlength="120"
      role="combobox"
      aria-autocomplete="list"
      :aria-controls="expanded ? listId : undefined"
      :aria-expanded="expanded"
      :aria-activedescendant="expanded && active >= 0 ? `${listId}-${active}` : undefined"
      :disabled="disabled"
      :required="required"
      @input="text = ($event.target as HTMLInputElement).value; selected = null; open = true"
      @focus="focused = true; open = true"
      @blur="blur"
      @keydown.down.prevent="move(1)"
      @keydown.up.prevent="move(-1)"
      @keydown.enter="enter"
      @keydown.esc="open = false"
    >
    <Transition name="picker">
    <div v-if="open && !disabled" class="picker-popover">
      <p v-if="loading" class="picker-message" role="status">Mencari lokasi…</p>
      <p v-else-if="failed" class="picker-message" role="status">Lokasi gagal dimuat. Ketik lagi untuk mencoba ulang.</p>
      <ul v-else-if="expanded" :id="listId" class="picker-options" role="listbox" :aria-label="label">
        <li
          v-for="(item, index) in items" :id="`${listId}-${index}`" :key="item.id"
          role="option" :aria-selected="index === active"
          @pointerdown.prevent @click="choose(item)"
        >
          <strong>{{ item.name }}</strong>
          <span v-if="item.parent">{{ item.parent.name }}</span>
          <span v-else-if="item.aliases.length">{{ item.aliases.join(' · ') }}</span>
        </li>
      </ul>
      <p v-else class="picker-message" role="status">Lokasi tidak ditemukan. Coba nama lain.</p>
    </div>
    </Transition>
  </div>
</template>
