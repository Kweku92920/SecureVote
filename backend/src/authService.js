import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const ADMIN_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;

const EPHEMERAL_SECRET = randomBytes(32).toString("hex");
const getSessionSecret = () => String(process.env.SESSION_SECRET || "").trim() || EPHEMERAL_SECRET;

const toBase64Url = (input) => Buffer.from(input).toString("base64url");

const signPayload = (encodedPayload) =>
  createHmac("sha256", getSessionSecret()).update(encodedPayload).digest("base64url");

/**
 * Derive a deterministic SHA-256 hash of a token ID (jti) so raw token IDs are never stored in MongoDB.
 */
export const hashTokenId = (jti) =>
  createHash("sha256").update(String(jti || "")).digest("hex");

/**
 * Canonical account keys used for unique single-session locking in MongoDB.
 */
export const adminAccountKey = (id, { isEnvAdmin = false, username = "" } = {}) =>
  isEnvAdmin
    ? `env_admin:${String(username || "").trim().toLowerCase()}`
    : `admin:${String(id || "").trim()}`;

export const voterAccountKey = (id) => `voter:${String(id || "").trim()}`;

const signRawToken = (payload) => {
  const encoded = toBase64Url(JSON.stringify(payload));
  const signature = signPayload(encoded);
  return `${encoded}.${signature}`;
};

const verifyRawToken = (token) => {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  const expected = signPayload(encoded);
  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload || typeof payload !== "object") return null;
    if (typeof payload.exp !== "number" || Date.now() > payload.exp) return null;
    if (typeof payload.jti !== "string" || !payload.jti) return null;
    if (typeof payload.accountKey !== "string" || !payload.accountKey) return null;
    return payload;
  } catch {
    return null;
  }
};

/**
 * Create a signed session token for an authenticated admin user.
 * Returns { token, jti, tokenIdHash, accountKey, expiresAt, absoluteExpiresAt }.
 */
export const signSessionToken = ({ id = null, username, name, roleType, isEnvAdmin = false }) => {
  const jti = randomUUID();
  const accountKey = adminAccountKey(id, { isEnvAdmin, username });
  const now = Date.now();
  const absoluteExpiresAt = new Date(now + ADMIN_SESSION_TTL_MS);
  const idleExpiresAt = new Date(now + ADMIN_SESSION_IDLE_TTL_MS);

  const payload = {
    jti,
    accountKey,
    role: "admin",
    sub: id,
    username,
    name,
    roleType,
    isEnvAdmin: Boolean(isEnvAdmin),
    exp: absoluteExpiresAt.getTime(),
  };

  return {
    token: signRawToken(payload),
    jti,
    tokenIdHash: hashTokenId(jti),
    accountKey,
    expiresAt: idleExpiresAt,
    absoluteExpiresAt,
  };
};

/**
 * Verify a signed admin session token and return its decoded payload, or null if invalid/expired.
 */
export const verifySessionToken = (token) => {
  const payload = verifyRawToken(token);
  if (!payload) return null;
  if (payload.role && payload.role !== "admin") return null;
  if (!payload.username || !payload.roleType) return null;
  return payload;
};

/**
 * Create a signed session token for an authenticated voter.
 * Returns { token, jti, tokenIdHash, accountKey, expiresAt, absoluteExpiresAt }.
 */
export const signVoterSessionToken = ({ id, name, sessionTtlMs }) => {
  const jti = randomUUID();
  const accountKey = voterAccountKey(id);
  const ttl = Number.isFinite(sessionTtlMs) && sessionTtlMs > 0 ? sessionTtlMs : 15 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttl);

  const payload = {
    jti,
    accountKey,
    role: "voter",
    sub: String(id),
    name,
    exp: expiresAt.getTime(),
  };

  return {
    token: signRawToken(payload),
    jti,
    tokenIdHash: hashTokenId(jti),
    accountKey,
    expiresAt,
    absoluteExpiresAt: expiresAt,
  };
};

/**
 * Verify a signed voter session token and return its decoded payload, or null if invalid/expired.
 */
export const verifyVoterSessionToken = (token) => {
  const payload = verifyRawToken(token);
  if (!payload) return null;
  if (payload.role !== "voter" || !payload.sub) return null;
  return payload;
};

/**
 * Hash a plain-text password using scrypt with a random salt.
 * Returns a combined string: `salt:hash` (both hex-encoded).
 */
export const hashPassword = (password) => {
  const salt = randomBytes(16).toString("hex");
  const derivedKey = scryptSync(password, salt, 64);
  return `${salt}:${derivedKey.toString("hex")}`;
};

/**
 * Verify a plain-text password against a stored `salt:hash` string.
 */
export const verifyPassword = (password, stored) => {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derivedKey = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  const derivedBuf = derivedKey;
  if (keyBuf.length !== derivedBuf.length) return false;
  return timingSafeEqual(keyBuf, derivedBuf);
};

/**
 * Strip sensitive fields from an admin object before sending to client.
 */
export const sanitizeAdmin = (admin) => {
  if (!admin) return null;
  const { password, ...safe } = admin;
  return safe;
};
