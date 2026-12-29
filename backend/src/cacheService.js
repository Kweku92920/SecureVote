/**
 * Shared cache layer with optional Redis (via REDIS_URL) and automatic
 * circuit-breaker fallback to an in-memory Map when Redis is unconfigured
 * or temporarily unreachable.
 *
 * Uses non-blocking SCAN for prefix invalidation (never KEYS *).
 */

import Redis from "ioredis";

const DEFAULT_TTL_SECONDS = Math.max(1, Number(process.env.REDIS_CACHE_TTL_SECONDS || 20));
const REDIS_COOLDOWN_MS = 30_000;
const MEMORY_MAX_KEYS = 2_000;

const memoryCache = new Map();

let redisClient = null;
let redisInitAttempted = false;
let redisDownUntil = 0;

const getRedisClient = () => {
  const url = String(process.env.REDIS_URL || "").trim();
  if (!url) return null;
  if (Date.now() < redisDownUntil) return null;

  if (!redisInitAttempted) {
    redisInitAttempted = true;
    try {
      const client = new Redis(url, {
        lazyConnect: true,
        connectTimeout: 2_500,
        commandTimeout: 1_500,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: (times) => Math.min(times * 500, 10_000),
      });
      client.on("error", () => {
        redisDownUntil = Date.now() + REDIS_COOLDOWN_MS;
      });
      client.on("ready", () => {
        redisDownUntil = 0;
      });
      client.connect().catch(() => {
        redisDownUntil = Date.now() + REDIS_COOLDOWN_MS;
      });
      redisClient = client;
    } catch {
      redisDownUntil = Date.now() + REDIS_COOLDOWN_MS;
      redisClient = null;
    }
  }

  return redisClient;
};

const isRedisReady = () => {
  const client = getRedisClient();
  return Boolean(client && client.status === "ready" && Date.now() >= redisDownUntil);
};

const memoryGet = (key) => {
  const item = memoryCache.get(key);
  if (!item || item.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return item.value;
};

const memorySet = (key, value, ttl = DEFAULT_TTL_SECONDS) => {
  if (memoryCache.size >= MEMORY_MAX_KEYS) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey !== undefined) memoryCache.delete(firstKey);
  }
  memoryCache.set(key, { value, expiresAt: Date.now() + Math.max(1, ttl) * 1000 });
};

export const isSharedCacheEnabled = () => isRedisReady();

export const cacheGet = async (key) => {
  if (isRedisReady()) {
    try {
      const raw = await redisClient.get(key);
      if (raw !== null) {
        return JSON.parse(raw);
      }
      return null;
    } catch {
      redisDownUntil = Date.now() + REDIS_COOLDOWN_MS;
    }
  }
  return memoryGet(key);
};

export const cacheSet = async (key, value, ttl = DEFAULT_TTL_SECONDS) => {
  const safeTtl = Math.max(1, Math.round(Number(ttl) || DEFAULT_TTL_SECONDS));
  memorySet(key, value, safeTtl);

  if (isRedisReady()) {
    try {
      await redisClient.set(key, JSON.stringify(value), "EX", safeTtl);
    } catch {
      redisDownUntil = Date.now() + REDIS_COOLDOWN_MS;
    }
  }
};

export const cacheDelByPrefix = async (prefix) => {
  const cleanPrefix = String(prefix || "");
  for (const key of memoryCache.keys()) {
    if (key.startsWith(cleanPrefix)) memoryCache.delete(key);
  }

  if (isRedisReady() && cleanPrefix) {
    try {
      let cursor = "0";
      do {
        const [nextCursor, keys] = await redisClient.scan(
          cursor,
          "MATCH",
          `${cleanPrefix}*`,
          "COUNT",
          100
        );
        cursor = nextCursor;
        if (Array.isArray(keys) && keys.length > 0) {
          await redisClient.unlink(...keys).catch(() => redisClient.del(...keys));
        }
      } while (cursor !== "0");
    } catch {
      redisDownUntil = Date.now() + REDIS_COOLDOWN_MS;
    }
  }
};

export const cached = async (key, loader, ttl = DEFAULT_TTL_SECONDS) => {
  const existing = await cacheGet(key);
  if (existing !== null && existing !== undefined) return existing;
  const value = await loader();
  await cacheSet(key, value, ttl);
  return value;
};

export const closeCache = async () => {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
  }
};
