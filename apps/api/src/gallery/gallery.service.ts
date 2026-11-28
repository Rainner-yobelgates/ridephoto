import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { verifiedLocation } from '../catalog/location-hierarchy';
import { catalogDate, dateKey, optionalText, pagination, textField, type Fields } from '../catalog/validation';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { InferenceInputError, InferenceService } from '../inference/inference.service';
import { PreviewService } from '../preview/preview.service';
import { sellablePhotoJoins, sellablePhotoPredicate } from './gallery-inventory';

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

function withPreview<T extends GalleryPhoto>(photo: T) {
  return { ...photo, previewUrl: `/v1/gallery/${encodeURIComponent(photo.id)}/preview` };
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
    const { page, limit, skip } = pagination(query);
    const [photos, counts, zone] = await this.db.$transaction([
      this.db.$queryRaw<GalleryPhoto[]>`
        SELECT ${publicFields}
        ${sellablePhotoJoins}
        WHERE ${predicate}
        ORDER BY p."createdAt" DESC, p.id DESC
        LIMIT ${limit} OFFSET ${skip}
      `,
      this.db.$queryRaw<{ total: bigint }[]>`
        SELECT count(*) AS total
        ${sellablePhotoJoins}
        WHERE ${predicate}
      `,
      this.db.location.findFirst({
        where: { id: zoneId, ...verifiedLocation('ZONE') }, select: { id: true, name: true },
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { items: photos.map(withPreview), total: Number(counts[0].total), page, limit, zone, visualSearchEnabled: !!this.inference.model() };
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
    const candidates = await this.db.$queryRaw<(GalleryPhoto & { score: number })[]>`
      SELECT ${publicFields}, 1 - (e.vector <=> CAST(${JSON.stringify(vector)} AS vector)) AS score
      ${sellablePhotoJoins}
      JOIN "PhotoEmbedding" e ON e."photoId" = p.id AND e."sourceVersion" = p.version
      WHERE ${predicate}
        AND e.model = ${model} AND e.status = 'READY' AND vector_norm(e.vector) > 0
      ORDER BY score DESC, p.id ASC
      LIMIT ${searchResultLimit}
    `;
    const items = candidates.map(photo => withPreview({ ...photo, score: Math.max(-1, Math.min(photo.score, 1)) }));
    return { items, total: items.length };
  }
}
