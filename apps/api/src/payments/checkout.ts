import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { bodyFields } from '../catalog/validation';
import type { PurchaseStatus } from '../generated/prisma/enums';

export const maxOrderIdr = 2_147_483_647;
export const maxOrderPhotos = 20;
export const orderIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function commissionBps(value = process.env.RIDEPHOTO_COMMISSION_BPS): number | undefined {
  if (!value || !/^\d{1,5}$/.test(value) || Number(value) > 10000) return undefined;
  return Number(value);
}

export function checkoutInput(input: unknown) {
  const { photoIds, idempotencyKey, expectedTotalIdr } = bodyFields(input);
  if (typeof idempotencyKey !== 'string' || !orderIdPattern.test(idempotencyKey)) {
    throw new BadRequestException('A valid checkout idempotency key is required');
  }
  if (!Array.isArray(photoIds) || photoIds.length < 1 || photoIds.length > maxOrderPhotos ||
      photoIds.some(id => typeof id !== 'string' || !orderIdPattern.test(id))) {
    throw new BadRequestException('Invalid photo selection');
  }
  const photos = (photoIds as string[]).map(id => id.toLowerCase()).sort();
  if (new Set(photos).size !== photos.length || typeof expectedTotalIdr !== 'number' ||
      !Number.isInteger(expectedTotalIdr) || expectedTotalIdr < 1 || expectedTotalIdr > maxOrderIdr) {
    throw new BadRequestException('Invalid photo selection or amount');
  }
  const requestHash = createHash('sha256').update(JSON.stringify([photos, expectedTotalIdr])).digest('hex');
  return { photoIds: photos, idempotencyKey: idempotencyKey.toLowerCase(), expectedTotalIdr, requestHash };
}

export function permitsStatus(current: PurchaseStatus, next: PurchaseStatus) {
  if (current === next || current === 'PENDING') return true;
  if (current === 'PAID') return next === 'REFUNDED' || next === 'REVIEW';
  if (current === 'EXPIRED') return next === 'PAID' || next === 'REVIEW' || next === 'REFUNDED';
  return current === 'REVIEW' && (next === 'REFUNDED' || next === 'PAID');
}
