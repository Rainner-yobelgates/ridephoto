import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { verifiedLocation } from '../catalog/location-hierarchy';
import { catalogDate, dateKey, optionalText, pagination, textField, type Fields } from '../catalog/validation';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { InferenceInputError, InferenceService } from '../inference/inference.service';
import { PreviewService } from '../preview/preview.service';
import { sellablePhotoJoins, sellablePhotoPredicate } from './gallery-inventory';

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

function withPreview({ id, width, height, priceIdr, license, photographerName, sessionId }: GalleryPhoto) {
  return { id, width, height, priceIdr, license, photographerName, sessionId,
    previewUrl: `/v1/gallery/${encodeURIComponent(id)}/preview` };
}

function galleryScope(input: Fields) {
  const zoneId = textField(input.zoneId, 'zoneId');
  const date = dateKey(catalogDate(input.date));
  const sessionId = optionalText(input.sessionId, 'sessionId');
  return {
    zoneId,
    predicate: Prisma.sql`
      ${sellablePhotoPredicate} AND s."zoneId" = ${zoneId} AND s.date = CAST(${date} AS date)
      ${sessionId ? Prisma.sql`AND s.id = ${sessionId}` : Prisma.empty}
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
    return {
      items: visible.map(withPreview),
      limit, hasNext, nextCursor: hasNext && last ? `${last.createdAt.toISOString()}~${last.id}` : null,
      zone, visualSearchEnabled: !!this.inference.model(),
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
      ${sellablePhotoJoins}
      JOIN "PhotoEmbedding" e ON e."photoId" = p.id AND e."sourceVersion" = p.version AND e."sourcePreviewKey" = p."previewKey"
      WHERE ${predicate}
        AND e.model = ${model} AND e.status = 'READY' AND vector_norm(e.vector) > 0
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
