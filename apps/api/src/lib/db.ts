import { Pool, type PoolClient } from 'pg';

export type { Pool, PoolClient };

let activePool: Pool | null = null;

export function initPool(databaseUrl: string, maxConnections = 15): Pool {
  if (activePool) {
    return activePool;
  }
  activePool = new Pool({
    connectionString: databaseUrl,
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
  });
  return activePool;
}

export function getPool(): Pool {
  if (!activePool) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('Database pool not initialized and DATABASE_URL is unset');
    }
    return initPool(url, Number(process.env.PG_POOL_MAX ?? 15));
  }
  return activePool;
}

export function setPoolForTest(pool: Pool): void {
  activePool = pool;
}

export async function closePool(): Promise<void> {
  if (!activePool) return;
  const p = activePool;
  activePool = null;
  await p.end();
}

export async function withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function currentUtcPeriodMonth(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function endOfUtcMonth(periodMonth: string): string {
  const [yStr = '2026', mStr = '01'] = periodMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(y, m, 0));
  return lastDay.toISOString().slice(0, 10);
}
