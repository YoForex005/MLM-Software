import { env } from './config/env.js';
import { closePool, initPool } from './lib/db.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  initPool(env.DATABASE_URL, env.PG_POOL_MAX);
  const app = await buildApp({ env });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down Vantora API gracefully...');
    try {
      await app.close();
      await closePool();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.HOST, port: env.PORT });
  app.log.info(
    {
      host: env.HOST,
      port: env.PORT,
      redisMode: env.REDIS_MODE,
      cookieSecure: env.COOKIE_SECURE,
      adminDomain: env.ADMIN_DOMAIN,
    },
    'Vantora API listening',
  );
}

main().catch((err) => {
  console.error('Fatal API startup error:', err);
  process.exit(1);
});
