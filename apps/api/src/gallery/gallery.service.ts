import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { verifiedLocation } from '../catalog/location-hierarchy';
import { catalogDate, dateKey, optionalText, pagination, textField, type Fields } from '../catalog/validation';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { InferenceInputError, InferenceService } from '../inference/inference.service';
import { PreviewService } from '../preview/preview.service';
import { sellableAlbumJoins, sellablePhotoJoins, sellablePhotoPredicate } from './gallery-inventory';

function cursorBoundary(value: unknown) {
  if (value === undefined) return Prisma.empty;
  const match = typeof value === 'string' && /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)~([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(value);
  if (!match || !Number.isFinite(Date.parse(match[1])) || new Date(match[1]).toISOString() !== match[1]) {
    throw new BadRequestException('Invalid gallery cursor');
  }
  return Prisma.sql`AND (p."createdAt", p.id) < (${match[1]}::timestamp, ${match[2]})`;
}

export const searchResultLimit = 24;
export const visualSearchUnavailable = 'Visual search is temporarily unavailable';

type GalleryPhoto = {
  id: string;
  width: number;
  height: number;
  priceIdr: number;
  license: string;
  photographerName: string;
  sessionId: string;
};

const publicFields = Prisma.sql`
  p.id, p.width, p.height, b."priceIdr", b.license, u."displayName" AS "photographerName", s.id AS "sessionId"
`;

function searchableEmbeddings(model: string) {
  return Prisma.sql`
    JOIN "PhotoEmbedding" e ON e."photoId" = p.id AND e."sourceVersion" = p.version
      AND e."sourcePreviewKey" = p."previewKey" AND e.model = ${model}
      AND e.status = 'READY' AND vector_norm(e.vector) > 0
  `;
}

function withPreview({ id, width, height, priceIdr, license, photographerName, sessionId }: GalleryPhoto) {
  return { id, width, height, priceIdr, license, photographerName, sessionId,
    previewUrl: `/v1/gallery/${encodeURIComponent(id)}/preview` };
}

function passageWindow(date: string, clock: unknown) {
  if (clock === undefined) return Prisma.empty;
  if (typeof clock !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) {
    throw new BadRequestException('Expected passageTime in HH:mm format');
  }
  const day = Date.parse(date + 'T00:00:00Z');
  const middle = Date.parse(date + 'T' + clock + ':00Z');
  const start = new Date(Math.max(day, middle - 15 * 60000));
  const end = new Date(Math.min(day + 86400000, middle + 16 * 60000));
  return Prisma.sql`AND p."capturedLocal" >= ${start}::timestamp AND p."capturedLocal" < ${end}::timestamp`;
}

function galleryScope(input: Fields) {
  const zoneId = textField(input.zoneId, 'zoneId');
  const date = dateKey(catalogDate(input.date));
  const sessionId = optionalText(input.sessionId, 'sessionId');
  const album = optionalText(input.albumId, 'albumId');
  const spot = optionalText(input.spotId, 'spotId');
  const photographer = optionalText(input.photographerId, 'photographerId');
  return {
    zoneId,
    predicate: Prisma.sql`
      ${sellablePhotoPredicate} AND s."zoneId" = ${zoneId} AND s.date = CAST(${date} AS date)
      ${sessionId ? Prisma.sql`AND s.id = ${sessionId}` : Prisma.empty}
      ${album ? Prisma.sql`AND b.id = ${album}` : Prisma.empty}
      ${spot ? Prisma.sql`AND sp."spotId" = ${spot}` : Prisma.empty}
      ${photographer ? Prisma.sql`AND b."photographerId" = ${photographer}` : Prisma.empty}
      ${passageWindow(date, input.passageTime)}
    `,
  };
}

@Injectable()
export class GalleryService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(PreviewService) private readonly previews: PreviewService,
    @Inject(InferenceService) private readonly inference: InferenceService,
  ) {}

  async browse(query: Fields) {
    const slot = optionalText(query.slot, 'slot');
    if (slot && !['MORNING', 'AFTERNOON', 'EVENING'].includes(slot)) throw new BadRequestException('Invalid session slot');
    let boundary = Prisma.empty;
    if (query.cursor !== undefined) {
      const cursor = textField(query.cursor, 'cursor');
      const match = /^(\d{4}-\d\d-\d\d)~([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(cursor);
      if (!match) throw new BadRequestException('Invalid album cursor');
      const day = dateKey(catalogDate(match[1]));
      boundary = Prisma.sql`AND (s.date, b.id) < (${day}::date, ${match[2]})`;
    }
    const rows = await this.db.$queryRaw<{
      id: string; date: string; zone: string; photographer: string; slot: string; priceIdr: number; coverId: string;
    }[]>`
      SELECT b.id, to_char(s.date, 'YYYY-MM-DD') AS date, zone.name AS zone, u."displayName" AS photographer,
             s.slot, b."priceIdr", p.id AS "coverId"
      ${sellableAlbumJoins} WHERE ${sellablePhotoPredicate} ${boundary}
      ${slot ? Prisma.sql`AND s.slot = ${slot}::"SessionSlot"` : Prisma.empty}
      ORDER BY s.date DESC, b.id DESC LIMIT 13
    `;
    const items = rows.slice(0, 12);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > 12 && last ? `${last.date}~${last.id}` : null };
  }

  async album(albumId: string) {
    const [album] = await this.db.$queryRaw<{ zoneId: string; date: string; sessionId: string; albumId: string }[]>`
      SELECT s."zoneId", to_char(s.date, 'YYYY-MM-DD') AS date, s.id AS "sessionId", b.id AS "albumId"
      ${sellablePhotoJoins}
      WHERE ${sellablePhotoPredicate} AND b.id = ${albumId} LIMIT 1
    `;
    if (!album) throw new NotFoundException('Album unavailable');
    return album;
  }

  async filterOptions({ zoneId, date, sessionId, albumId }: Fields) {
    const { predicate } = galleryScope({ zoneId, date, sessionId, albumId });
    const rows = await this.db.$queryRaw<{
      photographerId: string; photographer: string; spotId: string | null; spot: string | null;
    }[]>`
      SELECT DISTINCT b."photographerId", u."displayName" AS photographer, sp."spotId", spot.name AS spot
      ${sellableAlbumJoins}
      LEFT JOIN "Location" spot ON spot.id = sp."spotId"
      WHERE ${predicate} ORDER BY photographer, spot
    `;
    const photographers = new Map<string, string>();
    const spots = new Map<string, string>();
    for (const row of rows) {
      photographers.set(row.photographerId, row.photographer);
      if (row.spotId && row.spot) spots.set(row.spotId, row.spot);
    }
    const options = (map: Map<string, string>) => Array.from(map, ([id, name]) => ({ id, name }));
    return { photographers: options(photographers), spots: options(spots) };
  }

  async list(query: Fields) {
    const { zoneId, predicate } = galleryScope(query);
    const { limit, page } = pagination(query);
    if (page !== 1) throw new BadRequestException('Use the gallery cursor to continue');
    const boundary = cursorBoundary(query.cursor);
    const rows = await this.db.$queryRaw<(GalleryPhoto & { createdAt: Date; zoneName: string })[]>`
      SELECT ${publicFields}, p."createdAt", zone.name AS "zoneName"
      ${sellablePhotoJoins}
      WHERE ${predicate} ${boundary}
      ORDER BY p."createdAt" DESC, p.id DESC
      LIMIT ${limit + 1}
    `;
    const hasNext = rows.length > limit;
    const visible = rows.slice(0, limit);
    const last = visible.at(-1);
    const zone = last ? { id: zoneId, name: last.zoneName } : await this.db.location.findFirst({
      where: { id: zoneId, ...verifiedLocation('ZONE') }, select: { id: true, name: true },
    });
    const model = this.inference.model();
    const [visual] = model && visible.length ? await this.db.$queryRaw<{ ready: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 ${sellablePhotoJoins} ${searchableEmbeddings(model)}
        WHERE ${predicate}
      ) AS ready
    ` : [];
    return {
      items: visible.map(withPreview),
      limit, hasNext, nextCursor: hasNext && last ? `${last.createdAt.toISOString()}~${last.id}` : null,
      zone, visualSearchEnabled: visual?.ready ?? false,
    };
  }

  async preview(id: string) {
    const [photo] = await this.db.$queryRaw<{ previewKey: string }[]>`
      SELECT p."previewKey"
      ${sellablePhotoJoins}
      WHERE ${sellablePhotoPredicate} AND p.id = ${id}
    `;
    if (!photo) throw new NotFoundException('Photo not found');
    try {
      return await this.previews.open(photo.previewKey);
    } catch {
      throw new ServiceUnavailableException('Preview is temporarily unavailable');
    }
  }

  async search(input: Fields, image: Buffer) {
    const model = this.inference.model();
    if (!model) throw new ServiceUnavailableException(visualSearchUnavailable);
    const { predicate } = galleryScope(input);
    let vector: number[];
    try {
      vector = await this.inference.embedding(image);
    } catch (error) {
      if (error instanceof InferenceInputError) throw new BadRequestException('Choose a static JPEG, PNG or WebP reference image');
      throw new ServiceUnavailableException(visualSearchUnavailable);
    }
    const candidates = await this.db.$queryRaw<(GalleryPhoto & { distance: number })[]>`
      SELECT ${publicFields}, e.vector <=> CAST(${JSON.stringify(vector)} AS vector) AS distance
      ${sellablePhotoJoins} ${searchableEmbeddings(model)}
      WHERE ${predicate}
      ORDER BY distance ASC, p.id ASC
      LIMIT ${searchResultLimit}
    `;
    const minimum = this.inference.minimumSimilarity();
    const items = candidates.flatMap(({ distance, ...photo }) => {
      const score = Math.max(-1, Math.min(1 - distance, 1));
      return minimum !== undefined && score < minimum ? [] : [{ ...withPreview(photo), score }];
    });
    return { items, total: items.length };
  }
}
