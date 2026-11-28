import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { LocationKind, LocationStatus, SessionCategory, SessionSlot } from '../generated/prisma/enums';

const name = { type: 'string', minLength: 1, maxLength: 128 };
const id = { type: 'string', format: 'uuid' };
const nullableId = { ...id, nullable: true };
const date = { type: 'string', format: 'date' };

export function PagedQuery() {
  return applyDecorators(
    ApiQuery({ name: 'page', required: false, schema: { type: 'integer', default: 1, minimum: 1, maximum: 1_000_000 } }),
    ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', default: 25, minimum: 1, maximum: 100 } }),
  );
}

export function LocationQuery() {
  return applyDecorators(
    PagedQuery(),
    ApiQuery({ name: 'kind', required: false, enum: Object.values(LocationKind) }),
    ApiQuery({ name: 'parentId', required: false, schema: id }),
    ApiQuery({ name: 'q', required: false, schema: { type: 'string', maxLength: 120 } }),
  );
}

export function ScheduleQuery() {
  return applyDecorators(
    PagedQuery(),
    ApiQuery({ name: 'zoneId', required: false, schema: id }),
    ApiQuery({ name: 'date', required: false, schema: date }),
  );
}

export const CreateLocationBody = () => ApiBody({ schema: {
  type: 'object',
  required: ['name', 'slug', 'kind'],
  properties: {
    name,
    slug: { ...name, maxLength: 96, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
    kind: { type: 'string', enum: Object.values(LocationKind) },
    parentId: { ...nullableId, description: 'Required for locations below province level.' },
    aliases: { type: 'array', items: name, maxItems: 25 },
    latitude: { type: 'number', minimum: -90, maximum: 90, nullable: true },
    longitude: { type: 'number', minimum: -180, maximum: 180, nullable: true },
  },
} });

export const SetLocationStatusBody = () => ApiBody({ schema: {
  type: 'object', required: ['status'], properties: { status: { type: 'string', enum: Object.values(LocationStatus) } },
} });

export const CreateProposalBody = () => ApiBody({ schema: {
  type: 'object', required: ['parentId', 'name'], properties: {
    parentId: { ...id, description: 'Identifier of the verified zone.' },
    name,
    notes: { type: 'string', maxLength: 1000 },
  },
} });

export const ReviewProposalBody = () => ApiBody({ schema: {
  type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['APPROVED', 'REJECTED'] } },
} });

export const CreateSessionBody = () => ApiBody({ schema: {
  type: 'object', required: ['zoneId', 'date', 'slot', 'category'], properties: {
    zoneId: id,
    date,
    slot: { type: 'string', enum: Object.values(SessionSlot) },
    category: { type: 'string', enum: Object.values(SessionCategory) },
    spotId: nullableId,
    eventId: nullableId,
  },
} });

export const CreateEventBody = () => ApiBody({ schema: {
  type: 'object', required: ['name', 'zoneId', 'date'], properties: { name, zoneId: id, date },
} });
