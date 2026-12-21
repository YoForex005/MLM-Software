import { Redis } from 'ioredis';
import type { AppEnv } from '../config/env.js';

export interface KeyValueStore {
  mode: 'redis' | 'memory';
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  incrWindow(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

class MemoryStore implements KeyValueStore {
  public readonly mode = 'memory' as const;
  private readonly map = new Map<string, { value: string; expiresAt: number }>();

  private cleanupIfExpired(key: string): { value: string; expiresAt: number } | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return entry;
  }

  async get(key: string): Promise<string | null> {
    const entry = this.cleanupIfExpired(key);
    return entry ? entry.value : null;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.map.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.map.delete(key);
  }

  async incrWindow(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }> {
    const now = Date.now();
    const entry = this.cleanupIfExpired(key);
    if (!entry) {
      const expiresAt = now + windowSeconds * 1000;
      this.map.set(key, { value: '1', expiresAt });
      return { count: 1, ttlSeconds: windowSeconds };
    }
    const next = Number.parseInt(entry.value, 10) + 1;
    entry.value = String(next);
    return { count: next, ttlSeconds: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) };
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.map.clear();
  }
}

class RedisStore implements KeyValueStore {
  public readonly mode = 'redis' as const;

  constructor(private readonly client: Redis) {}

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, 'EX', Math.max(1, Math.ceil(ttlSeconds)));
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async incrWindow(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }> {
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, Math.max(1, Math.ceil(windowSeconds)));
    }
    const ttl = await this.client.ttl(key);
    return { count, ttlSeconds: ttl > 0 ? ttl : windowSeconds };
  }

  async ping(): Promise<boolean> {
    try {
      const pong = await this.client.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.client.quit().catch(() => {
      this.client.disconnect();
    });
  }
}

export interface StoreBundle {
  cache: KeyValueStore;
  queue: KeyValueStore;
  redisQueueUrl?: string;
}

export function createStores(cfg: AppEnv): StoreBundle {
  if (cfg.REDIS_MODE === 'memory') {
    const cache = new MemoryStore();
    const queue = new MemoryStore();
    return { cache, queue };
  }

  const queueUrl = cfg.REDIS_QUEUE_URL ?? cfg.REDIS_URL;
  const cacheUrl = cfg.REDIS_CACHE_URL ?? cfg.REDIS_URL ?? queueUrl;
  if (!queueUrl || !cacheUrl) {
    throw new Error('REDIS_URL or REDIS_QUEUE_URL is required when REDIS_MODE=redis');
  }

  const queueClient = new Redis(queueUrl, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
  });
  const cacheClient = new Redis(cacheUrl, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: false,
    lazyConnect: true,
  });

  return {
    queue: new RedisStore(queueClient),
    cache: new RedisStore(cacheClient),
    redisQueueUrl: queueUrl,
  };
}
