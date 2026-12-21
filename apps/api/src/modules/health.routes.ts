import type { FastifyInstance } from 'fastify';
import { getPool } from '../lib/db.js';
import { getArgon2SemaphoreStats } from '../lib/argon2.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/healthz', async () => ({
    status: 'ok',
    service: 'vantora-api',
    timestamp: new Date().toISOString(),
  }));

  /**
   * Checks PG SELECT 1 + Redis ping (if configured) ONLY.
   * Never checks worker heartbeat to prevent startup/deploy deadlocks.
   */
  app.get('/readyz', async (_request, reply) => {
    let pgOk = false;
    try {
      const pool = getPool();
      await pool.query('SELECT 1');
      pgOk = true;
    } catch {
      pgOk = false;
    }

    const [cacheOk, queueOk] = await Promise.all([
      app.stores.cache.ping(),
      app.stores.queue.ping(),
    ]);

    const ready = pgOk && cacheOk && queueOk;
    return reply.code(ready ? 200 : 503).send({
      status: ready ? 'ready' : 'degraded',
      checks: {
        postgres: pgOk ? 'ok' : 'fail',
        redisCache: app.stores.cache.mode === 'memory' ? 'memory' : cacheOk ? 'ok' : 'fail',
        redisQueue: app.stores.queue.mode === 'memory' ? 'memory' : queueOk ? 'ok' : 'fail',
      },
      semaphores: getArgon2SemaphoreStats(),
      timestamp: new Date().toISOString(),
    });
  });
}
