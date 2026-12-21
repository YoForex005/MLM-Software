import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Loads `.env.local` (and `.env` fallback) in non-production environments without
 * overriding already-set process environment variables.
 */
function loadDotEnvIfDev(): void {
  if (process.env.NODE_ENV === 'production') {
    return;
  }
  const candidates = [
    resolve(process.cwd(), '.env.local'),
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env.local'),
    resolve(process.cwd(), '../../.env'),
  ];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) {
      continue;
    }
    const content = readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) {
        continue;
      }
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) {
        continue;
      }
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

loadDotEnvIfDev();

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WORKER_HEALTH_HOST: z.string().default('0.0.0.0'),
    WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    DATABASE_URL: z
      .string()
      .min(1)
      .default('postgresql://vantora_app:vantora_dev_pass@127.0.0.1:5432/vantora'),
    PG_POOL_MAX: z.coerce.number().int().min(1).max(50).default(15),

    REDIS_MODE: z.enum(['redis', 'memory']).optional(),
    REDIS_URL: z.string().optional(),
    REDIS_QUEUE_URL: z.string().optional(),
    REDIS_CACHE_URL: z.string().optional(),

    APP_DOMAIN: z.string().default('localhost:3000'),
    ADMIN_DOMAIN: z.string().default('ops.localhost:3000'),
    PORTAL_PUBLIC_ORIGIN: z.string().default('http://localhost:3000'),
    ADMIN_PUBLIC_ORIGIN: z.string().default('http://ops.localhost:3000'),
    ALLOWED_ORIGINS: z.string().default(''),
    TRUSTED_PROXY_CIDRS: z.string().default('127.0.0.1,::1'),
    ENFORCE_ADMIN_HOST: booleanFromEnv.default(true),
    ALLOW_LOCAL_OPS_PATH: booleanFromEnv.optional(),

    COOKIE_SECURE: booleanFromEnv.optional(),

    MEMBER_JWT_SECRET: z
      .string()
      .min(32)
      .default('dev-member-jwt-secret-key-min-32-chars-change-in-prod-01'),
    ADMIN_JWT_SECRET: z
      .string()
      .min(32)
      .default('dev-admin-jwt-secret-key-min-32-chars-change-in-prod-02'),
    IMPERSONATION_JWT_SECRET: z
      .string()
      .min(32)
      .default('dev-impersonation-jwt-secret-min-32-chars-change-prod-03'),
    JWT_KID: z.string().min(1).default('v1'),

    OTP_HMAC_SECRET: z
      .string()
      .min(32)
      .default('dev-otp-hmac-pepper-secret-min-32-chars-change-in-prod-04'),
    DATA_ENCRYPTION_KEY: z
      .string()
      .min(32)
      .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
    DATA_KEY_VERSION: z.string().min(1).default('v1'),

    ARGON2_LOGIN_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    ARGON2_TXN_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),

    BSC_CHAIN_ID: z.coerce.number().int().default(56),
    BSC_USDT_CONTRACT: z
      .string()
      .regex(/^0x[a-fA-F0-9]{40}$/)
      .default('0x55d398326f99059fF775485246999027B3197955'),
    BSC_XPUB: z.string().optional(),
    BSC_RPC_PRIMARY_URL: z.string().optional(),
    BSC_RPC_SECONDARY_URL: z.string().optional(),

    UPLOAD_LOCAL_DIR: z.string().default('.local-uploads'),
    DEV_LOG_OTP: booleanFromEnv.optional(),
    ENFORCE_ADMIN_TOTP: booleanFromEnv.optional(),
    ALLOW_DEV_IMMEDIATE_CREDIT: booleanFromEnv.optional(),
    ENABLE_WORKER_LOOPS: booleanFromEnv.default(true),
    WORKER_POLL_MS: z.coerce.number().int().min(250).max(60000).default(1000),
  })
  .superRefine((cfg, ctx) => {
    const cookieSecure = cfg.COOKIE_SECURE ?? cfg.NODE_ENV === 'production';
    if (cfg.NODE_ENV === 'production') {
      if (!cookieSecure) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: 'COOKIE_SECURE must be true when NODE_ENV=production',
        });
      }
      if (cfg.ENFORCE_ADMIN_TOTP === false) {
        ctx.addIssue({
          code: 'custom',
          path: ['ENFORCE_ADMIN_TOTP'],
          message: 'ENFORCE_ADMIN_TOTP must be true when NODE_ENV=production',
        });
      }
      if (!cfg.ENFORCE_ADMIN_HOST) {
        ctx.addIssue({
          code: 'custom',
          path: ['ENFORCE_ADMIN_HOST'],
          message: 'ENFORCE_ADMIN_HOST must be true when NODE_ENV=production',
        });
      }
      if (cfg.DEV_LOG_OTP === true) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEV_LOG_OTP'],
          message: 'DEV_LOG_OTP must be false when NODE_ENV=production',
        });
      }
      if (cfg.ALLOW_DEV_IMMEDIATE_CREDIT === true) {
        ctx.addIssue({
          code: 'custom',
          path: ['ALLOW_DEV_IMMEDIATE_CREDIT'],
          message: 'ALLOW_DEV_IMMEDIATE_CREDIT must be false when NODE_ENV=production',
        });
      }
      if (cfg.ALLOW_LOCAL_OPS_PATH === true) {
        ctx.addIssue({
          code: 'custom',
          path: ['ALLOW_LOCAL_OPS_PATH'],
          message: 'ALLOW_LOCAL_OPS_PATH must be false when NODE_ENV=production',
        });
      }
      if (cfg.REDIS_MODE === 'memory') {
        ctx.addIssue({
          code: 'custom',
          path: ['REDIS_MODE'],
          message: "REDIS_MODE must be 'redis' when NODE_ENV=production",
        });
      }
      if (!cfg.REDIS_URL && !cfg.REDIS_QUEUE_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['REDIS_URL'],
          message: 'REDIS_URL (or REDIS_QUEUE_URL) is required when NODE_ENV=production',
        });
      }
      for (const [field, rawDomain] of [
        ['APP_DOMAIN', cfg.APP_DOMAIN],
        ['ADMIN_DOMAIN', cfg.ADMIN_DOMAIN],
      ] as const) {
        const domain = rawDomain.trim().toLowerCase();
        const endBracket = domain.startsWith('[') ? domain.indexOf(']') : -1;
        const bareHost = domain.startsWith('[')
          ? (endBracket === -1 ? domain : domain.slice(0, endBracket + 1))
          : (domain.split(':')[0] ?? '');
        if (!domain || domain.includes('://') || domain.includes('/')) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} must be a non-empty bare hostname (no scheme or path) when NODE_ENV=production`,
          });
        } else if (
          bareHost === 'localhost' ||
          bareHost === '127.0.0.1' ||
          bareHost === '::1' ||
          bareHost === '[::1]' ||
          bareHost.endsWith('.localhost')
        ) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} cannot be localhost or 127.0.0.1 when NODE_ENV=production`,
          });
        }
      }
      for (const [field, rawOrigin] of [
        ['PORTAL_PUBLIC_ORIGIN', cfg.PORTAL_PUBLIC_ORIGIN],
        ['ADMIN_PUBLIC_ORIGIN', cfg.ADMIN_PUBLIC_ORIGIN],
      ] as const) {
        if (!rawOrigin.trim().toLowerCase().startsWith('https://')) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} must start with https:// when NODE_ENV=production`,
          });
          continue;
        }
        try {
          const parsedUrl = new URL(rawOrigin);
          if (parsedUrl.protocol !== 'https:') {
            ctx.addIssue({
              code: 'custom',
              path: [field],
              message: `${field} must use https:// when NODE_ENV=production`,
            });
          }
          const host = parsedUrl.hostname.toLowerCase();
          if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
            ctx.addIssue({
              code: 'custom',
              path: [field],
              message: `${field} cannot point to localhost or 127.0.0.1 when NODE_ENV=production`,
            });
          }
        } catch {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} must be a valid URL`,
          });
        }
      }
      if (
        cfg.MEMBER_JWT_SECRET.startsWith('dev-') ||
        cfg.ADMIN_JWT_SECRET.startsWith('dev-') ||
        cfg.IMPERSONATION_JWT_SECRET.startsWith('dev-') ||
        cfg.OTP_HMAC_SECRET.startsWith('dev-') ||
        cfg.DATA_ENCRYPTION_KEY.startsWith('0123456789abcdef0123456789abcdef')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['NODE_ENV'],
          message: 'Default development secrets are forbidden when NODE_ENV=production',
        });
      }
    }
    if (
      cfg.MEMBER_JWT_SECRET === cfg.ADMIN_JWT_SECRET ||
      cfg.MEMBER_JWT_SECRET === cfg.IMPERSONATION_JWT_SECRET ||
      cfg.ADMIN_JWT_SECRET === cfg.IMPERSONATION_JWT_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MEMBER_JWT_SECRET'],
        message: 'MEMBER_JWT_SECRET, ADMIN_JWT_SECRET, and IMPERSONATION_JWT_SECRET must be distinct',
      });
    }
  });

export type RawEnv = z.infer<typeof envSchema>;

export interface AppEnv extends Omit<RawEnv, 'COOKIE_SECURE' | 'REDIS_MODE' | 'DEV_LOG_OTP' | 'ENFORCE_ADMIN_TOTP' | 'ALLOW_DEV_IMMEDIATE_CREDIT' | 'ALLOW_LOCAL_OPS_PATH'> {
  COOKIE_SECURE: boolean;
  REDIS_MODE: 'redis' | 'memory';
  DEV_LOG_OTP: boolean;
  ENFORCE_ADMIN_TOTP: boolean;
  ALLOW_DEV_IMMEDIATE_CREDIT: boolean;
  ALLOW_LOCAL_OPS_PATH: boolean;
  allowedOrigins: string[];
  trustedProxies: string[];
}

export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = envSchema.parse(source);
  const cookieSecure = parsed.COOKIE_SECURE ?? parsed.NODE_ENV === 'production';
  const hasRedis = Boolean(parsed.REDIS_URL || parsed.REDIS_QUEUE_URL);
  const redisMode: 'redis' | 'memory' =
    parsed.REDIS_MODE ?? (parsed.NODE_ENV === 'production' || hasRedis ? 'redis' : 'memory');

  const extraOrigins = parsed.ALLOWED_ORIGINS
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const defaultDevOrigins =
    parsed.NODE_ENV === 'production'
      ? []
      : [
          'http://localhost:3000',
          'http://127.0.0.1:3000',
          'http://ops.localhost:3000',
          'http://localhost:4000',
          'http://ops.localhost:4000',
        ];

  const allowedOrigins = Array.from(
    new Set([parsed.PORTAL_PUBLIC_ORIGIN, parsed.ADMIN_PUBLIC_ORIGIN, ...defaultDevOrigins, ...extraOrigins]),
  );

  const trustedProxies = parsed.TRUSTED_PROXY_CIDRS
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    ...parsed,
    COOKIE_SECURE: cookieSecure,
    REDIS_MODE: redisMode,
    DEV_LOG_OTP: parsed.NODE_ENV === 'production' ? false : (parsed.DEV_LOG_OTP ?? true),
    ENFORCE_ADMIN_TOTP: parsed.NODE_ENV === 'production' ? true : (parsed.ENFORCE_ADMIN_TOTP ?? true),
    ALLOW_DEV_IMMEDIATE_CREDIT:
      parsed.NODE_ENV === 'production' ? false : (parsed.ALLOW_DEV_IMMEDIATE_CREDIT ?? true),
    ALLOW_LOCAL_OPS_PATH:
      parsed.NODE_ENV === 'production' ? false : (parsed.ALLOW_LOCAL_OPS_PATH ?? false),
    allowedOrigins,
    trustedProxies,
  };
}

export const env: AppEnv = parseEnv(process.env);
