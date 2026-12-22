// MOCKED — in-memory cache, Redis removed for AI Studio runtime (data lost on container restart)
const ttlSeconds = Number(process.env.REDIS_CACHE_TTL_SECONDS || 20);
const memoryCache = new Map();

const memoryGet = (key) => {
  const item = memoryCache.get(key);
  if (!item || item.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return item.value;
};

const memorySet = (key, value, ttl = ttlSeconds) => {
  memoryCache.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
};

export const cacheGet = async (key) => memoryGet(key);

export const cacheSet = async (key, value, ttl = ttlSeconds) => {
  memorySet(key, value, ttl);
};

export const cacheDelByPrefix = async (prefix) => {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
};

export const cached = async (key, loader, ttl = ttlSeconds) => {
  const existing = await cacheGet(key);
  if (existing) return existing;
  const value = await loader();
  await cacheSet(key, value, ttl);
  return value;
};
