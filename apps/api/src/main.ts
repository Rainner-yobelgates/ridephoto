import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { readPort } from './config';
import { configureHttp } from './http';

async function main() {
  const port = readPort();
  const app = await NestFactory.create(AppModule);
  configureHttp(app);
  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');
}

void main().catch(() => {
  console.error('HTTP startup failed. Check service configuration and port.');
  process.exit(1);
});
