import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { AppEnv } from '../config/env.js';

function deriveKey(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return createHash('sha256').update(rawKey, 'utf8').digest();
}

export interface EncryptedEnvelope {
  ciphertext: string;
  keyVersion: string;
  keyVersionNum: number;
}

function parseKeyVersionNum(version: string): number {
  const num = Number.parseInt(version.replace(/^v/i, ''), 10);
  return Number.isFinite(num) && num >= 1 ? num : 1;
}

/**
 * Encrypts sensitive fields (totp_secret_enc, destination_enc) with AES-256-GCM.
 * Format: `<keyVersion>:<iv_b64url>:<tag_b64url>:<ct_b64url>`.
 */
export function encryptSecret(cfg: AppEnv, plaintext: string): EncryptedEnvelope {
  const key = deriveKey(cfg.DATA_ENCRYPTION_KEY);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const keyVersion = cfg.DATA_KEY_VERSION;
  return {
    ciphertext: `${keyVersion}:${iv.toString('base64url')}:${tag.toString('base64url')}:${ct.toString('base64url')}`,
    keyVersion,
    keyVersionNum: parseKeyVersionNum(keyVersion),
  };
}

export function decryptSecret(cfg: AppEnv, envelope: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted envelope');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  if (!ivB64 || !tagB64 || !ctB64) {
    throw new Error('Incomplete encrypted envelope');
  }
  const key = deriveKey(cfg.DATA_ENCRYPTION_KEY);
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ct = Buffer.from(ctB64, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export function encryptBuffer(
  cfg: AppEnv,
  buf: Buffer,
): { encrypted: Buffer; keyVersion: string; keyVersionNum: number } {
  const key = deriveKey(cfg.DATA_ENCRYPTION_KEY);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(buf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: Buffer.concat([iv, tag, ct]),
    keyVersion: cfg.DATA_KEY_VERSION,
    keyVersionNum: parseKeyVersionNum(cfg.DATA_KEY_VERSION),
  };
}

export function decryptBuffer(cfg: AppEnv, encrypted: Buffer): Buffer {
  if (encrypted.length < 28) {
    throw new Error('Malformed encrypted blob');
  }
  const key = deriveKey(cfg.DATA_ENCRYPTION_KEY);
  const iv = encrypted.subarray(0, 12);
  const tag = encrypted.subarray(12, 28);
  const ct = encrypted.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}
