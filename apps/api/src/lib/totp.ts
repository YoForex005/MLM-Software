import { Secret, TOTP } from 'otpauth';
import type { PoolClient } from './db.js';
import type { AppEnv } from '../config/env.js';
import { decryptSecret } from './crypto-vault.js';

export function verifyTotpAndComputeStep(base32Secret: string, rawCode: string, label: string): number | null {
  const token = rawCode.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(token)) return null;
  const totp = new TOTP({
    issuer: 'Vantora Ops',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(base32Secret),
  });
  const delta = totp.validate({ token, window: 1 });
  if (delta === null) return null;
  return Math.floor(Date.now() / 30_000) + delta;
}

/**
 * Verifies an Admin TOTP code against the encrypted DB secret and enforces
 * atomic replay protection via `last_used_totp_step`.
 */
export async function verifyAdminTotpWithReplayGuard(
  client: PoolClient,
  cfg: AppEnv,
  admin: { id: string; email: string; totp_secret_enc: string },
  rawCode: string,
): Promise<boolean> {
  if (!cfg.ENFORCE_ADMIN_TOTP && rawCode === '000000') {
    return true;
  }

  let base32Secret: string;
  try {
    if (cfg.NODE_ENV !== 'production' && admin.totp_secret_enc.startsWith('dev-plain:')) {
      base32Secret = admin.totp_secret_enc.slice('dev-plain:'.length);
    } else if (admin.totp_secret_enc.includes(':')) {
      base32Secret = decryptSecret(cfg, admin.totp_secret_enc);
    } else {
      base32Secret = admin.totp_secret_enc;
    }
  } catch {
    return false;
  }

  const step = verifyTotpAndComputeStep(base32Secret, rawCode, admin.email);
  if (step === null) return false;

  const upd = await client.query<{ id: string }>(
    `UPDATE public.admin_users
     SET last_used_totp_step = $2, updated_at = now()
     WHERE id = $1 AND COALESCE(last_used_totp_step, -1) < $2
     RETURNING id`,
    [admin.id, step],
  );
  return (upd.rowCount ?? 0) === 1;
}
