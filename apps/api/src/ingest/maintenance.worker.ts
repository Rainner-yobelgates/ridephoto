import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { PreviewService } from '../preview/preview.service';

@Injectable()
export class MaintenanceWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MaintenanceWorker.name);
  private iterator?: ReturnType<PreviewService['inventory']>;
  private nextSweep = 0;
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private closing = false;

  constructor(@Inject(PrismaService) private readonly db: PrismaService,
    @Inject(PreviewService) private readonly previews: PreviewService) {}

  onModuleInit() { this.schedule(1000); }

  async onModuleDestroy() {
    this.closing = true;
    clearTimeout(this.timer);
    await this.running;
    await this.iterator?.return(undefined);
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => {
      this.running = this.tick().catch(() => this.logger.warn('Inventory maintenance will retry'))
        .finally(() => { if (!this.closing) this.schedule(30_000); });
    }, delay);
  }

  async tick() {
    await this.db.$executeRaw`
      DELETE FROM "AuthSession" WHERE "expiresAt" <= now() AND id IN (
        SELECT id FROM "AuthSession" WHERE "expiresAt" <= now() ORDER BY "expiresAt" LIMIT 250
      )
    `;
    if (Date.now() < this.nextSweep) return;
    this.iterator ??= this.previews.inventory();
    const groups = new Map<string, string[]>();
    for (let i = 0; i < 100; i++) {
      const item = await this.iterator.next();
      if (item.done) {
        this.iterator = undefined;
        this.nextSweep = Date.now() + 3_600_000;
        break;
      }
      if (item.value.modified > Date.now() - 86_400_000) continue;
      const batchId = item.value.key.split('/')[0];
      const keys = groups.get(batchId) ?? [];
      keys.push(item.value.key);
      groups.set(batchId, keys);
    }
    for (const [id, keys] of groups) {
      if (this.closing) return;
      await this.db.$transaction(async tx => {
        // Ingest claims this row before writing files. Fence new claims through removal.
        const batch = await tx.$queryRaw<{ indexStatus: string }[]>`
          SELECT "indexStatus" FROM "Batch" WHERE id = ${id} FOR UPDATE
        `;
        if (batch.length && ['QUEUED', 'PROCESSING'].includes(batch[0].indexStatus)) return;
        const referenced = await tx.photo.findMany({
          where: { previewKey: { in: keys } }, select: { previewKey: true },
        });
        const keep = new Set(referenced.map(photo => photo.previewKey));
        await this.previews.remove(keys.filter(key => !keep.has(key)));
      }, { timeout: 10_000 });
    }
  }
}
