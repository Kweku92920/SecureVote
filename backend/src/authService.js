import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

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
