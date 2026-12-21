import { defineConfig } from 'drizzle-kit';

const connectionUrl =
  process.env.DATABASE_MIGRATOR_URL ??
  process.env.DATABASE_URL ??
  'postgres://vantora_migrator:dev_migrator_pass@127.0.0.1:5432/vantora';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  strict: true,
  verbose: true,
  dbCredentials: {
    url: connectionUrl,
  },
});
