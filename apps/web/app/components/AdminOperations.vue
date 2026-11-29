<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { useRideApi } from '~/composables/useRideApi'
import { apiMessage, formatPrice } from '~/utils/ridephoto'

const groups = {
  batches: {
    title: 'Indeks batch foto',
    labels: { QUEUED: 'Dalam antrean', PROCESSING: 'Sedang diindeks', READY: 'Siap', FAILED: 'Gagal' },
  },
  embeddings: {
    title: 'Indeks pencarian visual',
    labels: { PROCESSING: 'Sedang diindeks', READY: 'Siap', FAILED: 'Gagal' },
  },
  orders: {
    title: 'Pesanan',
    labels: { PENDING: 'Menunggu pembayaran', PAID: 'Dibayar', EXPIRED: 'Kedaluwarsa', REFUNDED: 'Dana dikembalikan', REVIEW: 'Perlu ditinjau' },
  },
  payouts: {
    title: 'Pencairan',
    labels: { REQUESTED: 'Menunggu peninjauan', PAID: 'Transfer tercatat', REJECTED: 'Ditolak' },
  },
} as const

const ledgerLabels = {
  grossIdr: 'Penjualan bruto',
  commissionIdr: 'Komisi platform',
  netIdr: 'Pendapatan bersih fotografer',
} as const

type Operations = Record<keyof typeof groups, Record<string, number>> & {
  ledger: Record<keyof typeof ledgerLabels, number>
}

const api = useRideApi()
const report = shallowRef<Operations>()
const busy = ref(true)
const error = ref('')
const counts = new Intl.NumberFormat('id-ID')

async function load() {
  busy.value = true
  error.value = ''
  try {
    report.value = await api<Operations>('/v1/admin/operations')
  } catch (failure) {
    report.value = undefined
    error.value = apiMessage(failure)
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="dashboard-card" aria-labelledby="operations-title" :aria-busy="busy">
    <h2 id="operations-title">Ringkasan operasional</h2>
    <div class="batch-detail-header">
      <h3>Ringkasan buku besar</h3>
      <button type="button" class="button button-outline" :disabled="busy" @click="load()">
        {{ busy ? 'Memuat…' : 'Perbarui ringkasan' }}
      </button>
    </div>
    <p v-if="error" class="message message-error" role="alert">{{ error }}</p>
    <p v-else-if="busy && !report" class="empty-state" role="status">Memuat ringkasan operasional…</p>
    <template v-else-if="report">
      <dl class="ledger-totals">
        <div v-for="(label, key) in ledgerLabels" :key="key">
          <dt>{{ label }}</dt>
          <dd>{{ formatPrice(report.ledger[key]) }}</dd>
        </div>
      </dl>
      <div class="operations-groups">
        <section v-for="(group, key) in groups" :key="key" class="admin-row" :aria-labelledby="`operations-${key}`">
          <h3 :id="`operations-${key}`">{{ group.title }}</h3>
          <dl class="operations-counts">
            <div v-for="(label, status) in group.labels" :key="status">
              <dt>{{ label }}</dt>
              <dd>{{ counts.format(report[key][status] ?? 0) }}</dd>
            </div>
          </dl>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.ledger-totals, .operations-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: .65rem;
}
.ledger-totals > div {
  min-width: 0;
  padding: .8rem;
  border: 1px solid var(--line);
  border-radius: .5rem;
  background: var(--soft);
}
.ledger-totals dt, .operations-counts dt { color: var(--color-muted); font-size: .88rem; }
.ledger-totals dd { margin-top: .2rem; font-weight: 760; font-size: 1.15rem; overflow-wrap: anywhere; }
.operations-counts { margin-top: .55rem; }
.operations-counts > div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: .35rem .65rem;
  padding-block: .25rem;
}
.operations-counts dd { font-weight: 710; font-variant-numeric: tabular-nums; }
</style>
