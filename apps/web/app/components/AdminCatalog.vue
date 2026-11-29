<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { kindLabels, parentKinds, statusLabels, type Location, type LocationKind, type LocationStatus } from '~/utils/ridephoto'

const api = useRideApi()
const catalog = useDashboardList<Location>('/v1/admin/locations')
const create = useDashboardAction()
const review = useDashboardAction()
const name = ref('')
const slug = ref('')
const kind = ref<LocationKind>('PROVINCE')
const parent = ref<Location | null>(null)
const aliases = ref('')
const latitude = ref<number | ''>('')
const longitude = ref<number | ''>('')
const filter = ref('')
const search = ref('')
const parentKind = computed(() => parentKinds[kind.value])
const locationStatuses: LocationStatus[] = ['VERIFIED', 'CANDIDATE', 'DISABLED']
const reviewId = ref('')

watch(kind, () => { parent.value = null })
onMounted(() => { void load() })

function load(page?: number) {
  return catalog.load(page, { q: search.value || undefined })
}

function applyFilter() {
  search.value = filter.value.trim()
  void load(1)
}

async function createLocation() {
  const locationName = name.value.trim()
  if (!locationName || (parentKind.value && !parent.value)) {
    create.success.value = ''
    create.error.value = 'Isi nama lokasi dan pilih lokasi induk jika diperlukan.'
    return
  }
  const locationSlug = slug.value || locationName.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 96).replace(/^-|-$/g, '')
  if (!locationSlug) {
    create.success.value = ''
    create.error.value = 'Isi slug dengan huruf kecil, angka, atau tanda hubung.'
    return
  }
  const aliasList = aliases.value.split('\n').map(alias => alias.trim()).filter(Boolean)
  if (aliasList.length > 25 || aliasList.some(alias => alias.length > 128)) {
    create.success.value = ''
    create.error.value = 'Isi hingga 25 alias. Tiap alias maksimal 128 karakter.'
    return
  }

  const body = {
    name: locationName, slug: locationSlug, kind: kind.value, parentId: parentKind.value ? parent.value?.id : undefined,
    aliases: aliasList, latitude: latitude.value === '' ? undefined : latitude.value,
    longitude: longitude.value === '' ? undefined : longitude.value,
  }
  if (await create.run(() => api('/v1/admin/locations', { method: 'POST', body }), 'Lokasi ditambahkan sebagai kandidat.')) {
    name.value = ''
    slug.value = ''
    aliases.value = ''
    latitude.value = ''
    longitude.value = ''
    await load(1)
  }
}

async function changeStatus(item: Location, status: LocationStatus) {
  reviewId.value = item.id
  if (await review.run(
    () => api(`/v1/admin/locations/${item.id}`, { method: 'PATCH', body: { status } }),
    `Status ${item.name} diperbarui.`,
  )) await load()
}
</script>

<template>
  <section class="dashboard-workspace" aria-labelledby="catalog-title">
    <div class="dashboard-card">
      <h2 id="catalog-title">Tambah lokasi</h2>
      <form class="form-stack" :aria-busy="create.busy.value" @submit.prevent="createLocation">
        <div class="field">
          <label for="location-kind">Jenis lokasi</label>
          <select id="location-kind" v-model="kind">
            <option v-for="(label, key) in kindLabels" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
        <LocationPicker
          v-if="parentKind" :key="parentKind" v-model="parent"
          :label="`Lokasi induk · ${kindLabels[parentKind]}`" :kind="parentKind" scope="admin" required
        />
        <div class="field">
          <label for="location-name">Nama lokasi</label>
          <input id="location-name" v-model="name" required maxlength="128">
        </div>
        <div class="field">
          <label for="location-slug">Slug (opsional)</label>
          <input
            id="location-slug" v-model.trim="slug" maxlength="96" placeholder="nama-lokasi"
            pattern="[a-z0-9]+(?:\x2d[a-z0-9]+)*" aria-describedby="slug-help"
          >
          <small id="slug-help">Gunakan huruf kecil, angka, dan tanda hubung. Jika kosong, slug dibuat dari nama lokasi.</small>
        </div>
        <div class="field">
          <label for="location-aliases">Alias (opsional)</label>
          <textarea id="location-aliases" v-model="aliases" rows="3" maxlength="3224" aria-describedby="aliases-help" />
          <small id="aliases-help">Tulis satu alias per baris.</small>
        </div>
        <div class="form-pair">
          <div class="field">
            <label for="latitude">Lintang</label>
            <input id="latitude" v-model="latitude" type="number" min="-90" max="90" step="any">
          </div>
          <div class="field">
            <label for="longitude">Bujur</label>
            <input id="longitude" v-model="longitude" type="number" min="-180" max="180" step="any">
          </div>
        </div>
        <p v-if="create.error.value" class="message message-error" role="alert">{{ create.error.value }}</p>
        <p v-if="create.success.value" class="message message-success" role="status">{{ create.success.value }}</p>
        <button class="button button-solid" type="submit" :disabled="create.busy.value">
          {{ create.busy.value ? 'Menyimpan…' : 'Tambah kandidat' }}
        </button>
      </form>
    </div>

    <div class="dashboard-card workspace-list">
      <h2>Katalog lokasi</h2>
      <form class="filter-row" role="search" @submit.prevent="applyFilter">
        <div class="field">
          <label for="catalog-search">Nama atau alias</label>
          <input id="catalog-search" v-model="filter" type="search" maxlength="120" placeholder="Cari di katalog">
        </div>
        <button class="button button-outline" type="submit" :disabled="catalog.busy.value">Cari</button>
      </form>
      <p v-if="review.success.value" class="message message-success" role="status">{{ review.success.value }}</p>
      <DashboardList
        :result="catalog.result.value" :busy="catalog.busy.value" :error="catalog.error.value"
        :empty="search ? 'Tidak ada lokasi yang cocok.' : 'Belum ada lokasi di katalog.'"
        @change="load($event)" @retry="load()"
      >
        <template #default="{ items }">
          <ul class="admin-list">
            <li v-for="item in items" :key="item.id" class="admin-row">
              <div class="admin-row-heading">
                <div>
                  <h3>{{ item.name }}</h3>
                  <p>{{ kindLabels[item.kind] }}<span v-if="item.parent"> · {{ item.parent.name }}</span></p>
                </div>
                <span class="status-tag" :data-status="item.status">{{ statusLabels[item.status] }}</span>
              </div>
              <p v-if="item.aliases.length" class="item-detail">{{ item.aliases.join(' · ') }}</p>
              <div class="row-buttons">
                <template v-for="status in locationStatuses" :key="status">
                  <button
                    v-if="item.status !== status" class="button button-outline"
                    type="button" :disabled="review.busy.value"
                    @click="changeStatus(item, status)"
                  >
                    {{ status === 'VERIFIED' ? 'Verifikasi' : status === 'DISABLED' ? 'Nonaktifkan' : 'Jadikan kandidat' }}
                  </button>
                </template>
              </div>
              <p v-if="reviewId === item.id && review.error.value" class="message message-error" role="alert">{{ review.error.value }}</p>
            </li>
          </ul>
        </template>
      </DashboardList>
    </div>
  </section>
</template>
