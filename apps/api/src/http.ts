import { INestApplication } from '@nestjs/common';
import { isIP } from 'node:net';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function configureHttp(app: INestApplication): void {
  const trustedProxy = process.env.AUTH_TRUST_PROXY_IP?.trim();
  if (trustedProxy && !isIP(trustedProxy)) throw new Error('AUTH_TRUST_PROXY_IP must identify one proxy address');
  app.getHttpAdapter().getInstance().set('trust proxy', trustedProxy || false);
  app.setGlobalPrefix('v1');
  const config = new DocumentBuilder()
    .setTitle('RidePhoto API')
    .setVersion('1')
    .addCookieAuth('ridephoto_session', { type: 'apiKey' }, 'ridephoto_session')
    .build();
  SwaggerModule.setup('v1/docs', app, SwaggerModule.createDocument(app, config));
}
