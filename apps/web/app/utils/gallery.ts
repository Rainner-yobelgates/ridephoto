import type { Page } from './ridephoto'

export interface GalleryScope {
  zoneId: string
  date: string
  sessionId?: string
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

export interface GalleryPage extends Page<GalleryPhoto> {
  zone: { id: string; name: string } | null
  visualSearchEnabled: boolean
}

export interface GallerySearchResult {
  items: Array<GalleryPhoto & { score: number }>
  total: number
}

export function galleryLocation(scope: GalleryScope, page = 1) {
  return { path: '/galeri', query: { ...scope, page: page > 1 ? String(page) : undefined } }
}

export function calendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
