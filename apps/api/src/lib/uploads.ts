import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { v7 as uuidv7 } from 'uuid';
import type { AppEnv } from '../config/env.js';
import { decryptBuffer, encryptBuffer } from './crypto-vault.js';
import { AppError } from './errors.js';

export type DetectedFileKind = 'jpeg' | 'png' | 'webp' | 'pdf';

export function detectMagicFileKind(buf: Buffer): DetectedFileKind | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  // PDF: %PDF-
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  return null;
}

export async function sanitizeAndStoreManualSlip(
  cfg: AppEnv,
  raw: Buffer,
): Promise<{ objectKey: string; keyVersionNum: number; mimeType: string; byteSize: number }> {
  const maxBytes = 5 * 1024 * 1024;
  if (raw.length === 0 || raw.length > maxBytes) {
    throw new AppError(400, 'INVALID_FILE_SIZE', 'Payment slip must be between 1 byte and 5 MB.');
  }
  const kind = detectMagicFileKind(raw);
  if (!kind) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'Accepted formats: JPG, JPEG, PNG, WEBP, PDF.');
  }

  let safeBuffer: Buffer;
  let mimeType: string;
  let ext: string;

  if (kind === 'pdf') {
    safeBuffer = raw;
    mimeType = 'application/pdf';
    ext = 'pdf';
  } else {
    safeBuffer = await sharp(raw, { failOn: 'error', limitInputPixels: 25_000_000 })
      .rotate()
      .toFormat('webp', { quality: 88 })
      .toBuffer();
    mimeType = 'image/webp';
    ext = 'webp';
  }

  const { encrypted, keyVersionNum } = encryptBuffer(cfg, safeBuffer);
  const key = `slips/${uuidv7()}.${ext}.enc`;
  const dir = resolve(process.cwd(), cfg.UPLOAD_LOCAL_DIR, 'slips');
  await mkdir(dir, { recursive: true });
  await writeFile(join(resolve(process.cwd(), cfg.UPLOAD_LOCAL_DIR), key), encrypted);

  return { objectKey: key, keyVersionNum, mimeType, byteSize: safeBuffer.length };
}

export async function sanitizeAndStorePopupImage(
  cfg: AppEnv,
  raw: Buffer,
): Promise<{ objectKey: string; keyVersionNum: number; mimeType: string; byteSize: number }> {
  const maxBytes = 2 * 1024 * 1024;
  if (raw.length === 0 || raw.length > maxBytes) {
    throw new AppError(400, 'INVALID_FILE_SIZE', 'Popup image must be <= 2 MB.');
  }
  const kind = detectMagicFileKind(raw);
  if (!kind || kind === 'pdf') {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'Popup accepts JPG, PNG, or WEBP only.');
  }

  const safeBuffer = await sharp(raw, { failOn: 'error', limitInputPixels: 25_000_000 })
    .rotate()
    .resize(600, 450, { fit: 'cover', position: 'center' })
    .toFormat('webp', { quality: 88 })
    .toBuffer();

  const { encrypted, keyVersionNum } = encryptBuffer(cfg, safeBuffer);
  const key = `popups/${uuidv7()}.webp.enc`;
  const dir = resolve(process.cwd(), cfg.UPLOAD_LOCAL_DIR, 'popups');
  await mkdir(dir, { recursive: true });
  await writeFile(join(resolve(process.cwd(), cfg.UPLOAD_LOCAL_DIR), key), encrypted);

  return { objectKey: key, keyVersionNum, mimeType: 'image/webp', byteSize: safeBuffer.length };
}

export async function readDecryptedUpload(
  cfg: AppEnv,
  objectKey: string,
): Promise<{ buffer: Buffer; mimeType: string; isPdf: boolean }> {
  // Prevent path traversal strictly
  if (!/^(slips|popups|kyc)\/[a-zA-Z0-9._-]+$/.test(objectKey)) {
    throw new AppError(400, 'INVALID_OBJECT_KEY', 'Invalid attachment identifier.');
  }
  const fullPath = join(resolve(process.cwd(), cfg.UPLOAD_LOCAL_DIR), objectKey);
  const encrypted = await readFile(fullPath);
  const buffer = decryptBuffer(cfg, encrypted);
  const isPdf = objectKey.includes('.pdf');
  const mimeType = isPdf ? 'application/pdf' : 'image/webp';
  return { buffer, mimeType, isPdf };
}

export async function deleteStoredUpload(cfg: AppEnv, objectKey: string): Promise<void> {
  if (!/^(slips|popups|kyc)\/[a-zA-Z0-9._-]+$/.test(objectKey)) {
    return;
  }
  const fullPath = join(resolve(process.cwd(), cfg.UPLOAD_LOCAL_DIR), objectKey);
  try {
    await unlink(fullPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }
}
