export interface OrderItem {
  id: string
  photoId: string
  priceIdr: number
  license: string
  photographerName: string
}

export interface RiderOrder {
  id: string
  totalIdr: number
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'REFUNDED' | 'REVIEW'
  qrUrl: string | null
  createdAt: string
  items: OrderItem[]
}

export const maxOrderIdr = 2_147_483_647

export const orderStatusLabels: Record<RiderOrder['status'], string> = {
  PENDING: 'Menunggu pembayaran',
  PAID: 'Pembayaran diterima',
  EXPIRED: 'Pesanan kedaluwarsa',
  REFUNDED: 'Dana dikembalikan',
  REVIEW: 'Pembayaran ditinjau',
}

const orderDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })

export function prettyOrderDate(value: string) {
  return orderDate.format(new Date(value))
}

export function allowedQrisUrl(value: string | null): string | undefined {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !['api.sandbox.midtrans.com', 'api.midtrans.com'].includes(url.host)) return
    const pathOnly = url.origin + url.pathname
    if (url.href !== pathOnly || !/^\/v[24]\/qris\/[A-Za-z0-9_-]{1,128}\/qr-code$/.test(url.pathname)) return
    return pathOnly
  } catch {
    return undefined
  }
}

export function orderErrorData(error: unknown) {
  if (typeof error !== 'object' || error === null || !('data' in error)) return
  const { data } = error
  if (typeof data === 'object' && data !== null) return data as Record<string, unknown>
}
