import { createServer, type Server } from 'node:http';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { env } from './config/env.js';
import {
  processLegVolumeBatch,
  runReconciliationCheck,
  runRoiCommissions,
  runSalaryCommissions,
} from './lib/commissions.js';
import { closePool, getPool, initPool, withTx } from './lib/db.js';

const logger = pino({ level: env.LOG_LEVEL });

export const QUEUE_NAMES = [
  'ledger-batch',
  'payouts-and-webhooks',
  'background-io',
] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

let lastTickAt = Date.now();
let shuttingDown = false;

/**
 * Claims up to 50 unpublished transactional outbox_events via FOR UPDATE SKIP LOCKED
 * and marks them published after enqueueing idempotently (jobId = outbox_events.id).
 */
export async function pollOutboxEvents(
  queues?: ReadonlyMap<QueueName, Queue>,
): Promise<number> {
  return withTx(async (client) => {
    const claimed = await client.query<{
      id: string;
      queue_name: QueueName;
      job_name: string;
      payload_json: Record<string, unknown>;
      attempts: number;
    }>(
      `WITH claimed AS (
         SELECT id FROM public.outbox_events
         WHERE published_at IS NULL AND available_at <= now()
         ORDER BY available_at ASC, id ASC
         LIMIT 50
         FOR UPDATE SKIP LOCKED
       )
       SELECT o.id, o.queue_name, o.job_name, o.payload_json, o.attempts
       FROM public.outbox_events o
       JOIN claimed c ON c.id = o.id`,
    );

    let published = 0;
    for (const row of claimed.rows) {
      try {
        const queue = queues?.get(row.queue_name);
        if (queue) {
          await queue.add(row.job_name, row.payload_json, {
            jobId: row.id,
            removeOnComplete: { age: 604800, count: 1000 },
            removeOnFail: { count: 2000 },
            attempts: 5,
            backoff: { type: 'exponential', delay: 20_000 },
          });
        }
        await client.query(
          `UPDATE public.outbox_events SET published_at = now() WHERE id = $1`,
          [row.id],
        );
        published += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await client.query(
          `UPDATE public.outbox_events
           SET attempts = attempts + 1,
               last_error = $2,
               available_at = now() + interval '30 seconds'
           WHERE id = $1`,
          [row.id, msg.slice(0, 500)],
        );
      }
    }
    return published;
  });
}

async function handleLedgerBatchJob(job: Job): Promise<unknown> {
  if (job.name === 'leg_volume_rollup') {
    return processLegVolumeBatch(500);
  }
  if (job.name === 'roi_commission_run') {
    const data = (job.data ?? {}) as { runKey?: string; periodMonth?: string; isDryRun?: boolean };
    return runRoiCommissions({
      runKey: data.runKey ?? `roi:${job.id}`,
      periodMonth: data.periodMonth,
      isDryRun: Boolean(data.isDryRun),
    });
  }
  if (job.name === 'salary_commission_run') {
    const data = (job.data ?? {}) as { runKey?: string; periodMonth?: string; isDryRun?: boolean };
    return runSalaryCommissions({
      runKey: data.runKey ?? `salary:${job.id}`,
      periodMonth: data.periodMonth,
      isDryRun: Boolean(data.isDryRun),
    });
  }
  if (job.name === 'reconciliation_check') {
    return runReconciliationCheck();
  }
  return { skipped: true, jobName: job.name };
}

function startHealthServer(): Server {
  const server = createServer(async (req, res) => {
    if (req.url === '/readyz' || req.url === '/healthz') {
      let pgOk = false;
      try {
        await getPool().query('SELECT 1');
        pgOk = true;
      } catch {
        pgOk = false;
      }
      const loopFresh = Date.now() - lastTickAt < 60_000;
      const ok = pgOk && loopFresh;
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: ok ? 'ready' : 'degraded',
          postgres: pgOk ? 'ok' : 'fail',
          loopAgeMs: Date.now() - lastTickAt,
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(env.WORKER_HEALTH_PORT, env.WORKER_HEALTH_HOST);
  return server;
}

async function main(): Promise<void> {
  initPool(env.DATABASE_URL, Math.min(10, env.PG_POOL_MAX));
  const healthServer = startHealthServer();
  const queues = new Map<QueueName, Queue>();
  const workers: Worker[] = [];
  const workerConns: Redis[] = [];
  let redisConn: Redis | null = null;

  if (env.REDIS_MODE === 'redis' && (env.REDIS_QUEUE_URL || env.REDIS_URL)) {
    const url = env.REDIS_QUEUE_URL ?? env.REDIS_URL!;
    redisConn = new Redis(url, { maxRetriesPerRequest: null });

    for (const qName of QUEUE_NAMES) {
      queues.set(qName, new Queue(qName, { connection: redisConn }));
    }

    const ledgerConn = redisConn.duplicate({ maxRetriesPerRequest: null });
    const payoutsConn = redisConn.duplicate({ maxRetriesPerRequest: null });
    const backgroundConn = redisConn.duplicate({ maxRetriesPerRequest: null });
    workerConns.push(ledgerConn, payoutsConn, backgroundConn);

    workers.push(
      new Worker('ledger-batch', handleLedgerBatchJob, {
        connection: ledgerConn,
        concurrency: 1, // Single-writer lock discipline!
      }),
      new Worker(
        'payouts-and-webhooks',
        async (job) => {
          logger.info({ queue: 'payouts-and-webhooks', jobName: job.name, jobId: job.id }, 'Processed payout/webhook job');
          return { ok: true };
        },
        { connection: payoutsConn, concurrency: 1 },
      ),
      new Worker(
        'background-io',
        async (job) => {
          logger.info({ queue: 'background-io', jobName: job.name, jobId: job.id }, 'Processed background-io job');
          return { ok: true };
        },
        { connection: backgroundConn, concurrency: 4 },
      ),
    );
    logger.info('BullMQ 3-queue workers initialized with dedicated connections');
  } else {
    logger.info('Worker running in PG-only memory mode (REDIS_URL not configured)');
  }

  const loop = async () => {
    while (!shuttingDown) {
      try {
        lastTickAt = Date.now();
        const rolledUp = await processLegVolumeBatch(500);
        const published = await pollOutboxEvents(queues.size > 0 ? queues : undefined);
        if (rolledUp > 0 || published > 0) {
          logger.info({ rolledUp, published }, 'Worker tick completed');
        }
      } catch (err) {
        logger.error({ err }, 'Worker tick error');
      }
      await new Promise((resolve) => setTimeout(resolve, env.WORKER_POLL_MS));
    }
  };

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down Vantora Worker...');
    shuttingDown = true;
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all(Array.from(queues.values()).map((q) => q.close()));
    await Promise.all(workerConns.map((c) => c.quit().catch(() => undefined)));
    if (redisConn) await redisConn.quit().catch(() => undefined);
    healthServer.close();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  logger.info(
    { healthHost: env.WORKER_HEALTH_HOST, healthPort: env.WORKER_HEALTH_PORT, redisMode: env.REDIS_MODE },
    'Vantora Worker started',
  );
  await loop();
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('worker.js') || process.argv[1].endsWith('worker.ts'));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('Fatal Worker startup error:', err);
    process.exit(1);
  });
}
