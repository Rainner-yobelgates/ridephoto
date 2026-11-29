<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useDashboardAction } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { prettyOrderDate } from '~/utils/orders'
import { apiMessage, formatPrice, type Page } from '~/utils/ridephoto'

type Payout = {
  id: string
  amountIdr: number
  status: 'REQUESTED' | 'PAID' | 'REJECTED'
  createdAt: string
  externalReference?: string | null
}
type Payouts = Page<Payout> & { availableIdr: number; minimumIdr: number | null }

const api = useRideApi()
const result = shallowRef<Payouts>()
const error = ref('')
const busy = ref(true)
const amount = ref<number | ''>('')
const request = useDashboardAction()
const minimum = computed(() => result.value?.minimumIdr ?? null)
const available = computed(() => result.value?.availableIdr ?? 0)
const canRequest = computed(() => minimum.value !== null && available.value >= minimum.value)
const validAmount = computed(() => typeof amount.value === 'number' && Number.isSafeInteger(amount.value) &&
  minimum.value !== null && amount.value >= minimum.value && amount.value <= available.value)
let requestedPage = 1

async function load(page = requestedPage) {
  requestedPage = page
  error.value = ''
  busy.value = true
  try {
    result.value = await api<Payouts>('/v1/photographer/payouts', { query: { page, limit: 15 } })
  } catch (failure) {
    result.value = undefined
    error.value = apiMessage(failure)
  } finally {
    busy.value = false
  }
}

onMounted(() => load())

async function submit() {
  if (busy.value || request.busy.value || !validAmount.value) return
  const amountIdr = amount.value
  const created = await request.run(
    () => api('/v1/photographer/payouts', { method: 'POST', body: { amountIdr } }),
    'Permintaan pencairan dikirim untuk ditinjau.',
  )
  if (created) amount.value = ''
  await load(1)
}
</script>

<template>
  <section class="dashboard-workspace" aria-labelledby="photographer-payouts-title">
    <div class="dashboard-card">
      <h2 id="photographer-payouts-title">Pencairan pendapatan</h2>
      <p v-if="busy && !result" class="empty-state" role="status">Memuat saldo…</p>
      <p v-else-if="error" class="muted">Saldo belum tersedia. Muat ulang melalui riwayat pencairan.</p>
      <template v-else-if="result">
        <dl class="ledger-balance">
          <div>
            <dt>Saldo tersedia</dt>
            <dd>{{ formatPrice(available) }}</dd>
          </div>
          <div v-if="minimum !== null">
            <dt>Minimum pencairan</dt>
            <dd>{{ formatPrice(minimum) }}</dd>
          </div>
        </dl>
        <p v-if="minimum === null" class="message">Pengajuan pencairan belum dibuka.</p>
        <p v-else-if="!canRequest" class="message">Saldo belum mencapai minimum pencairan.</p>
        <form v-else class="form-stack" :aria-busy="request.busy.value" @submit.prevent="submit">
          <div class="field">
            <label for="payout-amount">Jumlah pencairan (Rp)</label>
            <input
              id="payout-amount" v-model.number="amount" type="number" inputmode="numeric" step="1" required
              :min="minimum ?? undefined" :max="available" :disabled="busy || request.busy.value"
            >
          </div>
          <button class="button button-solid" type="submit" :disabled="busy || request.busy.value || !validAmount">
            {{ request.busy.value ? 'Mengirim…' : 'Ajukan pencairan' }}
          </button>
        </form>
      </template>
      <p v-if="request.error.value" class="message message-error" role="alert">{{ request.error.value }}</p>
      <p v-if="request.success.value" class="message message-success" role="status">{{ request.success.value }}</p>
    </div>
    <div class="dashboard-card workspace-list">
      <h2>Riwayat pencairan</h2>
      <DashboardList
        :result="result" :busy="busy" :error="error" empty="Belum ada permintaan pencairan."
        @change="load($event)" @retry="load()"
      >
        <template #default="{ items }">
          <ul class="session-list">
            <li v-for="item in items" :key="item.id" class="session-row">
              <div>
                <h3>{{ formatPrice(item.amountIdr) }}</h3>
                <p><time :datetime="item.createdAt">{{ prettyOrderDate(item.createdAt) }}</time></p>
                <p v-if="item.externalReference">Referensi transfer {{ item.externalReference }}</p>
              </div>
              <PayoutStatus :status="item.status" />
            </li>
          </ul>
        </template>
      </DashboardList>
    </div>
  </section>
</template>

<style scoped>
.ledger-balance {
  display: flex;
  flex-wrap: wrap;
  gap: .65rem 1.35rem;
}
.ledger-balance dt { color: var(--color-muted); font-size: .88rem; }
.ledger-balance dd { margin-top: .2rem; font-size: 1.15rem; font-weight: 760; overflow-wrap: anywhere; }
</style>
