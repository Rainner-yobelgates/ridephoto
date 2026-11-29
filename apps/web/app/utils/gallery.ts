export interface GalleryScope {
  zoneId: string
  date: string
  sessionId?: string
  albumId?: string
  passageTime?: string
  photographerId?: string
  spotId?: string
}

export interface GalleryPhoto {
  id: string
  width: number
  height: number
  priceIdr: number
  license: string
  photographerName: string
  previewUrl: string
  sessionId: string
}

export interface GalleryPage {
  items: GalleryPhoto[]
  limit: number
  hasNext: boolean
  nextCursor: string | null
  zone: { id: string; name: string } | null
  visualSearchEnabled: boolean
}

export interface GallerySearchResult {
  items: Array<GalleryPhoto & { score: number }>
  total: number
}

export function galleryLocation(scope: GalleryScope, cursor?: string) {
  return { path: '/galeri', query: { ...scope, cursor } }
}

export function calendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
