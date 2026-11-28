import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CatalogModule } from './catalog/catalog.module';
import { HealthModule } from './health/health.module';
import { IngestModule } from './ingest/ingest.module';
import { GalleryModule } from './gallery/gallery.module';
import { OrdersModule } from './payments/orders.module';
import { DeliveryModule } from './delivery/delivery.module';
import { OperationsModule } from './operations/operations.module';

@Module({
  imports: [HealthModule, AuthModule, CatalogModule, IngestModule, GalleryModule, OrdersModule, DeliveryModule, OperationsModule],
})
export class AppModule {}
