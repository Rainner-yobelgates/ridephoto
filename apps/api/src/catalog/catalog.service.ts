import {
  BadRequestException, ConflictException, Inject, Injectable, NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { LocationKind, LocationStatus } from '../generated/prisma/enums';
import { parentKind, verifiedLocation, verifiedZone, visibleLocations } from './location-hierarchy';
import { requireVerifiedPhotographer } from './photographer-access';
import { bodyFields, coordinates, enumField, optionalText, pagination, textField, type Fields } from './validation';

const locationFields = {
  id: true, name: true, slug: true, kind: true, status: true, parentId: true, latitude: true, longitude: true,
  parent: { select: { name: true } },
  aliases: { select: { name: true }, orderBy: { name: 'asc' } },
} satisfies Prisma.LocationSelect;

const proposalFields = { id: true, name: true, parentId: true, notes: true, status: true };

function locationResponse({ aliases, ...location }: Prisma.LocationGetPayload<{ select: typeof locationFields }>) {
  return { ...location, aliases: aliases.map(alias => alias.name) };
}

function proposalSlug(name: string) {
  const slug = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 96).replace(/^-|-$/g, '');
  return slug || `spot-${randomUUID()}`;
}

@Injectable()
export class CatalogService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async locations(query: Fields, admin: boolean) {
    const { page, limit, skip, take } = pagination(query);
    const kind = query.kind === undefined ? undefined : enumField(query.kind, 'kind', Object.values(LocationKind));
    const parentId = optionalText(query.parentId, 'parentId');
    const search = typeof query.q === 'string' ? query.q.trim() : query.q;
    const searchText = search === '' ? undefined : optionalText(search, 'q', 120);
    const term = searchText ? { contains: searchText.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : undefined;
    const where: Prisma.LocationWhereInput = {
      kind,
      parentId,
      AND: [
        admin ? {} : kind ? verifiedLocation(kind) : visibleLocations,
        term ? { OR: [{ name: term }, { slug: term }, { aliases: { some: { name: term } } }] } : {},
      ],
    };
    const [items, total] = await this.db.$transaction([
      this.db.location.findMany({ where, select: locationFields, skip, take, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      this.db.location.count({ where }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { items: items.map(locationResponse), total, page, limit };
  }

  async createLocation(actorId: string, input: unknown) {
    const fields = bodyFields(input);
    const name = textField(fields.name, 'name');
    const slug = textField(fields.slug, 'slug', 96);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new BadRequestException('Invalid slug');
    const kind = enumField(fields.kind, 'kind', Object.values(LocationKind));
    const parentId = optionalText(fields.parentId, 'parentId');
    const latitude = coordinates(fields.latitude, 'latitude', 90);
    const longitude = coordinates(fields.longitude, 'longitude', 180);
    const aliases = fields.aliases ?? [];
    if (!Array.isArray(aliases) || aliases.length > 25) throw new BadRequestException('Invalid aliases');
    const aliasNames = aliases.map(alias => textField(alias, 'alias'));

    try {
      return await this.db.$transaction(async tx => {
        const expectedParent = parentKind(kind);
        if (expectedParent && parentId) {
          const parent = await tx.location.findUnique({ where: { id: parentId }, select: { kind: true } });
          if (parent?.kind !== expectedParent) throw new BadRequestException(`Parent must be ${expectedParent}`);
        } else if (expectedParent || parentId) {
          throw new BadRequestException(expectedParent ? `Parent must be ${expectedParent}` : 'Provinces cannot have parents');
        }
        const location = await tx.location.create({
          data: {
            name, slug, kind, parentId, latitude, longitude,
            aliases: { create: [...new Set(aliasNames)].map(name => ({ name })) },
          },
          select: locationFields,
        });
        await tx.auditLog.create({ data: { actorId, targetId: location.id, action: 'LOCATION_CREATED' } });
        return locationResponse(location);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Location slug is already in use at this level');
      }
      throw error;
    }
  }

  async updateLocationStatus(actorId: string, id: string, input: unknown) {
    const status = enumField(bodyFields(input).status, 'status', Object.values(LocationStatus));
    return this.db.$transaction(async tx => {
      const current = await tx.location.findUnique({ where: { id }, select: locationFields });
      if (!current) throw new NotFoundException('Location not found');
      const expectedParent = parentKind(current.kind);
      if (status === 'VERIFIED' && expectedParent) {
        const parent = current.parentId && await tx.location.findFirst({
          where: { id: current.parentId, ...verifiedLocation(expectedParent) }, select: { id: true },
        });
        if (!parent) throw new BadRequestException('Verify the parent hierarchy first');
      }
      if (status === current.status) return locationResponse(current);
      const location = await tx.location.updateMany({
        where: { id, status: current.status },
        data: { status, verifiedAt: status === 'VERIFIED' ? new Date() : null },
      });
      if (!location.count) throw new ConflictException('Location status changed during review');
      await tx.auditLog.create({
        data: { actorId, targetId: id, action: 'LOCATION_STATUS_UPDATED', metadata: { previous: current.status, status } },
      });
      return locationResponse({ ...current, status });
    });
  }

  async proposals(query: Fields, authorId?: string) {
    const { page, limit, skip, take } = pagination(query);
    const where = { authorId };
    const [items, total] = await this.db.$transaction([
      this.db.locationProposal.findMany({
        where, select: proposalFields, skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.locationProposal.count({ where }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { items, total, page, limit };
  }

  createProposal(authorId: string, input: unknown) {
    const fields = bodyFields(input);
    const parentId = textField(fields.parentId, 'parentId');
    const name = textField(fields.name, 'name');
    const notes = optionalText(fields.notes, 'notes', 1000);
    return this.db.$transaction(async tx => {
      await requireVerifiedPhotographer(tx, authorId);
      await verifiedZone(tx, parentId);
      return tx.locationProposal.create({ data: { authorId, parentId, name, notes }, select: proposalFields });
    });
  }

  async reviewProposal(actorId: string, id: string, input: unknown) {
    const status = enumField(bodyFields(input).status, 'status', ['APPROVED', 'REJECTED'] as const);
    try {
      return await this.db.$transaction(async tx => {
        const proposal = await tx.locationProposal.findUnique({ where: { id }, select: proposalFields });
        if (!proposal) throw new NotFoundException('Location proposal not found');
        const review = await tx.locationProposal.updateMany({
          where: { id, status: 'PENDING' }, data: { status, reviewerId: actorId, reviewedAt: new Date() },
        });
        if (!review.count) throw new ConflictException('Location proposal has already been reviewed');
        if (status === 'APPROVED') {
          const parent = await verifiedZone(tx, proposal.parentId);
          const location = await tx.location.create({
            data: {
              name: proposal.name, slug: proposalSlug(proposal.name), kind: 'SPOT', parentId: parent.id,
              timeZone: parent.timeZone, sourceNote: proposal.notes,
            },
            select: { id: true },
          });
          await tx.locationProposal.update({ where: { id }, data: { locationId: location.id } });
        }
        await tx.auditLog.create({ data: { actorId, targetId: id, action: 'LOCATION_PROPOSAL_REVIEWED', metadata: { status } } });
        return { ...proposal, status };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A location with this slug already exists in the zone');
      }
      throw error;
    }
  }
}
