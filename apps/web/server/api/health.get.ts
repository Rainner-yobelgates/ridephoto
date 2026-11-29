import type { LiveStatus } from '@ridephoto/shared-types'

export default defineEventHandler(async (event): Promise<LiveStatus> => {
  setResponseHeader(event, 'Cache-Control', 'no-store')

  const health = await $fetch<LiveStatus>('/v1/health/live', {
    baseURL: useRuntimeConfig(event).apiBase,
    retry: 0,
    timeout: 3000,
  }).catch(() => null)

  if (health?.status !== 'ok') {
    throw createError({ statusCode: 503, statusMessage: 'API unavailable' })
  }

  return { status: health.status }
})
