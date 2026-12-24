import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const EPHEMERAL_SECRET = randomBytes(32).toString("hex");
const getSessionSecret = () => String(process.env.SESSION_SECRET || "").trim() || EPHEMERAL_SECRET;

const toBase64Url = (input) => Buffer.from(input).toString("base64url");

const signPayload = (encodedPayload) =>
  createHmac("sha256", getSessionSecret()).update(encodedPayload).digest("base64url");

/**
 * Create a short-lived signed session token for an authenticated admin user.
 */
export const signSessionToken = ({ id = null, username, name, roleType, isEnvAdmin = false }) => {
  const payload = {
    sub: id,
    username,
    name,
    roleType,
    isEnvAdmin: Boolean(isEnvAdmin),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const signature = signPayload(encoded);
  return `${encoded}.${signature}`;
};

/**
 * Verify a signed session token and return its decoded payload, or null if invalid/expired.
 */
export const verifySessionToken = (token) => {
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
    if (!payload.username || !payload.roleType) return null;
    return payload;
  } catch {
    return null;
  }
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
