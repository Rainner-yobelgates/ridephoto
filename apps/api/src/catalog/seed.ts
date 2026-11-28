import { PrismaService } from '../database/prisma.service';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { LocationKind } from '../generated/prisma/enums';

type SeedLocation = {
  name: string;
  slug: string;
  aliases?: string[];
  sourceNote?: string;
  children?: SeedLocation[];
};

const seed: SeedLocation[] = [
  {
    name: 'DKI Jakarta', slug: 'dki-jakarta', aliases: ['Jakarta'], children: [{
      name: 'Jakarta Selatan', slug: 'jakarta-selatan', aliases: ['Jaksel'], children: [{
        name: 'Senayan', slug: 'senayan', aliases: ['Sunmori Senayan'],
        sourceNote: 'RideShot Blueprint v1.1. ANTARA (S1) and Kumparan (S2) describe automotive photography in the Senayan corridor.',
        children: [{
          name: 'Koridor Senayan', slug: 'koridor-senayan', aliases: ['Jalur Senayan'], children: [
            { name: 'Senayan City', slug: 'senayan-city', aliases: ['Sency', 'SenCi'] },
            { name: 'Hang Lekir', slug: 'hang-lekir', aliases: ['Jalan Hang Lekir', 'Jl. Hang Lekir'] },
            { name: 'Universitas Moestopo', slug: 'universitas-moestopo', aliases: ['Moestopo', 'Universitas Prof. Dr. Moestopo'] },
          ],
        }],
      }],
    }],
  },
  {
    name: 'Jawa Barat', slug: 'jawa-barat', aliases: ['Jabar', 'West Java'], children: [
      {
        name: 'Kabupaten Bogor', slug: 'kabupaten-bogor', aliases: ['Bogor'], children: [
          {
            name: 'Puncak', slug: 'puncak', aliases: ['Puncak Bogor', 'Puncak Cianjur', 'Puncak Bogor–Cianjur'],
            sourceNote: 'RideShot Blueprint v1.1. Liputan6 (S4) identifies the Bogor–Cianjur corridor. Exact boundaries and spots need field verification.',
            children: [{
              name: 'Jalur Puncak', slug: 'jalur-puncak', aliases: ['Puncak Pass corridor', 'Bogor–Cianjur'], children: [
                { name: 'Puncak Pass', slug: 'puncak-pass', aliases: ['Puncak Pas'] },
                { name: 'Gunung Mas', slug: 'gunung-mas', aliases: ['Agrowisata Gunung Mas'] },
              ],
            }],
          },
          {
            name: 'Sentul', slug: 'sentul', aliases: ['Sentul Bogor'],
            sourceNote: 'RideShot Blueprint v1.1. Candidate area with zone boundaries and spots pending field verification.',
            children: [{ name: 'Kawasan Sentul', slug: 'kawasan-sentul', aliases: ['Sentul dan sekitarnya'] }],
          },
        ],
      },
      {
        name: 'Kabupaten Bandung', slug: 'kabupaten-bandung', aliases: ['Bandung'], children: [{
          name: 'Ciwidey', slug: 'ciwidey', aliases: ['Ciwidey Bandung'],
          sourceNote: 'RideShot Blueprint v1.1. RRI Bandung (S3) describes roadside photographers in the Ciwidey area.',
          children: [{
            name: 'Ciwidey–Rancabali', slug: 'ciwidey-rancabali', aliases: ['Ciwidey-Rancabali', 'Rancabali'], children: [
              { name: 'Situ Patenggang', slug: 'situ-patenggang', aliases: ['Situ Patengan', 'Danau Patenggang'] },
            ],
          }],
        }],
      },
      {
        name: 'Kabupaten Bandung Barat', slug: 'kabupaten-bandung-barat', aliases: ['Bandung Barat', 'Bandung'], children: [{
          name: 'Lembang', slug: 'lembang', aliases: ['Lembang Bandung'],
          sourceNote: 'RideShot Blueprint v1.1. Candidate corridor pending field verification.',
          children: [{ name: 'Lembang–Ciater', slug: 'lembang-ciater', aliases: ['Jalur Lembang-Ciater', 'Ciater'] }],
        }],
      },
      {
        name: 'Kabupaten Cianjur', slug: 'kabupaten-cianjur', aliases: ['Cianjur'], children: [{
          name: 'Naringgul', slug: 'naringgul', aliases: ['Naringgul Cianjur'],
          sourceNote: 'RideShot Blueprint v1.1. Candidate corridor pending local photographer confirmation.',
          children: [{ name: 'Ciwidey–Naringgul', slug: 'ciwidey-naringgul', aliases: ['Ciwidey-Naringgul', 'Jalur Naringgul'] }],
        }],
      },
    ],
  },
  {
    name: 'Banten', slug: 'banten', children: [{
      name: 'Kota Tangerang Selatan', slug: 'tangerang-selatan', aliases: ['Tangerang Selatan', 'Tangsel'], children: [{
        name: 'BSD', slug: 'bsd', aliases: ['Bumi Serpong Damai', 'BSD Tangerang Selatan'],
        sourceNote: 'RideShot Blueprint v1.1. Liputan6 (S4) mentions BSD. Exact shooting boundaries are unverified.',
        children: [{ name: 'BSD City', slug: 'bsd-city', aliases: ['Kawasan BSD'] }],
      }],
    }],
  },
];

const kinds = [LocationKind.PROVINCE, LocationKind.REGION, LocationKind.AREA, LocationKind.ZONE, LocationKind.SPOT];

async function seedLevel(
  tx: Prisma.TransactionClient, entries: SeedLocation[], depth: number,
  parentId: string | null, inheritedNote: string,
) {
  for (const entry of entries) {
    const kind = kinds[depth];
    const key = { parentId, kind, slug: entry.slug };
    const sourceNote = entry.sourceNote ?? inheritedNote;
    const created = await tx.location.createMany({
      data: { ...key, name: entry.name, sourceNote }, skipDuplicates: true,
    });
    const { id } = await tx.location.findFirstOrThrow({ where: key, select: { id: true } });
    if (created.count && entry.aliases?.length) {
      await tx.locationAlias.createMany({ data: entry.aliases.map(name => ({ locationId: id, name })) });
    }
    if (entry.children) await seedLevel(tx, entry.children, depth + 1, id, sourceNote);
  }
}

export async function seedLocations(db: PrismaClient): Promise<void> {
  await db.$transaction(tx => seedLevel(tx, seed, 0, null, 'RideShot Blueprint v1.1 location inventory.'), {
    isolationLevel: 'ReadCommitted', timeout: 20_000,
  });
}

async function main() {
  const db = new PrismaService();
  try {
    await seedLocations(db);
    console.log('Location seed complete');
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error('Location seed failed. Check database settings and migrations.');
    process.exitCode = 1;
  });
}
