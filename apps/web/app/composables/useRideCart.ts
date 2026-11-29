import { useState } from '#app'
import { computed } from 'vue'
import type { GalleryPhoto } from '~/utils/gallery'

export const cartLimit = 20
const cartStorage = 'ridephoto-cart-v1'
type CartItem = Pick<GalleryPhoto, 'id' | 'priceIdr' | 'license' | 'photographerName'>
type CartAttempt = { buyerId: string; idempotencyKey: string }
type CartState = { items: CartItem[]; attempt?: CartAttempt }

function readCart(raw: string | null): CartState | undefined {
  if (!raw || raw.length > 24000) return
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data?.items) || data.items.length > cartLimit) return
    const items = data.items.filter((item: CartItem) =>
      item && typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(item.id)
      && Number.isInteger(item.priceIdr) && item.priceIdr > 0 && item.priceIdr <= 2147483647
      && typeof item.license === 'string' && item.license.length <= 300
      && typeof item.photographerName === 'string' && item.photographerName.length <= 128,
    ) as CartItem[]
    const stored = data.attempt
    const attempt = items.length === data.items.length && typeof stored?.buyerId === 'string' && stored.buyerId.length <= 128
      && typeof stored.idempotencyKey === 'string' && /^[0-9a-f-]{36}$/i.test(stored.idempotencyKey)
      ? { buyerId: stored.buyerId, idempotencyKey: stored.idempotencyKey }
      : undefined
    if (new Set(items.map(item => item.id)).size !== items.length) return
    return { items, attempt }
  } catch {
    return undefined
  }
}

export function useRideCart() {
  const state = useState<CartState>('ride-cart', () => ({ items: [] }))
  const ready = useState('ride-cart-ready', () => false)
  const items = computed(() => state.value.items)
  const total = computed(() => items.value.reduce((sum, item) => sum + item.priceIdr, 0))

  function hydrate() {
    try {
      const current = window.localStorage.getItem(cartStorage)
      const previous = current === null ? readCart(window.localStorage.getItem('rideshot-cart-v1')) : undefined
      state.value = readCart(current) ?? previous ?? { items: [] }
      if (previous) {
        window.localStorage.setItem(cartStorage, JSON.stringify(previous))
        window.localStorage.removeItem('rideshot-cart-v1')
      }
    } catch {
      // The cart remains usable in this page when storage is unavailable.
    } finally {
      ready.value = true
    }
  }

  function sync(event: StorageEvent) {
    if (event.key === cartStorage) state.value = readCart(event.newValue) ?? { items: [] }
  }

  function persist(next: CartState) {
    state.value = next
    try {
      window.localStorage.setItem(cartStorage, JSON.stringify(next))
    } catch {
      // The current cart and order key remain in memory.
    }
  }

  function add(photo: GalleryPhoto) {
    if (!ready.value || items.value.length >= cartLimit || items.value.some(item => item.id === photo.id)) return
    const { id, priceIdr, license, photographerName } = photo
    persist({ items: [...items.value, { id, priceIdr, license, photographerName }] })
  }

  function remove(photoIds: string[]) {
    const next = items.value.filter(item => !photoIds.includes(item.id))
    if (next.length !== items.value.length) persist({ items: next })
  }

  function checkoutKey(buyerId: string) {
    const current = state.value.attempt
    if (current?.buyerId === buyerId) return current.idempotencyKey
    const idempotencyKey = window.crypto.randomUUID()
    persist({ items: items.value, attempt: { buyerId, idempotencyKey } })
    return idempotencyKey
  }

  function updatePrices(prices: unknown, expectedTotal: unknown) {
    if (!Array.isArray(prices) || prices.length !== items.value.length) return false
    const byId = new Map<string, number>()
    for (const price of prices) {
      if (typeof price?.photoId !== 'string' || !Number.isInteger(price.priceIdr) ||
        price.priceIdr < 1 || price.priceIdr > 2147483647) return false
      byId.set(price.photoId, price.priceIdr)
    }
    if (!items.value.every(item => byId.has(item.id))) return false
    const next = items.value.map(item => ({ ...item, priceIdr: byId.get(item.id) ?? item.priceIdr }))
    if (next.reduce((sum, item) => sum + item.priceIdr, 0) !== expectedTotal) return false
    persist({ items: next })
    return true
  }

  return { ready, items, total, hydrate, sync, add, remove, checkoutKey, updatePrices }
}
