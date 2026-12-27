import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const SESSION_COOKIE_NAME = "sv_admin_session";

/**
 * Hash a raw opaque session token with SHA-256 before storing or querying in MongoDB.
 */
export const hashSessionToken = (token) => {
  if (!token || typeof token !== "string") return "";
  return createHash("sha256").update(token).digest("hex");
};

/**
 * Determine whether the incoming request arrived over HTTPS (directly or via proxy).
 */
export const isHttpsRequest = (req) => {
  const forwardedProto = String(req?.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;
  if (forwardedProto === "http") return false;
  if (req?.secure) return true;
  const origin = String(req?.headers?.origin || "").trim().toLowerCase();
  if (origin.startsWith("https://")) return true;
  if (origin.startsWith("http://")) return false;
  const referer = String(req?.headers?.referer || "").trim().toLowerCase();
  if (referer.startsWith("https://")) return true;
  if (referer.startsWith("http://")) return false;
  return false;
};

/**
 * Parse a specific cookie value from the Cookie header without external dependencies.
 */
export const parseCookieHeader = (cookieHeader, name) => {
  if (!cookieHeader || typeof cookieHeader !== "string" || !name) return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex < 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const rawVal = pair.slice(eqIndex + 1).trim();
    if (!rawVal) return null;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return null;
};

/**
 * Build an iframe-compatible HttpOnly Set-Cookie header for the admin session.
 * Uses SameSite=None; Secure; Partitioned over HTTPS so sessions persist across
 * embedded preview frames and full page reloads.
 */
export const buildSessionCookie = (req, token, maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000)) => {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
};

export const buildClearSessionCookie = (req) => buildSessionCookie(req, "", 0);

/**
 * Create a persistent, cryptographically random opaque session stored (hashed) in MongoDB.
 */
export const createAdminSession = async (
  prisma,
  { id = null, username, name, roleType, isEnvAdmin = false }
) => {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.adminSession.create({
    data: {
      tokenHash,
      adminId: id ? String(id) : null,
      username: String(username || "").trim(),
      name: String(name || "").trim(),
      roleType: String(roleType || "").trim(),
      isEnvAdmin: Boolean(isEnvAdmin),
      expiresAt,
    },
  });

  return { token, expiresAt };
};

/**
 * Look up an active, non-expired admin session record by its raw token.
 */
export const findActiveAdminSession = async (prisma, token) => {
  if (!token || typeof token !== "string" || token.length < 20) return null;
  const tokenHash = hashSessionToken(token);
  if (!tokenHash) return null;
  const session = await prisma.adminSession.findUnique({ where: { tokenHash } });
  if (!session) return null;
  const expiresAt = session.expiresAt instanceof Date ? session.expiresAt : new Date(session.expiresAt);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    await prisma.adminSession.deleteMany({ where: { tokenHash } }).catch(() => {});
    return null;
  }
  return session;
};

/**
 * Revoke a single admin session token from MongoDB.
 */
export const revokeAdminSession = async (prisma, token) => {
  if (!token || typeof token !== "string") return;
  const tokenHash = hashSessionToken(token);
  if (!tokenHash) return;
  await prisma.adminSession.deleteMany({ where: { tokenHash } }).catch(() => {});
};

/**
 * Revoke all active sessions for a specific DB admin account (e.g., on deletion or password reset).
 */
export const revokeAllSessionsForAdmin = async (prisma, adminId) => {
  if (!adminId) return;
  await prisma.adminSession.deleteMany({ where: { adminId: String(adminId) } }).catch(() => {});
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

