import { Prisma } from '../generated/prisma/client';

const participationJoins = Prisma.sql`
  JOIN "SessionParticipation" sp ON sp."sessionId" = b."sessionId" AND sp."photographerId" = b."photographerId"
  JOIN "PhotoSession" s ON s.id = sp."sessionId"
  JOIN "PhotographerProfile" pp ON pp."userId" = sp."photographerId"
  JOIN "DriveConnection" dc ON dc."photographerId" = pp."userId"
  JOIN "User" u ON u.id = pp."userId"
  JOIN "Location" zone ON zone.id = s."zoneId"
  JOIN "Location" area ON area.id = zone."parentId"
  JOIN "Location" region ON region.id = area."parentId"
  JOIN "Location" province ON province.id = region."parentId"
`;

export const sellablePhotoJoins = Prisma.sql`
  FROM "Photo" p JOIN "Batch" b ON b.id = p."batchId"
  ${participationJoins}
`;

// A single eligible cover per batch also bounds the work of listing filter options.
export const sellableAlbumJoins = Prisma.sql`
  FROM "Batch" b
  ${participationJoins}
  JOIN LATERAL (
    SELECT photo.id, photo.active FROM "Photo" photo
    WHERE photo."batchId" = b.id AND photo.active ORDER BY photo.id LIMIT 1
  ) p ON true
`;

export const sellablePhotoPredicate = Prisma.sql`
  p.active AND b."indexStatus" = 'READY' AND b.published
  AND pp.status = 'VERIFIED'
  AND dc.status = 'CONNECTED' AND dc.generation = b."driveGeneration"
  AND zone.kind = 'ZONE' AND zone.status = 'VERIFIED'
  AND area.kind = 'AREA' AND area.status = 'VERIFIED'
  AND region.kind = 'REGION' AND region.status = 'VERIFIED'
  AND province.kind = 'PROVINCE' AND province.status = 'VERIFIED' AND province."parentId" IS NULL
  AND (sp."spotId" IS NULL OR EXISTS (
    SELECT 1 FROM "Location" spot
    WHERE spot.id = sp."spotId" AND spot."parentId" = zone.id AND spot.kind = 'SPOT' AND spot.status = 'VERIFIED'
  ))
`;
