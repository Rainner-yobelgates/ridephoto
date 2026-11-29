export type Role = 'RIDER' | 'PHOTOGRAPHER' | 'ADMIN'
export type Verification = 'PENDING' | 'VERIFIED' | 'REJECTED'
export type LocationKind = 'PROVINCE' | 'REGION' | 'AREA' | 'ZONE' | 'SPOT'
export type LocationStatus = 'CANDIDATE' | 'VERIFIED' | 'DISABLED'
export type ProposalStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
export type Slot = 'MORNING' | 'AFTERNOON' | 'EVENING'
export type Category = 'SUNMORI' | 'SATMORI' | 'OTHER'

export interface AuthUser {
  id: string
  email: string
  displayName: string
  role: Role
  photographer: { status: Verification } | null
}

export interface Page<T> {
  items: T[]
  page: number
  limit: number
  total: number
}

export interface Location {
  id: string
  name: string
  slug: string
  kind: LocationKind
  status: LocationStatus
  parentId: string | null
  parent?: { name: string } | null
  aliases: string[]
}

export interface Proposal {
  id: string
  name: string
  parentId: string
  parent?: { name: string }
  notes: string | null
  status: ProposalStatus
}

export interface Photographer {
  id: string
  status: Verification
  user: Pick<AuthUser, 'id' | 'email' | 'displayName'>
}

export interface RideSession {
  id: string
  zoneId: string
  zone: { name: string }
  date: string
  slot: Slot
  category: Category
  eventId: string | null
  event?: { name: string } | null
  spotId?: string | null
  spot?: { name: string } | null
}

export interface RideEvent {
  id: string
  name: string
  zoneId: string
  zone?: { name: string }
  date: string
}

export const roleLabels: Record<Role, string> = {
  RIDER: 'Rider', PHOTOGRAPHER: 'Fotografer', ADMIN: 'Admin',
}

export const kindLabels: Record<LocationKind, string> = {
  PROVINCE: 'Provinsi', REGION: 'Kota / kabupaten', AREA: 'Area', ZONE: 'Zona foto', SPOT: 'Titik foto',
}

export const parentKinds: Record<LocationKind, LocationKind | null> = {
  PROVINCE: null, REGION: 'PROVINCE', AREA: 'REGION', ZONE: 'AREA', SPOT: 'ZONE',
}

export const statusLabels: Record<Verification | LocationStatus | ProposalStatus, string> = {
  PENDING: 'Menunggu tinjauan', VERIFIED: 'Terverifikasi', REJECTED: 'Ditolak',
  CANDIDATE: 'Kandidat', DISABLED: 'Nonaktif', APPROVED: 'Disetujui',
}

export const slotLabels: Record<Slot, string> = {
  MORNING: 'Pagi', AFTERNOON: 'Siang', EVENING: 'Sore',
}

export const categoryLabels: Record<Category, string> = {
  SUNMORI: 'Sunmori', SATMORI: 'Satmori', OTHER: 'Lainnya',
}

const jakartaCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
})
const dateLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'UTC' })
export const formatPrice = new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
}).format

export function localDate(now = new Date()) {
  const parts = jakartaCalendar.formatToParts(now)
  const part = (type: string) => parts.find(item => item.type === type)?.value
  return [part('year'), part('month'), part('day')].join('-')
}

export function prettyDate(date: string) {
  return dateLabel.format(new Date(`${date.slice(0, 10)}T00:00:00Z`))
}

export function apiStatus(error: unknown) {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) return error.statusCode
}

export function apiMessage(error: unknown) {
  switch (apiStatus(error)) {
    case 400: return 'Periksa kembali isianmu, lalu coba lagi.'
    case 401: return 'Masuk ke akunmu untuk melanjutkan.'
    case 403: return 'Akunmu tidak punya akses untuk tindakan ini.'
    case 404: return 'Data yang kamu pilih sudah tidak tersedia. Muat ulang dan pilih lagi.'
    case 409: return 'Data ini sudah ada atau statusnya sudah berubah. Muat ulang dan periksa kembali.'
    case 429: return 'Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.'
    default: return 'Layanan belum bisa dihubungi. Coba lagi sebentar lagi.'
  }
}
