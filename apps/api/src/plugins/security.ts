import fp from 'fastify-plugin';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppEnv } from '../config/env.js';
import type { StoreBundle } from '../lib/store.js';

declare module 'fastify' {
  interface FastifyInstance {
    appEnv: AppEnv;
    stores: StoreBundle;
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_EXEMPT_PREFIXES = ['/api/v1/webhooks/', '/healthz', '/readyz'];

function isOriginAllowed(origin: string, allowedOrigins: readonly string[]): boolean {
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowedOrigins.some((a) => a.trim().replace(/\/+$/, '') === normalized);
}

/**
 * Registers security middleware: Helmet, CORS, Cookies, Multipart (5 MB default),
 * Rate Limit, and fail-closed Origin/Sec-Fetch-Site CSRF protection on cookie mutations.
 */
export const securityPlugin = fp(
  async function securityPluginInner(
    app: FastifyInstance,
    opts: { env: AppEnv; stores: StoreBundle },
  ) {
    app.decorate('appEnv', opts.env);
    app.decorate('stores', opts.stores);

    await app.register(helmet, {
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: opts.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    });

    await app.register(cors, {
      credentials: true,
      origin(origin, cb) {
        if (!origin) {
          cb(null, true);
          return;
        }
        if (isOriginAllowed(origin, opts.env.allowedOrigins)) {
          cb(null, true);
          return;
        }
        cb(new Error('Origin not allowed by CORS'), false);
      },
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key', 'X-CSRF-Check'],
    });

    await app.register(cookie, {
      parseOptions: {
        httpOnly: true,
        secure: opts.env.COOKIE_SECURE,
        path: '/',
      },
    });

    await app.register(multipart, {
      limits: {
        fileSize: 5 * 1024 * 1024, // 5 MB strict default app cap
        files: 1,
        fields: 10,
      },
    });

    await app.register(rateLimit, {
      global: true,
      max: opts.env.NODE_ENV === 'production' ? 240 : 1000,
      timeWindow: '1 minute',
      keyGenerator: (req) => req.ip,
      allowList: (req) => req.url === '/healthz' || req.url === '/readyz',
    });

    // Fail-closed CSRF Origin / Sec-Fetch-Site check on cookie-authenticated mutations
    app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
      if (!MUTATING_METHODS.has(request.method)) return;
      const path = request.url.split('?')[0] ?? request.url;
      if (CSRF_EXEMPT_PREFIXES.some((p) => path.startsWith(p))) return;

      const hasCookieHeader = Boolean(request.headers.cookie);
      if (!hasCookieHeader) return;

      const originHeader = request.headers.origin;
      const secFetchSite = request.headers['sec-fetch-site'];

      if (typeof originHeader === 'string' && originHeader.length > 0) {
        if (!isOriginAllowed(originHeader, opts.env.allowedOrigins)) {
          return reply.code(403).send({
            error: { code: 'CSRF_ORIGIN_REJECTED', message: 'Cross-origin request rejected.' },
          });
        }
        return;
      }

      if (typeof secFetchSite === 'string' && secFetchSite.length > 0) {
        if (secFetchSite === 'same-origin') {
          return;
        }
        return reply.code(403).send({
          error: { code: 'CSRF_FETCH_SITE_REJECTED', message: 'Cross-site request rejected.' },
        });
      }

      // Neither Origin nor Sec-Fetch-Site present with cookies -> fail closed!
      return reply.code(403).send({
        error: { code: 'CSRF_MISSING_HEADERS', message: 'Missing Origin or Sec-Fetch-Site header.' },
      });
    });
  },
  { name: 'vantora-security' },
);
