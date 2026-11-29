import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function configureHttp(app: INestApplication): void {
  const proxyHops = process.env.AUTH_TRUST_PROXY_HOPS ?? '0';
  if (!['0', '1'].includes(proxyHops)) throw new Error('AUTH_TRUST_PROXY_HOPS must be 0 or 1');
  app.getHttpAdapter().getInstance().set('trust proxy', proxyHops === '1' ? 1 : false);
  app.setGlobalPrefix('v1');
  const config = new DocumentBuilder()
    .setTitle('RidePhoto API')
    .setVersion('1')
    .addCookieAuth('ridephoto_session', { type: 'apiKey' }, 'ridephoto_session')
    .build();
  SwaggerModule.setup('v1/docs', app, SwaggerModule.createDocument(app, config));
}
