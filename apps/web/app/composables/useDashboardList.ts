import { ref, shallowRef } from 'vue'
import { useRideApi } from './useRideApi'
import { apiMessage, type Page } from '~/utils/ridephoto'

export function useDashboardList<T>(path: `/v1/${string}`) {
  const api = useRideApi()
  const result = shallowRef<Page<T>>()
  const busy = ref(false)
  const error = ref('')
  let requestedPage = 1

  async function load(page = requestedPage, query: Record<string, string | undefined> = {}) {
    requestedPage = page
    busy.value = true
    error.value = ''
    try {
      result.value = await api<Page<T>>(path, { query: { ...query, page, limit: 15 } })
    } catch (failure) {
      error.value = apiMessage(failure)
    } finally {
      busy.value = false
    }
  }

  return { result, busy, error, load }
}

export function useDashboardAction() {
  const busy = ref(false)
  const error = ref('')
  const success = ref('')

  async function run(action: () => Promise<unknown>, message: string) {
    if (busy.value) return false
    busy.value = true
    error.value = ''
    success.value = ''
    try {
      await action()
      success.value = message
      return true
    } catch (failure) {
      error.value = apiMessage(failure)
      return false
    } finally {
      busy.value = false
    }
  }

  return { busy, error, success, run }
}
