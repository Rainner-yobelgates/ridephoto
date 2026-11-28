export type DriveCallback = 'connected' | 'denied' | 'error'

export interface DriveConnection {
  configured: boolean
  status: 'CONNECTED' | 'DISCONNECTED' | 'RECONNECT_REQUIRED'
}

export interface DriveFolder {
  id: string
  name: string
}

export interface DriveFolderPage {
  items: DriveFolder[]
  nextPageToken?: string
}

export interface PhotographerBatch {
  id: string
  sessionId: string
  folderName: string
  priceIdr: number
  license: string
  indexStatus: 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED'
  published: boolean
  indexedCount: number
  skippedCount: number
  errorCode: string | null
}

export interface BatchPhoto {
  id: string
  name: string
  width: number
  height: number
}

export const driveStatusLabels: Record<DriveConnection['status'], string> = {
  CONNECTED: 'Terhubung',
  DISCONNECTED: 'Belum terhubung',
  RECONNECT_REQUIRED: 'Perlu dihubungkan ulang',
}

export const indexStatusLabels: Record<PhotographerBatch['indexStatus'], string> = {
  QUEUED: 'Dalam antrean',
  PROCESSING: 'Sedang diindeks',
  READY: 'Siap ditinjau',
  FAILED: 'Pengindeksan gagal',
}

const errorLabels = new Map([
  ['NO_VALID_IMAGES', 'Tidak ada gambar yang dapat diproses di folder ini.'],
  ['DRIVE_RECONNECT_REQUIRED', 'Akses Google Drive perlu diperbarui. Hubungkan ulang Drive, lalu ulangi pengindeksan.'],
  ['DRIVE_NOT_FOUND', 'Folder tidak tersedia. Periksa akses folder di Google Drive, lalu ulangi pengindeksan.'],
  ['DRIVE_TEMPORARY', 'Google Drive sedang sulit diakses. Ulangi pengindeksan beberapa saat lagi.'],
  ['DRIVE_INVALID', 'Folder tidak dapat dibaca. Periksa akses folder di Google Drive, lalu ulangi pengindeksan.'],
])

export function indexErrorLabel(code: string | null) {
  return errorLabels.get(code ?? '') ?? 'Foto gagal diproses. Ulangi pengindeksan.'
}
