import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../auth/access';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { LocationKind, SessionCategory, SessionSlot } from '../generated/prisma/enums';
import { verifiedLocation, verifiedZone } from './location-hierarchy';
import { requireVerifiedPhotographer } from './photographer-access';
import { bodyFields, catalogDate, dateKey, enumField, localDateKey, optionalText, pagination, textField, type Fields } from './validation';

const sessionFields = {
  id: true, zoneId: true, date: true, slot: true, category: true, eventId: true, zone: { select: { name: true } },
} satisfies Prisma.PhotoSessionSelect;

const eventFields = { id: true, zoneId: true, date: true, name: true, zone: { select: { name: true } } };

function datedResponse<T extends { date: Date }>(record: T) {
  return { ...record, date: dateKey(record.date) };
}

function requireScheduleDate(date: Date, zone: { timeZone: string }) {
  if (dateKey(date) < localDateKey(new Date(), zone.timeZone)) {
    throw new BadRequestException('The date cannot be in the past in the zone');
  }
}

function zoneDateFilter(query: Fields) {
  return {
    zoneId: optionalText(query.zoneId, 'zoneId'),
    date: query.date === undefined ? undefined : catalogDate(query.date),
  };
}

@Injectable()
export class ScheduleService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async sessions(query: Fields, scope: 'public' | 'admin' | { photographerId: string }) {
    const { page, limit, skip, take } = pagination(query);
    const photographerId = typeof scope === 'object' ? scope.photographerId : undefined;
    const where: Prisma.PhotoSessionWhereInput = {
      ...zoneDateFilter(query),
      ...(scope === 'public' ? {
        zone: { is: verifiedLocation(LocationKind.ZONE) },
        participations: { some: { photographer: { is: { status: 'VERIFIED' } } } },
      } : photographerId ? { participations: { some: { photographerId } } } : {}),
    };
    const [sessions, total] = await this.db.$transaction([
      this.db.photoSession.findMany({
        where, skip, take, orderBy: [{ date: 'desc' }, { id: 'asc' }],
        select: {
          ...sessionFields,
          participations: photographerId ? { where: { photographerId }, select: { spotId: true } } : false,
        },
      }),
      this.db.photoSession.count({ where }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const items = sessions.map(({ participations, ...session }) => ({
      ...datedResponse(session), ...(photographerId ? { spotId: participations[0]?.spotId ?? null } : {}),
    }));
    return { items, total, page, limit };
  }

  createSession(photographer: AuthUser, input: unknown) {
    const fields = bodyFields(input);
    const date = catalogDate(fields.date);
    const zoneId = textField(fields.zoneId, 'zoneId');
    const spotId = optionalText(fields.spotId, 'spotId');
    const eventId = optionalText(fields.eventId, 'eventId') ?? null;
    const slot = enumField(fields.slot, 'slot', Object.values(SessionSlot));
    const category = enumField(fields.category, 'category', Object.values(SessionCategory));
    return this.db.$transaction(async tx => {
      await requireVerifiedPhotographer(tx, photographer.id);
      const zone = await verifiedZone(tx, zoneId);
      requireScheduleDate(date, zone);
      if (spotId) {
        const spot = await tx.location.findFirst({
          where: { id: spotId, parentId: zoneId, kind: 'SPOT', status: 'VERIFIED' }, select: { id: true },
        });
        if (!spot) throw new BadRequestException('Choose a verified spot in the selected zone');
      }
      if (eventId) {
        const event = await tx.officialEvent.findFirst({ where: { id: eventId, zoneId, date }, select: { id: true } });
        if (!event) throw new BadRequestException('Choose an event for the selected zone and date');
      }

      // The partial unique indexes arbitrate concurrent creation; the next statement sees the winner.
      await tx.$executeRaw`
        INSERT INTO "PhotoSession" ("id", "zoneId", "date", "slot", "category", "eventId")
        VALUES (${randomUUID()}, ${zoneId}, CAST(${dateKey(date)} AS date),
          CAST(${slot} AS "SessionSlot"), CAST(${category} AS "SessionCategory"), ${eventId})
        ON CONFLICT DO NOTHING
      `;
      const session = await tx.photoSession.findFirstOrThrow({
        where: { zoneId, date, slot, category, eventId }, select: sessionFields,
      });
      const ownership = { sessionId: session.id, photographerId: photographer.id };
      await tx.sessionParticipation.createMany({ data: { ...ownership, spotId }, skipDuplicates: true });
      const participation = await tx.sessionParticipation.findUniqueOrThrow({
        where: { sessionId_photographerId: ownership }, select: { spotId: true },
      });
      return { ...datedResponse(session), spotId: participation.spotId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async events(query: Fields, photographerId?: string) {
    const { page, limit, skip, take } = pagination(query);
    const where: Prisma.OfficialEventWhereInput = {
      ...zoneDateFilter(query),
      zone: photographerId ? { is: verifiedLocation(LocationKind.ZONE) } : undefined,
    };
    return this.db.$transaction(async tx => {
      if (photographerId) await requireVerifiedPhotographer(tx, photographerId);
      const items = await tx.officialEvent.findMany({
        where, skip, take, orderBy: [{ date: 'asc' }, { name: 'asc' }, { id: 'asc' }], select: eventFields,
      });
      const total = await tx.officialEvent.count({ where });
      return { items: items.map(datedResponse), total, page, limit };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async createEvent(actorId: string, input: unknown) {
    const fields = bodyFields(input);
    const name = textField(fields.name, 'name');
    const zoneId = textField(fields.zoneId, 'zoneId');
    const date = catalogDate(fields.date);
    try {
      return await this.db.$transaction(async tx => {
        const zone = await verifiedZone(tx, zoneId);
        requireScheduleDate(date, zone);
        const event = await tx.officialEvent.create({ data: { name, date, zoneId }, select: eventFields });
        await tx.auditLog.create({ data: { actorId, targetId: event.id, action: 'OFFICIAL_EVENT_CREATED' } });
        return datedResponse(event);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An event with that name already exists for the zone and date');
      }
      throw error;
    }
  }
}
