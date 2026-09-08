import { createClient } from "redis";

const ttlSeconds = Number(process.env.REDIS_CACHE_TTL_SECONDS || 20);
let clientPromise = null;
const memoryCache = new Map();

const getClient = async () => {
  if (!process.env.REDIS_URL) return null;
  if (!clientPromise) {
    const client = createClient({ url: process.env.REDIS_URL });
    client.on("error", (error) => console.error("[redis]", error.message));
    clientPromise = client.connect().then(() => client).catch((error) => {
      console.error("[redis]", error.message);
      clientPromise = null;
      return null;
    });
  }
  return clientPromise;
};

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

export const cacheGet = async (key) => {
  const client = await getClient();
  if (client) {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  }
  return memoryGet(key);
};

export const cacheSet = async (key, value, ttl = ttlSeconds) => {
  const client = await getClient();
  if (client) {
    await client.set(key, JSON.stringify(value), { EX: ttl });
    return;
  }
  memorySet(key, value, ttl);
};

export const cacheDelByPrefix = async (prefix) => {
  const client = await getClient();
  if (client) {
    for await (const key of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
      await client.del(key);
    }
    return;
  }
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

