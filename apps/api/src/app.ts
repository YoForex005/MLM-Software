import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { AppEnv } from './config/env.js';
import { configureArgon2Semaphores } from './lib/argon2.js';
import { applySharpHardening } from './lib/audit.js';
import { AppError, getPgErrorCode } from './lib/errors.js';
import { createStores, type StoreBundle } from './lib/store.js';
import { securityPlugin } from './plugins/security.js';
import { healthRoutes } from './modules/health.routes.js';
import { memberAuthRoutes } from './modules/auth/member-auth.routes.js';
import { adminAuthRoutes } from './modules/auth/admin-auth.routes.js';
import { memberPortalRoutes } from './modules/member/portal.routes.js';
import { memberFinanceRoutes } from './modules/member/finance.routes.js';
import { adminOpsRoutes } from './modules/admin/ops.routes.js';
import { adminFinanceOpsRoutes } from './modules/admin/finance-ops.routes.js';

export interface BuildAppOptions {
  env: AppEnv;
  stores?: StoreBundle;
  logger?: boolean;
}

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const { env } = opts;
  configureArgon2Semaphores(env.ARGON2_LOGIN_MAX_CONCURRENCY, env.ARGON2_TXN_MAX_CONCURRENCY);

  const app = Fastify({
    logger: opts.logger ?? {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.cookie',
          'req.headers.authorization',
          '*.password',
          '*.new_password',
          '*.transaction_password',
          '*.otp_code',
          '*.totp_code',
          '*.activation_code',
          '*.code',
        ],
        censor: '[REDACTED]',
      },
    },
    requestTimeout: 30_000,
    connectionTimeout: 10_000,
    keepAliveTimeout: 5_000,
    bodyLimit: 1 * 1024 * 1024, // 1 MB strict default; multipart plugin enforces 5 MB on upload streams
    trustProxy: env.trustedProxies.length > 0 ? env.trustedProxies : false,
  });

  applySharpHardening(app.log);

  const stores = opts.stores ?? createStores(env);
  await app.register(securityPlugin, { env, stores });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          details: error.flatten(),
        },
      });
    }

    const pgCode = getPgErrorCode(error);
    if (pgCode === '23505') {
      return reply.code(409).send({
        error: { code: 'CONFLICT', message: 'A duplicate record conflicts with this request.' },
      });
    }
    if (pgCode === '22P02') {
      return reply.code(400).send({
        error: { code: 'INVALID_IDENTIFIER', message: 'Malformed identifier or input format.' },
      });
    }

    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;

    if (statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled server error');
    }

    return reply.code(statusCode).send({
      error: {
        code: statusCode === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR',
        message: statusCode >= 500 ? 'An internal error occurred.' : error instanceof Error ? error.message : 'Request failed.',
      },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: { code: 'NOT_FOUND', message: 'Resource not found.' },
    });
  });

  await app.register(healthRoutes);
  await app.register(memberAuthRoutes);
  await app.register(adminAuthRoutes);
  await app.register(memberPortalRoutes);
  await app.register(memberFinanceRoutes);
  await app.register(adminOpsRoutes);
  await app.register(adminFinanceOpsRoutes);

  app.addHook('onClose', async () => {
    await stores.cache.close();
    await stores.queue.close();
  });

  return app;
}
