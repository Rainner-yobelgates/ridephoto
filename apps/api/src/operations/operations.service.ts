import {
  BadRequestException, ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { requireVerifiedPhotographer } from '../catalog/photographer-access';
import { bodyFields, enumField, pagination, textField, type Fields } from '../catalog/validation';
import { Prisma, type PayoutRequest } from '../generated/prisma/client';
import { BatchIndexStatus, EmbeddingStatus, PayoutStatus, PurchaseStatus } from '../generated/prisma/enums';
import { PrismaService } from '../database/prisma.service';

export const maxPayoutIdr = 2_147_483_647;
export const maxReferenceLength = 128;
export const referencePattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const payoutIdPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const photographerName = { photographer: { select: { user: { select: { displayName: true } } } } } as const;
const repeatableRead = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };

export async function lockPayoutBalance(tx: Prisma.TransactionClient, photographerId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${photographerId}::text, 90436))`;
}

function payoutMinimum() {
  const input = process.env.RIDEPHOTO_PAYOUT_MIN_IDR;
  if (!input || !/^[1-9]\d*$/.test(input)) return null;
  const amount = Number(input);
  return amount <= maxPayoutIdr ? amount : null;
}

function safeMoney(value: number) {
  if (!Number.isSafeInteger(value)) throw new ServiceUnavailableException('Financial totals are temporarily unavailable');
  return value;
}

async function availableBalance(tx: Prisma.TransactionClient, photographerId: string) {
  const earnings = await tx.ledgerEntry.aggregate({
    where: { item: { photographerId, order: { status: { in: ['PAID', 'REFUNDED'] } } } },
    _sum: { netIdr: true },
  });
  const payouts = await tx.payoutRequest.aggregate({
    where: { photographerId, status: { in: ['REQUESTED', 'PAID'] } }, _sum: { amountIdr: true },
  });
  return safeMoney(safeMoney(earnings._sum.netIdr ?? 0) - safeMoney(payouts._sum.amountIdr ?? 0));
}

function photographerView({ id, amountIdr, status, externalReference, reviewedAt, createdAt, updatedAt }: PayoutRequest) {
  return { id, amountIdr, status, externalReference, reviewedAt, createdAt, updatedAt };
}

function adminView(payout: PayoutRequest & { photographer: { user: { displayName: string } } }) {
  return {
    ...photographerView(payout), photographerId: payout.photographerId,
    photographerName: payout.photographer.user.displayName, reviewerId: payout.reviewerId,
  };
}

function statusCounts<T extends string>(statuses: T[], groups: { status: T; _count: { _all: number } }[]) {
  const counts = Object.fromEntries(statuses.map(status => [status, 0])) as Record<T, number>;
  for (const { status, _count } of groups) counts[status] = _count._all;
  return counts;
}

@Injectable()
export class OperationsService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async photographerPayouts(photographerId: string, query: Fields) {
    const { page, limit, skip, take } = pagination(query);
    const where = { photographerId };
    return this.db.$transaction(async tx => {
      const items = await tx.payoutRequest.findMany({ where, skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      const total = await tx.payoutRequest.count({ where });
      const availableIdr = await availableBalance(tx, photographerId);
      return { availableIdr, minimumIdr: payoutMinimum(), items: items.map(photographerView), page, limit, total };
    }, repeatableRead);
  }

  async requestPayout(photographerId: string, input: unknown) {
    const { amountIdr } = bodyFields(input);
    if (typeof amountIdr !== 'number' || !Number.isInteger(amountIdr) || amountIdr < 1 || amountIdr > maxPayoutIdr) {
      throw new BadRequestException('Invalid amountIdr');
    }
    const minimumIdr = payoutMinimum();

    return this.db.$transaction(async tx => {
      await lockPayoutBalance(tx, photographerId);
      await requireVerifiedPhotographer(tx, photographerId);
      if (minimumIdr === null) throw new ServiceUnavailableException({ code: 'PAYOUTS_DISABLED', message: 'Payout requests are disabled' });

      const pending = await tx.payoutRequest.findFirst({ where: { photographerId, status: 'REQUESTED' } });
      if (pending) {
        if (pending.amountIdr === amountIdr) return photographerView(pending);
        throw new ConflictException({ code: 'PAYOUT_REQUEST_PENDING', message: 'A payout request is already pending' });
      }
      if (amountIdr < minimumIdr) {
        throw new BadRequestException({ code: 'PAYOUT_BELOW_MINIMUM', message: 'Payout amount is below the minimum', minimumIdr });
      }
      if (amountIdr > await availableBalance(tx, photographerId)) {
        throw new ConflictException({ code: 'INSUFFICIENT_PAYOUT_BALANCE', message: 'The payout exceeds the available balance' });
      }

      const payout = await tx.payoutRequest.create({ data: { photographerId, amountIdr } });
      await tx.auditLog.create({ data: { actorId: photographerId, targetId: payout.id, action: 'PAYOUT_REQUESTED', metadata: { amountIdr } } });
      return photographerView(payout);
    });
  }

  async adminPayouts(query: Fields) {
    const { page, limit, skip, take } = pagination(query);
    const [items, total] = await this.db.$transaction([
      this.db.payoutRequest.findMany({ skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: photographerName }),
      this.db.payoutRequest.count(),
    ], repeatableRead);
    return { items: items.map(adminView), page, limit, total };
  }

  async reviewPayout(reviewerId: string, id: string, input: unknown) {
    if (!payoutIdPattern.test(id)) throw new NotFoundException('Payout request not found');
    const body = bodyFields(input);
    const status = enumField(body.status, 'status', ['PAID', 'REJECTED'] as const);
    let externalReference: string | null = null;
    if (status === 'PAID') {
      externalReference = textField(body.externalReference, 'externalReference', maxReferenceLength);
      if (!referencePattern.test(externalReference)) throw new BadRequestException('Invalid externalReference');
    } else if (body.externalReference !== undefined) {
      throw new BadRequestException('A rejected payout has no transfer reference');
    }

    try {
      return await this.db.$transaction(async tx => {
        const request = await tx.payoutRequest.findUnique({ where: { id }, select: { photographerId: true, amountIdr: true } });
        if (!request) throw new NotFoundException('Payout request not found');
        await lockPayoutBalance(tx, request.photographerId);
        const updated = await tx.payoutRequest.updateMany({
          where: { id, status: 'REQUESTED' }, data: { status, externalReference, reviewerId, reviewedAt: new Date() },
        });
        if (!updated.count) throw new ConflictException({ code: 'PAYOUT_ALREADY_REVIEWED', message: 'This payout was already reviewed' });
        // availableBalance already deducts this request's reservation.
        if (status === 'PAID' && await availableBalance(tx, request.photographerId) < 0) {
          throw new ConflictException({ code: 'INSUFFICIENT_PAYOUT_BALANCE', message: 'The payout is no longer fully funded' });
        }
        await tx.auditLog.create({ data: {
          actorId: reviewerId, targetId: id, action: status === 'PAID' ? 'PAYOUT_PAID' : 'PAYOUT_REJECTED',
          metadata: { ...request, externalReference },
        } });
        return adminView(await tx.payoutRequest.findUniqueOrThrow({ where: { id }, include: photographerName }));
      });
    } catch (error) {
      if (externalReference && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: 'PAYOUT_REFERENCE_IN_USE', message: 'This transfer reference has already been recorded' });
      }
      throw error;
    }
  }

  private overviewCache?: { expires: number; result: ReturnType<OperationsService['loadOverview']> };

  overview() {
    if (this.overviewCache && this.overviewCache.expires > Date.now()) return this.overviewCache.result;
    const result = this.loadOverview();
    this.overviewCache = { expires: Infinity, result };
    result.then(() => { this.overviewCache = { expires: Date.now() + 15_000, result }; },
      () => { this.overviewCache = undefined; });
    return result;
  }

  private async loadOverview() {
    return this.db.$transaction(async tx => {
      const batches = await tx.batch.groupBy({ by: ['indexStatus'], _count: { _all: true } });
      const embeddings = await tx.photoEmbedding.groupBy({ by: ['status'], _count: { _all: true } });
      const orders = await tx.purchaseOrder.groupBy({ by: ['status'], _count: { _all: true } });
      const payouts = await tx.payoutRequest.groupBy({ by: ['status'], _count: { _all: true } });
      const ledger = await tx.ledgerEntry.aggregate({ _sum: { grossIdr: true, commissionIdr: true, netIdr: true } });
      return {
        batches: statusCounts(Object.values(BatchIndexStatus), batches.map(({ indexStatus, _count }) => ({ status: indexStatus, _count }))),
        embeddings: statusCounts(Object.values(EmbeddingStatus), embeddings),
        orders: statusCounts(Object.values(PurchaseStatus), orders),
        payouts: statusCounts(Object.values(PayoutStatus), payouts),
        ledger: {
          grossIdr: safeMoney(ledger._sum.grossIdr ?? 0), commissionIdr: safeMoney(ledger._sum.commissionIdr ?? 0),
          netIdr: safeMoney(ledger._sum.netIdr ?? 0),
        },
      };
    }, repeatableRead);
  }
}
