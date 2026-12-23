import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { NextFunction, Request, Response } from 'express';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { resolveRequestId } from './common/request-id';
import { parseTrustProxyHops } from './config/env';

export function configureApp(app: INestApplication): void {
  // Default 0 ignores X-Forwarded-For. Set TRUST_PROXY_HOPS only to the exact
  // reverse-proxy hop count in the deployed topology (normally 1 behind Nginx/Caddy).
  (app as NestExpressApplication).set('trust proxy', parseTrustProxyHops(process.env.TRUST_PROXY_HOPS));
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.use((request: Request & { requestId?: string }, response: Response, next: NextFunction) => {
    const requestId = resolveRequestId(request.header('x-request-id'));
    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
}
