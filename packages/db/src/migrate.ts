import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadDotEnv, resolveMigratorDatabaseUrl } from './load-env.js';

const { Client } = pg;

const REQUIRED_TRIGGERS = [
  'trg_ledger_tx_no_mut',
  'trg_ledger_tx_no_trunc',
  'trg_ledger_entries_no_mut',
  'trg_ledger_entries_no_trunc',
  'trg_audit_logs_no_mut',
  'trg_audit_logs_no_trunc',
  'trg_ledger_tx_force_xid',
  'trg_ledger_entries_same_xact',
  'trg_ledger_tx_balanced',
  'trg_withdrawal_core_immutable',
] as const;

const REQUIRED_SECDEF_FUNCTIONS = ['ensure_member_wallet', 'post_ledger_tx'] as const;

async function runMigrate(): Promise<void> {
  loadDotEnv();
  const connectionString = resolveMigratorDatabaseUrl();
  if (!connectionString) {
    throw new Error(
      'DATABASE_MIGRATOR_URL (or MIGRATION_DATABASE_URL / DATABASE_URL in dev) is required.',
    );
  }

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const ddlPath = resolve(currentDir, '../sql/001_schema_and_hardened_ledger.sql');
  if (!existsSync(ddlPath)) {
    throw new Error(`Migration SQL file not found at ${ddlPath}`);
  }
  const ddlSql = await readFile(ddlPath, 'utf8');

  const client = new Client({
    connectionString,
    application_name: 'vantora-migrator',
    statement_timeout: 120_000,
  });

  await client.connect();
  let lockHeld = false;
  let inTx = false;

  try {
    console.log('[migrate] Acquiring migration advisory lock...');
    await client.query("SELECT pg_advisory_lock(hashtext('vantora:migrate'))");
    lockHeld = true;

    console.log(`[migrate] Executing ${ddlPath} inside transaction...`);
    await client.query('BEGIN');
    inTx = true;
    await client.query(ddlSql);
    await client.query('COMMIT');
    inTx = false;

    // Verify hardened triggers exist
    const trigRes = await client.query<{ tgname: string }>(
      `SELECT DISTINCT t.tgname
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND NOT t.tgisinternal`,
    );
    const presentTriggers = new Set(trigRes.rows.map((r) => r.tgname));
    const missingTriggers = REQUIRED_TRIGGERS.filter((t) => !presentTriggers.has(t));
    if (missingTriggers.length > 0) {
      throw new Error(`Missing required triggers after migration: ${missingTriggers.join(', ')}`);
    }

    // Verify SECURITY DEFINER functions exist
    const fnRes = await client.query<{ proname: string; prosecdef: boolean }>(
      `SELECT p.proname, p.prosecdef
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = ANY($1::text[])`,
      [REQUIRED_SECDEF_FUNCTIONS],
    );
    for (const fnName of REQUIRED_SECDEF_FUNCTIONS) {
      const fn = fnRes.rows.find((r) => r.proname === fnName);
      if (!fn || !fn.prosecdef) {
        throw new Error(`Function public.${fnName} missing or not SECURITY DEFINER`);
      }
    }

    // Verify least-privilege grants when vantora_app role exists
    const roleCheck = await client.query<{ exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_app') AS exists",
    );
    if (roleCheck.rows[0]?.exists) {
      const privRes = await client.query<{
        tbl: string;
        can_insert: boolean;
        can_update: boolean;
        can_delete: boolean;
        can_select: boolean;
      }>(
        `SELECT tbl,
                has_table_privilege('vantora_app', 'public.' || tbl, 'INSERT') AS can_insert,
                has_table_privilege('vantora_app', 'public.' || tbl, 'UPDATE') AS can_update,
                has_table_privilege('vantora_app', 'public.' || tbl, 'DELETE') AS can_delete,
                has_table_privilege('vantora_app', 'public.' || tbl, 'SELECT') AS can_select
         FROM unnest(ARRAY['ledger_accounts','ledger_transactions','ledger_entries','audit_logs']) AS tbl`,
      );
      for (const row of privRes.rows) {
        if (!row.can_select) {
          throw new Error(`vantora_app missing SELECT on public.${row.tbl}`);
        }
        if (row.tbl === 'audit_logs') {
          if (row.can_update || row.can_delete || !row.can_insert) {
            throw new Error(`Invalid privileges for vantora_app on audit_logs: ${JSON.stringify(row)}`);
          }
        } else if (row.can_insert || row.can_update || row.can_delete) {
          throw new Error(
            `Unsafe DML privileges for vantora_app on immutable public.${row.tbl}: ${JSON.stringify(row)}`,
          );
        }
      }

      const execRes = await client.query<{ can_wallet: boolean; can_post: boolean }>(
        `SELECT
           has_function_privilege('vantora_app', 'public.ensure_member_wallet(uuid,uuid,text,text)', 'EXECUTE') AS can_wallet,
           has_function_privilege('vantora_app', 'public.post_ledger_tx(uuid,text,text,text,text,text,text,uuid,uuid,uuid,text,uuid,jsonb,jsonb)', 'EXECUTE') AS can_post`,
      );
      if (!execRes.rows[0]?.can_wallet || !execRes.rows[0]?.can_post) {
        throw new Error('vantora_app missing EXECUTE on ensure_member_wallet or post_ledger_tx');
      }
      console.log('[migrate] Verified least-privilege grants for vantora_app.');
    } else {
      console.log('[migrate] Role vantora_app not found (single-role dev DB); grant verification skipped.');
    }

    console.log(
      `[migrate] Migration complete. Verified ${REQUIRED_TRIGGERS.length} triggers and ${REQUIRED_SECDEF_FUNCTIONS.length} SECURITY DEFINER functions.`,
    );
  } catch (err) {
    if (inTx) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw err;
  } finally {
    if (lockHeld) {
      await client.query("SELECT pg_advisory_unlock(hashtext('vantora:migrate'))").catch(() => undefined);
    }
    await client.end();
  }
}

runMigrate().catch((err: unknown) => {
  console.error('[migrate] FAILED:', err);
  process.exitCode = 1;
});
