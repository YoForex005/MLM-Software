import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Loads `.env.local` (with `.env` fallback) in non-production environments
 * without overriding already-set process environment variables.
 * Works identically when executed from `src/*.ts` (tsx) or `dist/*.js` (Node ESM).
 */
export function loadDotEnv(): void {
  if (process.env.NODE_ENV === 'production') {
    return;
  }

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = Array.from(
    new Set([
      resolve(process.cwd(), '.env.local'),
      resolve(process.cwd(), '.env'),
      resolve(currentDir, '../../../.env.local'),
      resolve(currentDir, '../../../.env'),
      resolve(currentDir, '../.env.local'),
      resolve(currentDir, '../.env'),
    ]),
  );

  for (const filePath of candidates) {
    if (!existsSync(filePath)) {
      continue;
    }
    const content = readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }
      const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) {
        continue;
      }
      const key = line.slice(0, eqIdx).trim();
      if (!key || process.env[key] !== undefined) {
        continue;
      }
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
}

export function resolveMigratorDatabaseUrl(): string | undefined {
  const raw =
    process.env.DATABASE_MIGRATOR_URL ||
    process.env.MIGRATION_DATABASE_URL ||
    process.env.DATABASE_URL;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}
