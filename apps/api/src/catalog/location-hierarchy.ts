import { BadRequestException } from '@nestjs/common';
import { LocationKind, LocationStatus } from '../generated/prisma/enums';
import type { Prisma } from '../generated/prisma/client';

const hierarchy = [LocationKind.PROVINCE, LocationKind.REGION, LocationKind.AREA, LocationKind.ZONE, LocationKind.SPOT];

export function parentKind(kind: LocationKind): LocationKind | undefined {
  return hierarchy[hierarchy.indexOf(kind) - 1];
}

export function verifiedLocation(kind: LocationKind): Prisma.LocationWhereInput {
  const parent = parentKind(kind);
  return {
    kind,
    status: LocationStatus.VERIFIED,
    ...(parent ? { parent: { is: verifiedLocation(parent) } } : { parentId: null }),
  };
}

export const visibleLocations: Prisma.LocationWhereInput = { OR: hierarchy.map(verifiedLocation) };

export async function verifiedZone(db: Prisma.TransactionClient, id: string) {
  const zone = await db.location.findFirst({
    where: { id, ...verifiedLocation(LocationKind.ZONE) },
    select: { id: true, timeZone: true },
  });
  if (!zone) throw new BadRequestException('Choose a verified zone');
  return zone;
}
