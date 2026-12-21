import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { env } from './core/env.js';

/** Shared by the server and the tests, so both run the same pipeline. */
export function configure(app: NestExpressApplication) {
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-origin' } }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '2mb' });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableShutdownHooks();
  // No CORS: the browser reaches the API on the same origin as the app.
}
export function openApi(app: NestExpressApplication) {
  return SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Practice management API').setDescription('Responses are `{ data, meta? }`. Errors are `{ error: { code, message, details?, requestId } }`. Amounts are decimal strings; dates are ISO 8601.').setVersion('1').addBearerAuth().build());
}
