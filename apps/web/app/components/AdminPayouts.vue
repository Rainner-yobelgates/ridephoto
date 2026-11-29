<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { prettyOrderDate } from '~/utils/orders'
import { formatPrice } from '~/utils/ridephoto'

type Payout = {
  id: string
  amountIdr: number
  status: 'REQUESTED' | 'PAID' | 'REJECTED'
  photographerName: string
  createdAt: string
  externalReference?: string | null
}
type Decision = 'PAID' | 'REJECTED'

const api = useRideApi()
const { result, busy, error, load } = useDashboardList<Payout>('/v1/admin/payouts')
const action = useDashboardAction()
const selection = shallowRef<{ item: Payout; decision: Decision }>()
const reference = ref('')
const verified = ref(false)
const formTitle = ref<HTMLElement>()
const feedback = ref<HTMLElement>()
let previousFocus: HTMLElement | null = null
const canRecord = computed(() => verified.value && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(reference.value.trim()))

onMounted(() => load())

async function choose(item: Payout, decision: Decision, event: MouseEvent) {
  selection.value = { item, decision }
  previousFocus = event.currentTarget as HTMLElement | null
  action.error.value = ''
  action.success.value = ''
  reference.value = ''
  verified.value = false
  await nextTick()
  formTitle.value?.focus()
}

async function cancel() {
  selection.value = undefined
  action.error.value = ''
  await nextTick()
  previousFocus?.focus()
  previousFocus = null
}

async function changePage(page?: number) {
  if (action.busy.value) return
  selection.value = undefined
  previousFocus = null
  await load(page)
}

async function save() {
  const review = selection.value
  if (!review || (review.decision === 'PAID' && !canRecord.value)) return
  const paid = review.decision === 'PAID'
  const body = { status: review.decision, ...(paid && { externalReference: reference.value.trim() }) }
  if (await action.run(
    () => api(`/v1/admin/payouts/${encodeURIComponent(review.item.id)}`, { method: 'PATCH', body }),
    paid ? 'Transfer eksternal tercatat.' : 'Permintaan pencairan ditolak.',
  )) {
    selection.value = undefined
    previousFocus = null
    await nextTick()
    feedback.value?.focus()
    await load()
  }
}
</script>

<template>
  <section class="dashboard-card" aria-labelledby="admin-payouts-title">
    <h2 id="admin-payouts-title">Permintaan pencairan</h2>
    <p v-if="action.success.value" ref="feedback" class="message message-success" role="status" tabindex="-1">
      {{ action.success.value }}
    </p>
    <form
      v-if="selection" class="form-stack admin-row" aria-labelledby="payout-review-title"
      :aria-busy="action.busy.value" @submit.prevent="save"
    >
      <h3 id="payout-review-title" ref="formTitle" tabindex="-1">
        {{ selection.decision === 'PAID' ? 'Catat transfer eksternal' : 'Tolak permintaan pencairan' }}
      </h3>
      <p>{{ selection.item.photographerName }} · {{ formatPrice(selection.item.amountIdr) }}</p>
      <template v-if="selection.decision === 'PAID'">
        <p>Selesaikan transfer melalui layanan pembayaran eksternal terlebih dahulu. Formulir ini hanya mencatat transfer yang sudah terjadi.</p>
        <div class="field">
          <label for="payout-external-reference">Nomor referensi transfer</label>
          <input
            id="payout-external-reference" v-model="reference" type="text" maxlength="128" required
            autocomplete="off" aria-describedby="payout-reference-help" :disabled="action.busy.value"
          >
          <small id="payout-reference-help" class="muted">Gunakan huruf atau angka. Tanda titik, garis bawah, garis miring, dan tanda hubung diperbolehkan setelah karakter pertama.</small>
        </div>
        <label class="rights-check">
          <input v-model="verified" type="checkbox" required :disabled="action.busy.value">
          <span>Saya sudah memverifikasi transfer dan nomor referensinya.</span>
        </label>
      </template>
      <p v-else>Konfirmasi penolakan permintaan ini.</p>
      <p v-if="action.error.value" class="message message-error" role="alert">{{ action.error.value }}</p>
      <div class="row-buttons">
        <button type="button" class="button button-outline" :disabled="action.busy.value" @click="cancel()">Batal</button>
        <button
          type="submit" class="button button-solid"
          :disabled="action.busy.value || (selection.decision === 'PAID' && !canRecord)"
        >
          {{ action.busy.value ? 'Menyimpan…' : selection.decision === 'PAID' ? 'Simpan catatan transfer' : 'Konfirmasi penolakan' }}
        </button>
      </div>
    </form>
    <DashboardList
      :result="result" :busy="busy" :error="error" empty="Belum ada permintaan pencairan."
      @change="changePage($event)" @retry="changePage()"
    >
      <template #default="{ items }">
        <ul class="admin-list">
          <li v-for="item in items" :key="item.id" class="admin-row">
            <div class="admin-row-heading">
              <div>
                <h3>{{ item.photographerName }} · {{ formatPrice(item.amountIdr) }}</h3>
                <p><time :datetime="item.createdAt">{{ prettyOrderDate(item.createdAt) }}</time></p>
                <p v-if="item.externalReference">Referensi transfer {{ item.externalReference }}</p>
              </div>
              <PayoutStatus :status="item.status" />
            </div>
            <div v-if="item.status === 'REQUESTED'" class="row-buttons">
              <button
                type="button" class="button button-outline" :disabled="action.busy.value"
                :aria-label="`Catat transfer eksternal untuk ${item.photographerName}, ${formatPrice(item.amountIdr)}`"
                @click="choose(item, 'PAID', $event)"
              >Catat transfer eksternal</button>
              <button
                type="button" class="button button-outline" :disabled="action.busy.value"
                :aria-label="`Tolak pencairan untuk ${item.photographerName}, ${formatPrice(item.amountIdr)}`"
                @click="choose(item, 'REJECTED', $event)"
              >Tolak pencairan</button>
            </div>
          </li>
        </ul>
      </template>
    </DashboardList>
  </section>
</template>
