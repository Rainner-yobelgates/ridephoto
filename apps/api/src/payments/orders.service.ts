import {
  BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { pagination, type Fields } from '../catalog/validation';
import { PrismaService } from '../database/prisma.service';
import { sellablePhotoJoins, sellablePhotoPredicate } from '../gallery/gallery-inventory';
import { Prisma } from '../generated/prisma/client';
import { checkoutInput, commissionBps, maxOrderIdr, orderIdPattern, permitsStatus } from './checkout';
import { MidtransService, type MidtransPayment } from './midtrans';

const orderView = {
  id: true, totalIdr: true, status: true, qrUrl: true, createdAt: true,
  items: { orderBy: { id: 'asc' }, select: { id: true, photoId: true, priceIdr: true, license: true, photographerName: true } },
} satisfies Prisma.PurchaseOrderSelect;

type Snapshot = {
  photoId: string; photographerId: string; photographerName: string; sourceId: string;
  sourceVersion: string; driveGeneration: string; fileName: string; mimeType: string; priceIdr: number; license: string;
};

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(MidtransService) private readonly gateway: MidtransService,
  ) {}

  enabled() {
    return this.gateway.enabled() && commissionBps() !== undefined;
  }

  async list(buyerId: string, query: Fields) {
    const { page, limit, skip, take } = pagination(query);
    const where = { buyerId };
    const [items, total] = await this.db.$transaction([
      this.db.purchaseOrder.findMany({ where, select: orderView, skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      this.db.purchaseOrder.count({ where }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { items, total, page, limit };
  }

  async get(buyerId: string, id: string) {
    if (!orderIdPattern.test(id)) throw new NotFoundException('Order not found');
    const order = await this.db.purchaseOrder.findFirst({ where: { id, buyerId }, select: orderView });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async create(buyerId: string, input: unknown) {
    const bps = commissionBps();
    if (!this.gateway.enabled() || bps === undefined) {
      throw new ServiceUnavailableException('QRIS payments are not configured');
    }

    const { photoIds, idempotencyKey, expectedTotalIdr, requestHash } = checkoutInput(input);
    const id = await this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${buyerId}::text, 90435))`;
      const existing = await tx.purchaseOrder.findUnique({
        where: { buyerId_idempotencyKey: { buyerId, idempotencyKey } },
        select: { id: true, requestHash: true },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) throw new ConflictException('Checkout key already used for another cart');
        return existing.id;
      }

      const owned = await tx.purchaseItem.findFirst({
        where: { photoId: { in: photoIds }, order: { buyerId, status: { in: ['PENDING', 'PAID', 'REVIEW'] } } },
        select: { id: true },
      });
      if (owned) throw new ConflictException('A selected photo already belongs to an active or paid order');

      const inventory = await tx.$queryRaw<Snapshot[]>`
        SELECT p.id AS "photoId", b."photographerId", u."displayName" AS "photographerName", p."sourceId",
          p.version AS "sourceVersion", b."driveGeneration", p.name AS "fileName", p."mimeType", b."priceIdr", b.license
        ${sellablePhotoJoins}
        WHERE ${sellablePhotoPredicate} AND p.id IN (${Prisma.join(photoIds)})
        ORDER BY p.id FOR SHARE OF pp, dc, b, p
      `;
      if (inventory.length !== photoIds.length) throw new ConflictException('A selected photo is no longer available');
      const totalIdr = inventory.reduce((total, photo) => total + photo.priceIdr, 0);
      if (totalIdr > maxOrderIdr) throw new BadRequestException('Order total is too high');
      if (totalIdr !== expectedTotalIdr) {
        throw new ConflictException({
          code: 'PRICE_CHANGED', message: 'Review the current price before continuing', totalIdr,
          items: inventory.map(({ photoId, priceIdr }) => ({ photoId, priceIdr })),
        });
      }

      const order = await tx.purchaseOrder.create({
        data: { buyerId, requestHash, idempotencyKey, totalIdr, items: { createMany: { data: inventory.map(photo => ({
          ...photo, commissionIdr: Math.floor(photo.priceIdr * bps / 10000),
        })) } } },
        select: { id: true },
      });
      return order.id;
    });
    return this.refresh(buyerId, id, false);
  }

  async refresh(buyerId: string, id: string, checkStatus = true) {
    const order = await this.get(buyerId, id);
    if (!this.gateway.enabled() || (order.status !== 'PENDING' && order.status !== 'REVIEW') ||
        (!checkStatus && (order.qrUrl || order.status === 'REVIEW'))) return order;
    const now = new Date();
    const claim = await this.db.purchaseOrder.updateMany({
      where: { id, buyerId, status: order.status, OR: [
        { lastGatewayCheckAt: null },
        { lastGatewayCheckAt: { lt: new Date(now.getTime() - 8000) } },
      ] },
      data: { lastGatewayCheckAt: now },
    });
    if (!claim.count) return this.get(buyerId, id);
    try {
      const verified = await this.gateway.getStatus(id);
      if (verified?.orderId === id) {
        await this.applyPayment(verified, true);
      } else if (verified) {
        throw new BadRequestException('Payment does not match order');
      } else if (order.status === 'PENDING' && !order.qrUrl) {
        const charged = await this.gateway.charge(id, order.totalIdr);
        if (charged.orderId === id) await this.applyPayment(charged);
      }
    } catch {
      this.logger.warn('Midtrans payment could not be refreshed');
      if (checkStatus) throw new ServiceUnavailableException('Payment status could not be verified');
    }
    return this.get(buyerId, id);
  }

  async notify(input: unknown) {
    const notice = this.gateway.verifyNotification(input);
    const order = await this.db.purchaseOrder.findUnique({ where: { id: notice.orderId }, select: { totalIdr: true } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.totalIdr !== notice.amount) throw new BadRequestException('Payment amount does not match order');
    const payment = await this.gateway.getStatus(notice.orderId);
    if (!payment) throw new ServiceUnavailableException('Payment is temporarily unavailable');
    if (payment.orderId !== notice.orderId) throw new BadRequestException('Payment does not match order');
    await this.applyPayment(payment, true);
  }

  async applyPayment(payment: MidtransPayment, verifiedStatus = false) {
    await this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${payment.orderId} FOR UPDATE`;
      const order = await tx.purchaseOrder.findUnique({ where: { id: payment.orderId }, include: { items: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.totalIdr !== payment.amount || (order.gatewayTransaction && order.gatewayTransaction !== payment.transactionId)) {
        throw new BadRequestException('Payment does not match order');
      }
      if (order.status === 'REVIEW' && payment.status === 'PAID' && !verifiedStatus) return;
      if (!permitsStatus(order.status, payment.status)) return;

      if (order.status !== payment.status &&
          (order.status === 'PAID' || payment.status === 'PAID' || payment.status === 'REFUNDED')) {
        const photographerIds = [...new Set(order.items.map(item => item.photographerId))].sort();
        for (const photographerId of photographerIds) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${photographerId}::text, 90436))`;
        }
      }

      if (payment.status === 'PAID' && order.status !== 'PAID') {
        await tx.ledgerEntry.createMany({
          data: order.items.map(item => ({
            itemId: item.id, kind: 'SALE', grossIdr: item.priceIdr, commissionIdr: item.commissionIdr,
            netIdr: item.priceIdr - item.commissionIdr,
          })),
          skipDuplicates: true,
        });
      }
      if (payment.status === 'REFUNDED' && order.status !== 'REFUNDED') {
        const sales = await tx.ledgerEntry.findMany({ where: { item: { orderId: order.id }, kind: 'SALE' } });
        await tx.ledgerEntry.createMany({
          data: sales.map(sale => ({
            itemId: sale.itemId, kind: 'REVERSAL', grossIdr: -sale.grossIdr,
            commissionIdr: -sale.commissionIdr, netIdr: -sale.netIdr,
          })),
          skipDuplicates: true,
        });
      }
      const qrUrl = payment.status === 'PENDING' ? payment.qrUrl ?? order.qrUrl : null;
      if (order.status === payment.status && order.gatewayTransaction === payment.transactionId && order.qrUrl === qrUrl) return;
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: payment.status, gatewayTransaction: payment.transactionId, qrUrl },
      });
    });
  }
}
