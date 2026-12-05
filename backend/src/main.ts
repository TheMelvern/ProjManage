import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { json, urlencoded } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5174';
  app.enableCors({ origin: frontendOrigin, credentials: false });
  app.setGlobalPrefix('api');
  // The photo endpoint accepts a tightly validated small base64 payload; keep the normal 100 KB cap elsewhere.
  app.use('/api/profile/avatar', json({ limit: '256kb' }));
  // Valid charter descriptions can exceed 100 KB (including multi-byte text).
  // Limit the larger parser to the exact proposal submission route.
  const proposalJson = json({ limit: '3mb' });
  app.use((req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
    if (req.method === 'POST' && req.path === '/api/reviews/operations') return proposalJson(req,res,next);
    next();
  });
  // Register ordinary parsers explicitly: Nest skips its defaults once one is supplied.
  app.use(json({ limit: '100kb' }));
  app.use(urlencoded({ extended: true, limit: '100kb' }));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  const port = Number(process.env.API_PORT || 3000);
  await app.listen(port, process.env.API_HOST || '127.0.0.1');
}
bootstrap();
