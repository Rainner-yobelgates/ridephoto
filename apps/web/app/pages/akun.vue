<script setup lang="ts">
import { navigateTo, useRoute, useSeoMeta } from '#app'
import { computed, ref, watch } from 'vue'
import { useRideAccount } from '~/composables/useRideAccount'
import { useRideApi } from '~/composables/useRideApi'
import { apiMessage, apiStatus, type AuthUser } from '~/utils/ridephoto'

const route = useRoute()
const register = computed(() => route.query.daftar === '1')
const returnPage = computed(() =>
  route.query.lanjut === 'keranjang' ? '/keranjang' : route.query.lanjut === 'pesanan' ? '/pesanan' : undefined,
)
const returnQuery = computed(() => returnPage.value?.slice(1))
const { data: account } = useRideAccount()
const api = useRideApi()
const displayName = ref('')
const email = ref('')
const password = ref('')
const preferredRole = computed(() => route.query.peran === 'fotografer' ? 'PHOTOGRAPHER' : 'RIDER')
const role = ref<'RIDER' | 'PHOTOGRAPHER'>(preferredRole.value)
const busy = ref(false)
const error = ref('')

useSeoMeta({ title: () => `${register.value ? 'Daftar' : 'Masuk'} · RidePhoto` })

watch([register, preferredRole], () => {
  error.value = ''
  password.value = ''
  role.value = preferredRole.value
})

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const creating = register.value

  try {
    const credentials = { email: email.value.trim(), password: password.value }
    account.value = await api<AuthUser>(creating ? '/v1/auth/register' : '/v1/auth/login', {
      method: 'POST',
      body: creating ? { ...credentials, displayName: displayName.value.trim(), role: role.value } : credentials,
    })
    password.value = ''
    await navigateTo(returnPage.value ?? '/dashboard')
  } catch (failure) {
    const status = apiStatus(failure)
    if (!creating && status === 401) error.value = 'Email atau kata sandi salah.'
    else if (creating && status === 409) error.value = 'Email sudah terdaftar. Coba masuk dengan email ini.'
    else error.value = apiMessage(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="site-wrap account-layout">
    <aside class="account-aside">
      <img src="/ride-corner.jpg" alt="" width="1536" height="1024">
      <div class="account-aside-copy">
        <p class="eyebrow">RidePhoto</p>
        <h2>Ruang buat<br>rider dan fotografer.</h2>
      </div>
    </aside>

    <section class="account-panel" aria-labelledby="account-title">
      <nav class="account-nav" aria-label="Akun">
        <NuxtLink :to="{ path: '/akun', query: { lanjut: returnQuery } }" :aria-current="!register ? 'page' : undefined">Masuk</NuxtLink>
        <NuxtLink :to="{ path: '/akun', query: { daftar: '1', lanjut: returnQuery } }" :aria-current="register ? 'page' : undefined">Daftar</NuxtLink>
      </nav>
      <h1 id="account-title">{{ register ? 'Buat akun' : 'Masuk ke RidePhoto' }}</h1>
      <p v-if="account" class="message">Kamu sudah masuk sebagai {{ account.displayName }}.</p>
      <NuxtLink v-if="account" class="button button-solid" :to="returnPage ?? '/dashboard'">
        {{ returnPage === '/keranjang' ? 'Buka keranjang' : returnPage === '/pesanan' ? 'Buka riwayat pesanan' : 'Buka dasbor' }}
      </NuxtLink>
      <form v-else class="form-stack" :aria-busy="busy" @submit.prevent="submit">
        <div v-if="register" class="field">
          <label for="display-name">Nama</label>
          <input id="display-name" v-model="displayName" autocomplete="name" maxlength="100" required>
        </div>
        <div class="field">
          <label for="email">Email</label>
          <input id="email" v-model="email" type="email" autocomplete="email" maxlength="254" required>
        </div>
        <div class="field">
          <label for="password">Kata sandi</label>
          <input
            id="password" v-model="password" type="password" required maxlength="128"
            :minlength="register ? 12 : undefined" :autocomplete="register ? 'new-password' : 'current-password'"
            :aria-describedby="register ? 'password-hint' : undefined"
          >
          <small v-if="register" id="password-hint">Minimal 12 karakter.</small>
        </div>
        <fieldset v-if="register" class="role-options">
          <legend>Saya mendaftar sebagai</legend>
          <label><input v-model="role" type="radio" value="RIDER"> Rider</label>
          <label><input v-model="role" type="radio" value="PHOTOGRAPHER"> Fotografer</label>
        </fieldset>
        <p v-if="error" class="message message-error" role="alert">{{ error }}</p>
        <button class="button button-solid" type="submit" :disabled="busy">
          {{ busy ? 'Memproses…' : register ? 'Buat akun' : 'Masuk' }}
        </button>
      </form>
    </section>
  </div>
</template>
