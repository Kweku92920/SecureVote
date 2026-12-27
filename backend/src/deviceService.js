import { createHash, randomBytes } from "node:crypto";
import { isHttpsRequest, parseCookieHeader } from "./authService.js";
import { cached, cacheDelByPrefix } from "./cacheService.js";

export const DEVICE_COOKIE_NAME = "sv_device_token";
export const DEVICE_TOKEN_TTL_SECONDS = 365 * 24 * 60 * 60; // 1 year (revoked instantly server-side)
export const ENROLLMENT_CODE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEVICE_STATUSES = ["pending", "active", "inactive", "revoked"];
export const DEVICE_ACCESS_DENIED_MESSAGE =
  "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator.";
export const DEVICE_RESTRICTION_EMPTY_WARNING =
  "Registered device restriction is enabled, but no active authorized voting devices are registered. All voter portal access is currently blocked until the Super Admin registers and activates at least one device or disables the restriction.";

const DEVICE_CACHE_PREFIX = "devices:";
const DEVICE_CACHE_TTL_SECONDS = 30;
const LAST_SEEN_TOUCH_INTERVAL_MS = 30 * 1000;
const ENROLL_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Track in-memory throttles for lastSeen updates and suspicious IP-change audit alerts
const lastSeenWriteCache = new Map();
const enrollRateWindow = new Map();

export const hashDeviceSecret = (secret) => {
  if (!secret || typeof secret !== "string") return "";
  return createHash("sha256").update(secret).digest("hex");
};

export const generateDeviceToken = () => randomBytes(32).toString("base64url");

export const generateEnrollmentCode = () => {
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, (b) => ENROLL_CODE_CHARS[b % ENROLL_CODE_CHARS.length]);
  return `DEV-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
};

export const normalizeEnrollmentCode = (raw) =>
  String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");

export const extractDeviceTokenFromCookie = (req) => {
  const raw = parseCookieHeader(req?.headers?.cookie || "", DEVICE_COOKIE_NAME);
  if (!raw || raw.length < 32 || raw.length > 200) return "";
  return raw;
};

/**
 * Build an HttpOnly, iframe-compatible Set-Cookie header for the registered device token.
 * Matches SecureVote's admin session cookie flags so tokens never touch localStorage/JS.
 */
export const buildDeviceCookie = (req, token, maxAgeSeconds = DEVICE_TOKEN_TTL_SECONDS) => {
  const secure = isHttpsRequest(req);
  const parts = [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}`,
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

export const buildClearDeviceCookie = (req) => buildDeviceCookie(req, "", 0);

/**
 * Extract normalized client IP strictly for informational security audit logs.
 * NEVER used for authorization decisions.
 */
export const getAuditClientIp = (req) => {
  const raw = String(req?.ip || req?.socket?.remoteAddress || "").trim();
  if (!raw) return "unknown";
  return raw.replace(/^::ffff:/i, "").slice(0, 64);
};

/**
 * Build a concise, sanitized device hint for admin display ONLY (never used for authorization!).
 */
export const sanitizeUserAgentHint = (userAgent) => {
  const ua = String(userAgent || "").trim();
  if (!ua) return "";
  let os = "Unknown OS";
  if (/windows/i.test(ua)) os = "Windows";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/ipad/i.test(ua)) os = "iPadOS";
  else if (/iphone/i.test(ua)) os = "iOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/cros/i.test(ua)) os = "ChromeOS";
  else if (/linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/firefox\//i.test(ua)) browser = "Firefox";
  else if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) browser = "Chrome";
  else if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) browser = "Safari";

  return `${browser} on ${os}`.slice(0, 80);
};

export const sanitizeDeviceLabel = (raw) =>
  String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);

export const sanitizeDeviceNotes = (raw) =>
  String(raw || "")
    .trim()
    .slice(0, 240);

/**
 * Strip all cryptographic hashes before returning a device record to clients/admins.
 */
export const sanitizeDeviceRecord = (device, { currentTokenHash = "" } = {}) => {
  if (!device) return null;
  const { tokenHash, enrollmentCodeHash, usedEnrollmentCodeHash, ...safe } = device;
  const hasEnrollmentCode = Boolean(enrollmentCodeHash);
  const enrollmentExpired =
    hasEnrollmentCode &&
    device.enrollmentExpiresAt &&
    new Date(device.enrollmentExpiresAt).getTime() <= Date.now();
  return {
    ...safe,
    isBound: Boolean(tokenHash),
    hasPendingEnrollment: Boolean(hasEnrollmentCode && !enrollmentExpired),
    enrollmentExpired: Boolean(enrollmentExpired),
    isCurrentDevice: Boolean(currentTokenHash && tokenHash && currentTokenHash === tokenHash),
  };
};

export const invalidateDeviceCaches = async () => {
  lastSeenWriteCache.clear();
  await cacheDelByPrefix(DEVICE_CACHE_PREFIX);
};

/**
 * Lightweight per-IP rate limiter for device enrollment attempts (15 attempts / 10 min).
 */
export const checkEnrollRateLimit = (clientIp) => {
  const key = clientIp || "unknown";
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const maxAttempts = 15;
  const existing = enrollRateWindow.get(key);
  if (!existing || now - existing.start > windowMs) {
    enrollRateWindow.set(key, { start: now, count: 1 });
    // Keep map bounded
    if (enrollRateWindow.size > 5000) {
      const oldest = enrollRateWindow.keys().next().value;
      if (oldest) enrollRateWindow.delete(oldest);
    }
    return { allowed: true };
  }
  existing.count += 1;
  if (existing.count > maxAttempts) {
    return { allowed: false, retryAfterSeconds: Math.ceil((windowMs - (now - existing.start)) / 1000) };
  }
  return { allowed: true };
};

export const lookupDeviceByTokenHash = async (prisma, tokenHash) => {
  if (!tokenHash) return null;
  return cached(
    `${DEVICE_CACHE_PREFIX}tok:${tokenHash}`,
    () => prisma.authorizedDevice.findUnique({ where: { tokenHash } }),
    DEVICE_CACHE_TTL_SECONDS
  );
};

export const countActiveAuthorizedDevices = async (prisma) =>
  cached(
    `${DEVICE_CACHE_PREFIX}active-count`,
    () => prisma.authorizedDevice.count({ where: { status: "active" } }),
    DEVICE_CACHE_TTL_SECONDS
  );

/**
 * Record last activity and informational IP without saturating database writes.
 * IP changes are completely permitted so authorized devices work across Wi-Fi and mobile data.
 */
export const recordDeviceActivity = async (prisma, device, { clientIp, userAgent }) => {
  if (!device?.id) return;
  const now = Date.now();
  const prevEntry = lastSeenWriteCache.get(device.id);
  const lastWrite = typeof prevEntry === "object" ? prevEntry.ts : prevEntry || 0;
  const lastSeenIp = typeof prevEntry === "object" ? prevEntry.ip : device.lastIp || null;
  const ipUpdated = Boolean(clientIp && clientIp !== "unknown" && lastSeenIp !== clientIp);

  if (!ipUpdated && now - lastWrite < LAST_SEEN_TOUCH_INTERVAL_MS) {
    return;
  }

  lastSeenWriteCache.set(device.id, { ts: now, ip: clientIp || lastSeenIp });
  if (lastSeenWriteCache.size > 2000) {
    const oldest = lastSeenWriteCache.keys().next().value;
    if (oldest) lastSeenWriteCache.delete(oldest);
  }

  const updateData = {
    lastSeenAt: new Date(now),
    ...(clientIp && clientIp !== "unknown" ? { lastIp: clientIp } : {}),
  };
  const uaHint = sanitizeUserAgentHint(userAgent);
  if (uaHint && !device.userAgentHint) {
    updateData.userAgentHint = uaHint;
  }

  prisma.authorizedDevice
    .update({ where: { id: device.id }, data: updateData })
    .then(() => {
      if (ipUpdated && device.tokenHash) {
        return cacheDelByPrefix(`${DEVICE_CACHE_PREFIX}tok:${device.tokenHash}`);
      }
      return undefined;
    })
    .catch(() => {});
};
