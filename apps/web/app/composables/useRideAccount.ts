import { useCookie, useState } from '#app'
import { useRideApi } from './useRideApi'
import { apiStatus, type AuthUser } from '~/utils/rideshot'

export function useRideAccount() {
  const api = useRideApi()
  const session = import.meta.server ? useCookie('rideshot_session') : null
  const data = useState<AuthUser | null>('rideshot-account', () => null)
  const status = useState<'pending' | 'success' | 'error'>('rideshot-account-status', () => 'pending')

  async function refresh() {
    if (import.meta.server && !session?.value) {
      status.value = 'success'
      return
    }
    status.value = 'pending'
    try {
      data.value = await api<AuthUser>('/v1/auth/me')
      status.value = 'success'
    } catch (error) {
      if (apiStatus(error) === 401) {
        data.value = null
        status.value = 'success'
      } else {
        status.value = 'error'
      }
    }
  }

  return { data, status, refresh }
}
