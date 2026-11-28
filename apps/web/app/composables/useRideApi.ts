import { useRequestHeaders, useRuntimeConfig } from '#app'

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | undefined>
  body?: Record<string, unknown> | FormData
  signal?: AbortSignal
  timeout?: number
}

export function useRideApi() {
  const baseURL = import.meta.server ? useRuntimeConfig().apiBase : undefined
  const headers = import.meta.server ? useRequestHeaders(['cookie']) : undefined

  return <T>(path: `/v1/${string}`, options: ApiOptions = {}) =>
    $fetch<T>(path, { timeout: 8000, ...options, baseURL, headers, retry: 0 })
}
