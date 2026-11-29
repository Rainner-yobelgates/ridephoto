<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useDashboardAction, useDashboardList } from '~/composables/useDashboardList'
import { useRideApi } from '~/composables/useRideApi'
import { statusLabels, type Photographer, type Proposal } from '~/utils/ridephoto'

const api = useRideApi()
const tabs = {
  photographers: 'Fotografer', proposals: 'Usulan lokasi', locations: 'Katalog lokasi',
  sessions: 'Sesi foto', events: 'Acara resmi', operations: 'Operasional', payouts: 'Pencairan',
} as const
const tab = ref<keyof typeof tabs>('photographers')
const photographers = useDashboardList<Photographer>('/v1/admin/photographers')
const proposals = useDashboardList<Proposal>('/v1/admin/location-proposals')
const photographerReview = useDashboardAction()
const proposalReview = useDashboardAction()
const reviewId = ref('')

function loadTab() {
  if (tab.value === 'photographers') void photographers.load()
  if (tab.value === 'proposals') void proposals.load()
}

onMounted(loadTab)
watch(tab, loadTab)

async function reviewPhotographer(item: Photographer, status: 'VERIFIED' | 'REJECTED') {
  reviewId.value = item.id
  if (await photographerReview.run(
    () => api(`/v1/admin/photographers/${item.id}`, { method: 'PATCH', body: { status } }),
    `Status ${item.user.displayName} diperbarui.`,
  )) await photographers.load()
}

async function reviewProposal(item: Proposal, status: 'APPROVED' | 'REJECTED') {
  reviewId.value = item.id
  if (await proposalReview.run(
    () => api(`/v1/admin/location-proposals/${item.id}`, { method: 'PATCH', body: { status } }),
    status === 'APPROVED' ? 'Usulan disetujui.' : 'Usulan ditolak.',
  )) await proposals.load()
}
</script>

<template>
  <div>
    <nav class="dashboard-nav" aria-label="Dasbor admin">
      <button
        v-for="(label, key) in tabs" :key="key" type="button"
        :aria-current="tab === key ? 'page' : undefined" @click="tab = key"
      >{{ label }}</button>
    </nav>

    <section v-if="tab === 'photographers'" class="dashboard-card" aria-labelledby="admin-photographers">
      <h2 id="admin-photographers">Verifikasi fotografer</h2>
      <p v-if="photographerReview.success.value" class="message message-success" role="status">{{ photographerReview.success.value }}</p>
      <DashboardList
        :result="photographers.result.value" :busy="photographers.busy.value" :error="photographers.error.value"
        empty="Belum ada fotografer terdaftar."
        @change="photographers.load($event)" @retry="photographers.load()"
      >
        <template #default="{ items }">
          <ul class="admin-list">
            <li v-for="item in items" :key="item.id" class="admin-row">
              <div class="admin-row-heading">
                <div>
                  <h3>{{ item.user.displayName }}</h3>
                  <p>{{ item.user.email }}</p>
                </div>
                <span class="status-tag" :data-status="item.status">{{ statusLabels[item.status] }}</span>
              </div>
              <div class="row-buttons">
                <button
                  v-if="item.status !== 'VERIFIED'" class="button button-solid" type="button"
                  :aria-label="`Verifikasi ${item.user.displayName}`" :disabled="photographerReview.busy.value"
                  @click="reviewPhotographer(item, 'VERIFIED')"
                >Verifikasi</button>
                <button
                  v-if="item.status !== 'REJECTED'" class="button button-outline" type="button"
                  :aria-label="`Tolak verifikasi ${item.user.displayName}`" :disabled="photographerReview.busy.value"
                  @click="reviewPhotographer(item, 'REJECTED')"
                >Tolak</button>
              </div>
              <p v-if="reviewId === item.id && photographerReview.error.value" class="message message-error" role="alert">
                {{ photographerReview.error.value }}
              </p>
            </li>
          </ul>
        </template>
      </DashboardList>
    </section>

    <section v-else-if="tab === 'proposals'" class="dashboard-card" aria-labelledby="admin-proposals">
      <h2 id="admin-proposals">Usulan titik foto</h2>
      <p v-if="proposalReview.success.value" class="message message-success" role="status">{{ proposalReview.success.value }}</p>
      <DashboardList
        :result="proposals.result.value" :busy="proposals.busy.value" :error="proposals.error.value"
        empty="Belum ada usulan lokasi."
        @change="proposals.load($event)" @retry="proposals.load()"
      >
        <template #default="{ items }">
          <ul class="admin-list">
            <li v-for="item in items" :key="item.id" class="admin-row">
              <div class="admin-row-heading">
                <div>
                  <h3>{{ item.name }}</h3>
                  <p v-if="item.parent">{{ item.parent.name }}</p>
                </div>
                <span class="status-tag" :data-status="item.status">{{ statusLabels[item.status] }}</span>
              </div>
              <p v-if="item.notes" class="item-detail">{{ item.notes }}</p>
              <div v-if="item.status === 'PENDING'" class="row-buttons">
                <button
                  class="button button-solid" type="button" :disabled="proposalReview.busy.value"
                  :aria-label="`Setujui ${item.name}`" @click="reviewProposal(item, 'APPROVED')"
                >Setujui</button>
                <button
                  class="button button-outline" type="button" :disabled="proposalReview.busy.value"
                  :aria-label="`Tolak ${item.name}`" @click="reviewProposal(item, 'REJECTED')"
                >Tolak</button>
              </div>
              <p v-if="reviewId === item.id && proposalReview.error.value" class="message message-error" role="alert">
                {{ proposalReview.error.value }}
              </p>
            </li>
          </ul>
        </template>
      </DashboardList>
    </section>

    <AdminCatalog v-else-if="tab === 'locations'" />
    <AdminOperations v-else-if="tab === 'operations'" />
    <AdminPayouts v-else-if="tab === 'payouts'" />
    <AdminSchedule v-else :section="tab" />
  </div>
</template>
