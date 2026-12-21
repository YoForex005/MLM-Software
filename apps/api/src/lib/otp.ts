import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { getPool, type PoolClient } from './db.js';
import type { AppEnv } from '../config/env.js';
import { sha256Hex } from './jwt.js';

export const OTP_MAX_ATTEMPTS = 5;
export const OTP_TTL_SECONDS = 10 * 60;

export type OtpPurpose =
  | 'migration_reset'
  | 'income_transfer'
  | 'payout_address_bind'
  | 'transaction_password_reset'
  | 'email_verify'
  | 'login_2fa';

export function generateSixDigitOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function computeHmacHex(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function computeOtpPayloadHash(parts: ReadonlyArray<string | number>): string {
  return sha256Hex(parts.map(String).join('|'));
}

export function computeOtpHmac(
  secret: string,
  userId: string,
  purpose: OtpPurpose,
  payloadHash: string,
  code: string,
): string {
  return computeHmacHex(secret, `${userId}:${purpose}:${payloadHash}:${code}`);
}

export async function issueOtpChallenge(
  client: PoolClient,
  cfg: AppEnv,
  logger: FastifyBaseLogger,
  input: {
    userId: string;
    purpose: OtpPurpose;
    destination: string;
    payloadHash: string;
    ttlSeconds?: number;
  },
): Promise<{ challengeId: string; expiresAt: Date }> {
  const challengeId = uuidv7();
  const rawOtp = generateSixDigitOtp();
  const codeHash = computeOtpHmac(cfg.OTP_HMAC_SECRET, input.userId, input.purpose, input.payloadHash, rawOtp);
  const destinationHash = computeHmacHex(cfg.OTP_HMAC_SECRET, input.destination.trim().toLowerCase());
  const ttl = input.ttlSeconds ?? OTP_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + ttl * 1000);

  await client.query(
    `UPDATE public.otp_challenges
     SET revoked_at = now()
     WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL AND revoked_at IS NULL`,
    [input.userId, input.purpose],
  );

  await client.query(
    `INSERT INTO public.otp_challenges (
      id, user_id, purpose, destination_hash, payload_hash, code_hash, attempts, expires_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`,
    [challengeId, input.userId, input.purpose, destinationHash, input.payloadHash, codeHash, expiresAt.toISOString()],
  );

  if (cfg.DEV_LOG_OTP) {
    logger.info(
      { devOtp: true, userId: input.userId, purpose: input.purpose, challengeId, code: rawOtp },
      'DEV OTP issued (never returned in HTTP response)',
    );
  }

  return { challengeId, expiresAt };
}

/**
 * Atomically increments attempts on the top-level pool (OUTSIDE any caller transaction)
 * BEFORE comparing HMAC digests in constant time, so failed guesses always commit and
 * enforce the 5-attempt lockout even when the caller rolls back via an AppError.
 */
export async function verifyAndConsumeOtpChallenge(
  client: PoolClient,
  cfg: AppEnv,
  input: {
    userId: string;
    purpose: OtpPurpose;
    payloadHash: string;
    code: string;
  },
): Promise<{ ok: true; challengeId: string } | { ok: false; reason: 'LOCKED_OR_EXPIRED' | 'INVALID' }> {
  const rowRes = await getPool().query<{
    id: string;
    code_hash: string;
    payload_hash: string;
    attempts: number;
  }>(
    `UPDATE public.otp_challenges
     SET attempts = attempts + 1
     WHERE id = (
       SELECT id FROM public.otp_challenges
       WHERE user_id = $1
         AND purpose = $2
         AND used_at IS NULL
         AND revoked_at IS NULL
         AND expires_at > now()
         AND attempts < $3
       ORDER BY created_at DESC
       LIMIT 1
     )
     RETURNING id, code_hash, payload_hash, attempts`,
    [input.userId, input.purpose, OTP_MAX_ATTEMPTS],
  );

  const row = rowRes.rows[0];
  if (!row) {
    return { ok: false, reason: 'LOCKED_OR_EXPIRED' };
  }

  const expectedPayloadMatch = safeEqualHex(row.payload_hash, input.payloadHash);
  const candidateHmac = computeOtpHmac(
    cfg.OTP_HMAC_SECRET,
    input.userId,
    input.purpose,
    input.payloadHash,
    input.code,
  );
  const hmacMatch = safeEqualHex(row.code_hash, candidateHmac);

  if (!expectedPayloadMatch || !hmacMatch) {
    return { ok: false, reason: 'INVALID' };
  }

  const consumed = await client.query<{ id: string }>(
    `UPDATE public.otp_challenges
     SET used_at = now()
     WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL
     RETURNING id`,
    [row.id],
  );
  if ((consumed.rowCount ?? 0) !== 1) {
    return { ok: false, reason: 'LOCKED_OR_EXPIRED' };
  }

  return { ok: true, challengeId: row.id };
}
