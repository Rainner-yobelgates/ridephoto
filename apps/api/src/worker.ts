import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './queue/worker.module';

async function main() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
}

void main().catch(() => {
  console.error('Worker startup failed. Check queue configuration.');
  process.exit(1);
});
