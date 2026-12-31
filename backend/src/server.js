import "dotenv/config";
import fs from "node:fs";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import compression from "compression";
import express from "express";
import morgan from "morgan";
import { prisma, isDatabaseConfigured, diagnoseDatabaseUri } from "./prisma.js";
import { checkBallotConfirmationStatus, submitFullBallot, getActivePositions } from "./ballotService.js";
import { buildPodiumResults, buildConfidentialPodiumResults } from "./podiumService.js";
import { asyncHandler, generateVoterCode, normalizeStatus, toElectionSummary } from "./utils.js";
import {
  closeExpiredElections,
  hasEndTimeChanged,
  isElectionPastEndTime,
  isEndTimeExtension,
  parseElectionDate,
  resolveStatusForUpdatedEndTime,
  startElectionClosureWorker,
  stopElectionClosureWorker,
} from "./electionLifecycleService.js";
import { generateAndSaveReconciliationReport } from "./reconciliationService.js";
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  createAdminSession,
  findActiveAdminSession,
  hashPassword,
  parseCookieHeader,
  revokeAdminSession,
  revokeAllSessionsForAdmin,
  verifyPassword,
} from "./authService.js";
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_MODULES,
  ROLES,
  ROLE_COLORS,
  SUPER_ADMIN_ONLY_PERMISSIONS,
  findInvalidPermissions,
  findSuperAdminOnlyPermissions,
  hasPermission,
  sanitizePermissionList,
} from "./permissions.js";
import {
  enrichAdminWithAccess,
  getAdminEffectiveAccess,
  getRolesMap,
  invalidateRolesCache,
  listRoles,
} from "./roleService.js";
import { cached, cacheDelByPrefix, closeCache } from "./cacheService.js";
import {
  createCandidate,
  importCandidates,
  isSafePhotoUrl,
  updateCandidate,
  deleteCandidate,
  hydrateElectionsWithCandidates,
  invalidateCandidateCaches,
  normalizeCandidate,
} from "./candidateService.js";
import {
  enqueueSmsJob,
  startSmsQueueWorker,
  triggerSmsQueueTick,
  drainSmsQueue,
  getSmsQueueStats,
} from "./smsQueueService.js";
import {
  IMPORT_BATCH_SIZE_MAX,
  cancelImportJob,
  createImportJob,
  drainVoterImportWorker,
  enqueueImportBatch,
  finalizeImportJob,
  processPendingImportBatches,
  resumeImportJob,
  retryFailedImportJob,
  runFastDirectVoterImport,
  serializeImportJob,
  startVoterImportWorker,
  stopImportJob,
  stopVoterImportWorker,
  syncImportJobStats,
  triggerVoterImportTick,
} from "./voterImportService.js";
import {
  GENESIS_HASH,
  chainAuditBatch,
  verifyAuditChain,
  buildResultsVerificationReceipt,
} from "./transparencyService.js";
import {
  normalizeMaxCandidates,
  normalizePosition,
  syncPositionsFromCandidates,
} from "./positionService.js";
import {
  checkArkeselBalance,
  dispatchBulkBroadcastSms,
  dispatchVoterVerificationSms,
  generateVerificationCode,
  getSmsConfigStatus,
  getVerifiedVoterActiveCode,
  sanitizePhoneBook,
  sanitizeSenderId,
  sanitizeSmsBody,
  syncContactToArkesel,
  verifyArkeselWebhookSignature,
} from "./smsService.js";
import {
  DEVICE_ACCESS_DENIED_MESSAGE,
  DEVICE_RESTRICTION_EMPTY_WARNING,
  DEVICE_STATUSES,
  ENROLLMENT_CODE_TTL_MS,
  buildClearDeviceCookie,
  buildDeviceCookie,
  checkEnrollRateLimit,
  countActiveAuthorizedDevices,
  extractDeviceTokenFromCookie,
  generateDeviceToken,
  generateEnrollmentCode,
  getAuditClientIp,
  hashDeviceSecret,
  invalidateDeviceCaches,
  lookupDeviceByTokenHash,
  normalizeEnrollmentCode,
  recordDeviceActivity,
  sanitizeDeviceLabel,
  sanitizeDeviceNotes,
  sanitizeDeviceRecord,
  sanitizeUserAgentHint,
} from "./deviceService.js";
import {
  SESSION_ACTIVE_CONFLICT_MESSAGE,
  acquireVoterSession,
  clearVoterSessionCookies,
  logoutVoterSession,
  revokeAllSessionsForVoter,
  revokeAllSessionsForVoters,
  sanitizeVoterForClient,
  setVoterSessionCookies,
  validateActiveVoterSession,
} from "./voterSessionService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDist = path.resolve(__dirname, "../../frontend/dist");

const app = express();
const port = Number(process.env.PORT || 3000);
if (process.env.K_SERVICE || process.env.VERCEL || process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

const configuredOrigins = String(process.env.CLIENT_URL || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);
if (process.env.VERCEL_URL) {
  configuredOrigins.push(`https://${String(process.env.VERCEL_URL).trim().replace(/\/+$/, "")}`);
}

const getRequestHosts = (req) => {
  const hosts = new Set();
  for (const raw of [req.headers["x-forwarded-host"], req.headers.host]) {
    if (!raw) continue;
    for (const part of String(raw).split(",")) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned) hosts.add(cleaned);
    }
  }
  return hosts;
};

const isOriginAllowedForRequest = (origin, req) => {
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, "");
  if (configuredOrigins.includes(normalized)) return true;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const hosts = getRequestHosts(req);
    return hosts.has(parsed.host.toLowerCase());
  } catch {
    return false;
  }
};

app.use(compression());
app.use((req, res, next) => {
  const origin = req.headers.origin;
  cors({
    origin: (reqOrigin, callback) => {
      if (!reqOrigin || isOriginAllowedForRequest(reqOrigin, req)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  })(req, res, (err) => {
    if (err) return next(err);
    if (origin) res.setHeader("Vary", "Origin");
    return next();
  });
});
app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      if (req.path.startsWith("/api/webhooks/")) {
        req.rawBody = buf.toString("utf8");
      }
    },
  })
);
if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

const buildRevokeVoterData = () => ({
  accessRevoked: true,
  signedOffAt: new Date(),
  secretCode: `REVOKED-${Date.now()}-${generateVoterCode().replace(/^VOT-/, "")}`,
});

const revokeVoterSecret = async (voterId, client = prisma) => {
  const updated = await client.voter.update({
    where: { id: voterId },
    data: buildRevokeVoterData(),
  });
  await revokeAllSessionsForVoter(client, voterId);
  return updated;
};

const SETTINGS_CACHE_TTL_SECONDS = Math.max(10, Number(process.env.SETTINGS_CACHE_TTL_SECONDS) || 60);

const getSystemSettings = async () =>
  cached(
    "settings:system",
    () => prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} }),
    SETTINGS_CACHE_TTL_SECONDS
  );

const invalidateSettingsCache = async () => cacheDelByPrefix("settings:");

const getBallotSessionMinutes = async () => {
  const settings = await getSystemSettings();
  const minutes = Number(settings.ballotSessionMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 15;
};

const getSmsSettings = async () => {
  const settings = await getSystemSettings();
  return {
    smsSenderId: sanitizeSenderId(settings.smsSenderId || process.env.ARKESEL_SENDER_ID || "SecureVote"),
    arkeselPhoneBook: sanitizePhoneBook(
      settings.arkeselPhoneBook || process.env.ARKESEL_PHONE_BOOK || "SecureVote Voters"
    ),
  };
};

const safeSecretEqual = (stored, provided) => {
  const a = typeof stored === "string" ? stored.trim().toUpperCase() : "";
  const b = typeof provided === "string" ? provided.trim().toUpperCase() : "";
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
};

// Batched, hash-chained audit log writer: serializes flushes so seq/prevHash stay strictly contiguous.
const AUDIT_BATCH_SIZE = 25;
const AUDIT_FLUSH_INTERVAL_MS = 500;
const AUDIT_MAX_BUFFER = 2000;
let auditBuffer = [];
let auditFlushTimer = null;
let auditFlushing = false;
let auditFlushPromise = null;
let auditTail = null;

const resetAuditChainCache = () => {
  auditTail = null;
};

const loadAuditTail = async () => {
  const last =
    typeof prisma.auditLog.findFirst === "function"
      ? await prisma.auditLog.findFirst({ orderBy: { seq: "desc" } })
      : (await prisma.auditLog.findMany({ orderBy: { seq: "desc" }, take: 1 }))[0] || null;
  if (last && typeof last.seq === "number" && last.entryHash) {
    return { seq: last.seq, hash: last.entryHash };
  }
  return { seq: 0, hash: GENESIS_HASH };
};

const runAuditFlushLoop = async () => {
  if (auditFlushTimer) {
    clearTimeout(auditFlushTimer);
    auditFlushTimer = null;
  }
  if (auditBuffer.length === 0) return;

  auditFlushing = true;
  try {
    while (auditBuffer.length > 0) {
      const batch = auditBuffer.splice(0, Math.min(auditBuffer.length, 200));
      try {
        if (!auditTail) {
          auditTail = await loadAuditTail();
        } else if (auditTail.seq > 0) {
          const total = await prisma.auditLog.count({});
          if (total === 0) auditTail = { seq: 0, hash: GENESIS_HASH };
        }
        const { chained, tail } = chainAuditBatch(batch, auditTail);
        if (typeof prisma.auditLog.createMany === "function") {
          await prisma.auditLog.createMany({ data: chained });
        } else {
          await Promise.all(chained.map((data) => prisma.auditLog.create({ data })));
        }
        auditTail = tail;
      } catch (error) {
        auditTail = null;
        console.error("[audit:flush]", error?.message || error);
        break;
      }
    }
  } finally {
    auditFlushing = false;
    if (auditBuffer.length > 0 && !auditFlushTimer) {
      auditFlushTimer = setTimeout(() => {
        flushAuditLogs().catch(() => {});
      }, AUDIT_FLUSH_INTERVAL_MS);
      if (typeof auditFlushTimer.unref === "function") auditFlushTimer.unref();
    }
  }
};

const flushAuditLogs = async () => {
  if (auditFlushPromise) {
    await auditFlushPromise;
    if (auditBuffer.length === 0) return;
  }
  auditFlushPromise = runAuditFlushLoop().finally(() => {
    auditFlushPromise = null;
  });
  return auditFlushPromise;
};

// Mandatory security and legally/compliance-required audit events are always recorded
// even when optional audit logging (settings.auditLogging) is disabled.
const MANDATORY_AUDIT_EVENTS = new Set([
  "Initial setup",
  "Reset elections",
  "Purged audit logs",
  "Deleted all voters",
  "Created admin",
  "Updated admin",
  "Deleted admin",
  "Updated permissions",
  "Created role",
  "Updated role",
  "Deleted role",
  "Stopped voter import",
  "Resumed voter import",
  "Cancelled voter import",
]);

const isMandatoryAuditEvent = (event, meta = null) => {
  if (meta && typeof meta === "object" && meta.mandatory === true) return true;
  const label = String(event || "").trim();
  if (!label) return false;
  if (/^Security:/i.test(label)) return true;
  return MANDATORY_AUDIT_EVENTS.has(label);
};

const isAuditLoggingEnabled = async () => {
  try {
    const settings = await getSystemSettings();
    return settings?.auditLogging !== false;
  } catch {
    return false;
  }
};

const logAudit = async (event, details, meta = null) => {
  const mandatory = isMandatoryAuditEvent(event, meta);
  if (!mandatory) {
    const enabled = await isAuditLoggingEnabled();
    if (!enabled) return false;
  }
  if (auditBuffer.length >= AUDIT_MAX_BUFFER) {
    auditBuffer.shift();
  }
  const entry = { event, details, createdAt: new Date() };
  if (meta && typeof meta === "object") {
    if (typeof meta.ipAddress === "string") entry.ipAddress = meta.ipAddress.slice(0, 64);
    if (typeof meta.endpoint === "string") entry.endpoint = meta.endpoint.slice(0, 120);
    if (typeof meta.method === "string") entry.method = meta.method.slice(0, 16);
    if (typeof meta.reason === "string") entry.reason = meta.reason.slice(0, 40);
  }
  auditBuffer.push(entry);
  if (auditBuffer.length >= AUDIT_BATCH_SIZE) {
    flushAuditLogs().catch(() => {});
  } else if (!auditFlushTimer) {
    auditFlushTimer = setTimeout(() => {
      flushAuditLogs().catch(() => {});
    }, AUDIT_FLUSH_INTERVAL_MS);
    if (typeof auditFlushTimer.unref === "function") auditFlushTimer.unref();
  }
  return true;
};

const BROADCAST_VISIBILITY_MODES = new Set(["live_results", "confidential"]);
const normalizeBroadcastVisibilityMode = (value) =>
  String(value || "").trim() === "confidential" ? "confidential" : "live_results";

const serializeSettingsResponse = async (settings) => {
  const activeDeviceCount = await countActiveAuthorizedDevices(prisma);
  const { ipRestriction: _ignoredIpFlag, allowedIps: _ignoredAllowedIps, deviceRestriction: _ignoredDeviceFlag, ...cleanSettings } = settings || {};
  const deviceRestrictionEnabled = Boolean(cleanSettings.deviceRestrictionEnabled);
  const broadcastVisibilityMode = normalizeBroadcastVisibilityMode(cleanSettings.broadcastVisibilityMode);
  return {
    ...cleanSettings,
    broadcastVisibilityMode,
    deviceRestrictionEnabled,
    deviceAccessEnforced: deviceRestrictionEnabled,
    activeDeviceCount,
    deviceAccessWarning:
      deviceRestrictionEnabled && activeDeviceCount === 0 ? DEVICE_RESTRICTION_EMPTY_WARNING : null,
  };
};

const requireAuthorizedDevice = asyncHandler(async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, private");
  const settings = await getSystemSettings();
  const deviceRestrictionEnabled = Boolean(settings?.deviceRestrictionEnabled);
  req.deviceRestrictionEnabled = deviceRestrictionEnabled;

  const clientIp = getAuditClientIp(req);
  const rawPath = req.originalUrl ? String(req.originalUrl).split("?")[0] : req.path;
  const endpoint = `${req.method} ${rawPath}`;
  const timestamp = new Date().toISOString();
  const rawToken = extractDeviceTokenFromCookie(req);

  // When Registered Device Restriction is DISABLED (default), never block access.
  if (!deviceRestrictionEnabled) {
    if (rawToken) {
      const tokenHash = hashDeviceSecret(rawToken);
      const device = await lookupDeviceByTokenHash(prisma, tokenHash);
      if (device && device.status === "active") {
        await recordDeviceActivity(prisma, device, {
          clientIp,
          userAgent: req.headers["user-agent"],
        });
        req.authorizedDevice = device;
      }
    }
    return next();
  }

  if (!rawToken) {
    await logAudit(
      "Security: Device access blocked",
      `Blocked unregistered device from ${clientIp} on ${endpoint} at ${timestamp} (missing device token)`,
      {
        ipAddress: clientIp,
        endpoint,
        method: req.method,
        reason: "missing_device_token",
      }
    );

    return res.status(403).json({
      allowed: false,
      deviceRestrictionEnabled: true,
      deviceAccessEnforced: true,
      code: "DEVICE_NOT_AUTHORIZED",
      message: DEVICE_ACCESS_DENIED_MESSAGE,
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }

  const tokenHash = hashDeviceSecret(rawToken);
  const device = await lookupDeviceByTokenHash(prisma, tokenHash);

  if (!device) {
    await logAudit(
      "Security: Suspicious device attempt",
      `Blocked invalid or forged device token from ${clientIp} on ${endpoint} at ${timestamp}`,
      {
        ipAddress: clientIp,
        endpoint,
        method: req.method,
        reason: "invalid_device_token",
      }
    );

    return res.status(403).json({
      allowed: false,
      deviceRestrictionEnabled: true,
      deviceAccessEnforced: true,
      code: "DEVICE_NOT_AUTHORIZED",
      message: DEVICE_ACCESS_DENIED_MESSAGE,
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }

  if (device.status !== "active") {
    await logAudit(
      "Security: Device access blocked",
      `Blocked ${device.status} device "${device.name}" (${device.id}) from ${clientIp} on ${endpoint} at ${timestamp}`,
      {
        ipAddress: clientIp,
        endpoint,
        method: req.method,
        reason: `device_${device.status}`,
      }
    );

    return res.status(403).json({
      allowed: false,
      deviceRestrictionEnabled: true,
      deviceAccessEnforced: true,
      code: "DEVICE_NOT_AUTHORIZED",
      message: DEVICE_ACCESS_DENIED_MESSAGE,
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }

  await recordDeviceActivity(prisma, device, {
    clientIp,
    userAgent: req.headers["user-agent"],
  });

  req.authorizedDevice = device;
  return next();
});

const getElectionVoteCounts = async () => {
  const entries = await cached(
    "elections:vote-counts",
    async () => {
      const grouped = await prisma.vote.countDistinctVotersByElection();
      return (grouped || []).map((row) => [row.electionId, Number(row.count || 0)]);
    },
    5
  );
  return new Map(entries);
};

const countDistinctElectionVoters = async (electionId) =>
  prisma.vote.countDistinctVoters({ where: { electionId } });

const getPagination = (req, { defaultLimit = 25, maxLimit = 100 } = {}) => {
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || defaultLimit, 1), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

const safeCompare = (a, b) => {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
};

const getEnvAdmin = () => {
  const username = String(process.env.ADMIN_USERNAME || "").trim();
  const password = String(process.env.ADMIN_PASSWORD || "").trim();
  if (!username || !password) return null;
  return { username, password };
};

const extractAuthCredentials = (req) => {
  const header = String(req.headers.authorization || "");
  if (header.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    if (token) return { token, source: "bearer" };
  }
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) return { token: cookieToken, source: "cookie" };
  return { token: null, source: null };
};

const isStateChangingMethod = (method) => {
  const upper = String(method || "").toUpperCase();
  return upper === "POST" || upper === "PUT" || upper === "PATCH" || upper === "DELETE";
};

const passesCsrfCheck = (req) => {
  const customHeader = String(req.headers["x-requested-with"] || "").trim();
  if (customHeader === "SecureVote") return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  return isOriginAllowedForRequest(origin, req);
};

const resolveAdminSession = async (req) => {
  const { token, source } = extractAuthCredentials(req);
  if (!token) return { admin: null, csrfFailed: false };

  if (source === "cookie" && isStateChangingMethod(req.method) && !passesCsrfCheck(req)) {
    return { admin: null, csrfFailed: true };
  }

  const session = await findActiveAdminSession(prisma, token);
  if (!session) return { admin: null, csrfFailed: false };

  if (session.isEnvAdmin) {
    const envAdmin = getEnvAdmin();
    if (!envAdmin || !safeCompare(session.username, envAdmin.username)) {
      await revokeAdminSession(prisma, token);
      return { admin: null, csrfFailed: false };
    }
    return {
      admin: {
        id: null,
        username: envAdmin.username,
        name: "Election Administrator",
        roleType: ROLES.SUPER_ADMIN,
        roleColor: "violet",
        isSuperAdmin: true,
        isEnvAdmin: true,
        permissions: [...ALL_PERMISSION_KEYS],
        customPermissions: [],
        revokedPermissions: [],
      },
      csrfFailed: false,
    };
  }

  if (!session.adminId) return { admin: null, csrfFailed: false };
  const dbAdmin = await prisma.admin.findUnique({ where: { id: session.adminId } });
  if (!dbAdmin) {
    await revokeAdminSession(prisma, token);
    return { admin: null, csrfFailed: false };
  }
  const access = await getAdminEffectiveAccess(prisma, dbAdmin);
  return {
    admin: {
      id: dbAdmin.id,
      username: dbAdmin.username,
      name: dbAdmin.name,
      roleType: access.roleName,
      roleColor: access.roleColor,
      isSuperAdmin: access.isSuperAdmin,
      isEnvAdmin: false,
      permissions: access.permissions,
      customPermissions: access.customPermissions,
      revokedPermissions: access.revokedPermissions,
    },
    csrfFailed: false,
  };
};

const requirePermission = (...requiredPermissions) => {
  const keys = requiredPermissions.flat().filter(Boolean);
  return asyncHandler(async (req, res, next) => {
    const { admin, csrfFailed } = await resolveAdminSession(req);
    if (csrfFailed) {
      return res.status(403).json({
        message: "Request origin could not be verified. Please refresh and try again.",
        code: "CSRF_REJECTED",
      });
    }
    if (!admin) {
      return res.status(401).json({
        message: "Your administrator session has expired. Please sign in again.",
        code: "AUTH_REQUIRED",
      });
    }
    const allowed =
      admin.isSuperAdmin ||
      keys.length === 0 ||
      keys.some((perm) => hasPermission(admin.permissions, perm));
    if (!allowed) {
      return res.status(403).json({
        message: `Access denied. Your ${admin.roleType} role does not have permission for this action.`,
        code: "FORBIDDEN",
      });
    }
    req.adminUser = admin;
    next();
  });
};

const requireSuperAdmin = asyncHandler(async (req, res, next) => {
  const { admin, csrfFailed } = await resolveAdminSession(req);
  if (csrfFailed) {
    return res.status(403).json({
      message: "Request origin could not be verified. Please refresh and try again.",
      code: "CSRF_REJECTED",
    });
  }
  if (!admin) {
    return res.status(401).json({
      message: "Your administrator session has expired. Please sign in again.",
      code: "AUTH_REQUIRED",
    });
  }
  if (!admin.isSuperAdmin || admin.roleType !== ROLES.SUPER_ADMIN) {
    await logAudit(
      "Security: Unauthorized device management attempt",
      `Blocked non-Super Admin "${admin.username}" (${admin.roleType}) from ${req.method} ${String(req.originalUrl || req.path).split("?")[0]}`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: `${req.method} ${String(req.originalUrl || req.path).split("?")[0]}`,
        method: req.method,
        reason: "super_admin_required",
      }
    );
    return res.status(403).json({
      message: "Access denied. Only the Super Admin can manage authorized voting devices.",
      code: "SUPER_ADMIN_REQUIRED",
    });
  }
  req.adminUser = admin;
  return next();
});

const sanitizeSettingsInput = (body = {}) => {
  const allowed = {};
  if (typeof body.darkMode === "boolean") allowed.darkMode = body.darkMode;
  if (typeof body.language === "string" && body.language.trim()) allowed.language = body.language.trim().slice(0, 40);
  if (typeof body.auditLogging === "boolean") allowed.auditLogging = body.auditLogging;
  if (typeof body.voteConfirmation === "boolean") allowed.voteConfirmation = body.voteConfirmation;
  if (typeof body.deviceRestrictionEnabled === "boolean") {
    allowed.deviceRestrictionEnabled = body.deviceRestrictionEnabled;
  }
  if (body.broadcastVisibilityMode !== undefined) {
    const mode = typeof body.broadcastVisibilityMode === "string" ? body.broadcastVisibilityMode.trim() : "";
    if (!BROADCAST_VISIBILITY_MODES.has(mode)) {
      return {
        ok: false,
        message: "broadcastVisibilityMode must be either 'live_results' or 'confidential'.",
      };
    }
    allowed.broadcastVisibilityMode = mode;
  }
  if (body.ballotSessionMinutes !== undefined) {
    const mins = Number(body.ballotSessionMinutes);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 240) {
      allowed.ballotSessionMinutes = Math.round(mins);
    }
  }
  if (typeof body.smsSenderId === "string" && body.smsSenderId.trim()) {
    allowed.smsSenderId = sanitizeSenderId(body.smsSenderId);
  }
  if (typeof body.arkeselPhoneBook === "string" && body.arkeselPhoneBook.trim()) {
    allowed.arkeselPhoneBook = sanitizePhoneBook(body.arkeselPhoneBook);
  }
  return { ok: true, data: allowed };
};

const normalizeArkeselDeliveryStatus = (raw) => {
  const val = String(raw || "").trim().toLowerCase();
  if (/deliver/.test(val)) return "delivered";
  if (/reject|undeliver|fail|error|invalid|block|dnd/.test(val)) return "failed";
  if (/expir/.test(val)) return "expired";
  if (/schedul|queue/.test(val)) return "scheduled";
  if (/sent|submit|accept|ok|success/.test(val)) return "sent";
  return "pending";
};

const readScalarParam = (value) => {
  if (Array.isArray(value)) return value.length ? String(value[0] ?? "") : "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
};

const classifyMongoError = (err) => {
  const name = String(err?.name || "");
  const code = err?.code;
  const msg = String(err?.message || "");
  if (name === "MongoParseError" || /Invalid scheme|expected connection string/i.test(msg)) {
    const diag = diagnoseDatabaseUri(err);
    return {
      code: "DB_INVALID_URI",
      reason: diag.reason,
      source: diag.source,
      message: diag.hint,
    };
  }
  if (code === 18 || code === 8000 || /auth(?:entication)? failed|bad auth/i.test(msg)) {
    return {
      code: "DB_AUTH_FAILED",
      message: "MongoDB authentication failed. Double-check the database username and password in DATABASE_URL (and URL-encode special characters).",
    };
  }
  if (/whitelist|not allowed|ECONNREFUSED|ENOTFOUND|ESERVFAIL|ETIMEDOUT|SSL|TLS|alert internal error/i.test(msg)) {
    return {
      code: "DB_NETWORK_BLOCKED",
      message: "MongoDB Atlas rejected or timed out the connection. In Atlas -> Network Access, add 0.0.0.0/0 (Allow Access from Anywhere).",
    };
  }
  return {
    code: "DB_UNAVAILABLE",
    message: "Could not reach MongoDB. Verify DATABASE_URL and Atlas Network Access rules.",
  };
};

app.get("/api/health", asyncHandler(async (_req, res) => {
  if (!isDatabaseConfigured()) {
    return res.status(503).json({
      ok: false,
      configured: false,
      service: "SecureVote API",
      message: "Cloud MongoDB is not configured. Set DATABASE_URL in your environment variables.",
    });
  }
  await prisma.$runCommandRaw({ ping: 1 });
  res.json({ ok: true, configured: true, service: "SecureVote API" });
}));

app.get("/api/auth/admin/setup-status", asyncHandler(async (_req, res) => {
  const dbConfigured = isDatabaseConfigured();
  const envAdminConfigured = Boolean(getEnvAdmin());

  if (!dbConfigured) {
    return res.json({
      dbConfigured: false,
      dbReachable: false,
      envAdminConfigured,
      needsSetup: false,
      message: "Cloud MongoDB is not connected yet. Set DATABASE_URL in your environment variables.",
    });
  }

  try {
    const adminCount = await prisma.admin.count();
    return res.json({
      dbConfigured: true,
      dbReachable: true,
      envAdminConfigured,
      adminCount,
      needsSetup: !envAdminConfigured && adminCount === 0,
    });
  } catch (err) {
    const info = classifyMongoError(err);
    console.error(
      "MongoDB setup-status check failed:",
      info.code,
      info.reason || String(err?.name || "")
    );
    return res.json({
      dbConfigured: true,
      dbReachable: false,
      envAdminConfigured,
      needsSetup: false,
      errorCode: info.code,
      ...(info.reason ? { reason: info.reason } : {}),
      ...(info.source ? { source: info.source } : {}),
      message: info.message,
    });
  }
}));

app.post("/api/auth/admin/setup", asyncHandler(async (req, res) => {
  if (!isDatabaseConfigured()) {
    return res.status(503).json({
      message: "Cloud MongoDB is not configured. Set DATABASE_URL in your environment variables.",
    });
  }
  if (getEnvAdmin()) {
    return res.status(409).json({
      message: "An environment-level administrator is already configured.",
    });
  }

  const existingCount = await prisma.admin.count();
  if (existingCount > 0) {
    return res.status(409).json({
      message: "Initial admin setup is already complete. Please sign in.",
    });
  }

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!name || name.length < 2) {
    return res.status(400).json({ message: "Full name is required." });
  }
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
    return res.status(400).json({
      message: "Username must be 3-32 characters (letters, numbers, dot, underscore, or hyphen).",
    });
  }
  if (password.length < 8) {
    return res.status(400).json({ message: "Password must be at least 8 characters." });
  }

  const admin = await prisma.admin.create({
    data: {
      name,
      username,
      password: hashPassword(password),
      role: "Super Admin",
    },
  });

  await prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} });
  await logAudit("Initial setup", `${admin.name} (${admin.username}) created first Super Admin account`);

  const user = {
    role: "admin",
    id: admin.id,
    username: admin.username,
    name: admin.name,
    roleType: ROLES.SUPER_ADMIN,
    roleColor: "violet",
    isSuperAdmin: true,
    isEnvAdmin: false,
    permissions: [...ALL_PERMISSION_KEYS],
    customPermissions: [],
    revokedPermissions: [],
  };
  const { token } = await createAdminSession(prisma, user);
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Set-Cookie", buildSessionCookie(req, token));
  res.status(201).json({ user, token });
}));

const serializeAdminSessionUser = (admin) => ({
  role: "admin",
  id: admin.id,
  username: admin.username,
  name: admin.name,
  roleType: admin.roleType,
  roleColor: admin.roleColor,
  isSuperAdmin: admin.isSuperAdmin,
  isEnvAdmin: admin.isEnvAdmin,
  permissions: admin.permissions,
  customPermissions: admin.customPermissions,
  revokedPermissions: admin.revokedPermissions,
});

app.post("/api/auth/admin", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!username || !password.trim()) {
    return res.status(400).json({ message: "Username and password are required." });
  }

  // First try DB-stored admin
  const dbAdmin = await prisma.admin.findUnique({ where: { username } });
  if (dbAdmin && verifyPassword(password, dbAdmin.password)) {
    const access = await getAdminEffectiveAccess(prisma, dbAdmin);
    await logAudit("Admin login", `${dbAdmin.name} (${dbAdmin.username}) signed in as ${access.roleName}`);
    const user = {
      role: "admin",
      username: dbAdmin.username,
      name: dbAdmin.name,
      roleType: access.roleName,
      roleColor: access.roleColor,
      isSuperAdmin: access.isSuperAdmin,
      id: dbAdmin.id,
      isEnvAdmin: false,
      permissions: access.permissions,
      customPermissions: access.customPermissions,
      revokedPermissions: access.revokedPermissions,
    };
    const { token } = await createAdminSession(prisma, user);
    res.setHeader("Set-Cookie", buildSessionCookie(req, token));
    return res.json({ user, token });
  }

  // Optional environment-level super admin (only active when BOTH env vars are explicitly set)
  const envAdmin = getEnvAdmin();
  if (envAdmin && safeCompare(username, envAdmin.username) && safeCompare(password, envAdmin.password)) {
    await logAudit("Admin login", `Administrator ${username} signed in as Super Admin`);
    const user = {
      role: "admin",
      id: null,
      username,
      name: "Election Administrator",
      roleType: ROLES.SUPER_ADMIN,
      roleColor: "violet",
      isSuperAdmin: true,
      isEnvAdmin: true,
      permissions: [...ALL_PERMISSION_KEYS],
      customPermissions: [],
      revokedPermissions: [],
    };
    const { token } = await createAdminSession(prisma, user);
    res.setHeader("Set-Cookie", buildSessionCookie(req, token));
    return res.json({ user, token });
  }

  return res.status(401).json({ message: "Invalid administrator credentials." });
}));

app.post("/api/auth/admin/logout", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const header = String(req.headers.authorization || "");
  const bearerToken = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken && !bearerToken && !passesCsrfCheck(req)) {
    return res.status(403).json({
      message: "Request origin could not be verified.",
      code: "CSRF_REJECTED",
    });
  }
  const tokensToRevoke = new Set([bearerToken, cookieToken].filter(Boolean));
  for (const token of tokensToRevoke) {
    await revokeAdminSession(prisma, token);
  }
  res.setHeader("Set-Cookie", buildClearSessionCookie(req));
  res.json({ ok: true });
}));

app.get("/api/auth/admin/session", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const { admin } = await resolveAdminSession(req);
  if (!admin) {
    return res.json({ authenticated: false, user: null });
  }
  res.json({
    authenticated: true,
    user: serializeAdminSessionUser(admin),
  });
}));

app.get("/api/auth/admin/me", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const { admin } = await resolveAdminSession(req);
  if (!admin) {
    return res.status(401).json({ message: "Session expired.", code: "AUTH_REQUIRED" });
  }
  res.json({
    user: serializeAdminSessionUser(admin),
  });
}));

app.get("/api/voter-access/status", requireAuthorizedDevice, asyncHandler(async (req, res) => {
  const currentDevice = req.authorizedDevice;
  const deviceRestrictionEnabled = Boolean(req.deviceRestrictionEnabled);
  res.json({
    allowed: true,
    deviceRestrictionEnabled,
    deviceAccessEnforced: deviceRestrictionEnabled,
    currentDeviceRegistered: Boolean(currentDevice),
    currentDeviceName: currentDevice ? currentDevice.name : null,
  });
}));

const requireVoterSession = asyncHandler(async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, private");
  const result = await validateActiveVoterSession(prisma, req);
  if (!result.ok) {
    return res.status(result.status).json({
      code: result.code,
      message: result.message,
    });
  }
  req.voterSession = result.session;
  req.voter = result.voter;
  return next();
});

const sanitizeBallotSubmissionId = (raw) => {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || null;
};

const isPostCommitSubmissionMatch = async (voterId, submissionId) => {
  const cleanVoterId = typeof voterId === "string" ? voterId.trim() : "";
  const cleanSubmissionId = sanitizeBallotSubmissionId(submissionId);
  if (!cleanVoterId || !cleanSubmissionId) return null;
  const voter = await prisma.voter.findUnique({ where: { id: cleanVoterId } });
  if (!voter || !voter.lastSubmissionId || voter.lastSubmissionId !== cleanSubmissionId) {
    return null;
  }
  return voter;
};

app.post("/api/auth/voter", requireAuthorizedDevice, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  if (typeof req.body?.secretCode !== "string") {
    return res.status(401).json({ message: "Secret code was not found." });
  }
  const secretCode = req.body.secretCode.trim().toUpperCase();
  if (!secretCode) {
    return res.status(401).json({ message: "Secret code was not found." });
  }
  const voter = await prisma.voter.findUnique({ where: { secretCode } });

  if (!voter) return res.status(401).json({ message: "Secret code was not found." });
  if (voter.accessRevoked) {
    return res.status(403).json({ message: "This secret code has expired. Request a new code from your administrator." });
  }
  if (voter.status !== "Verified") return res.status(403).json({ message: "This voter is not verified yet." });

  const ballotSessionMinutes = await getBallotSessionMinutes();
  const clientIp = getAuditClientIp(req);
  const acquired = await acquireVoterSession(prisma, {
    voterId: voter.id,
    ballotSessionMinutes,
    clientIp,
    userAgent: req.headers["user-agent"],
    deviceId: req.authorizedDevice?.id || null,
  });

  if (!acquired.ok) {
    await logAudit(
      "Security: Duplicate voter login blocked",
      `Blocked concurrent sign-in attempt for voter ${voter.id} (${voter.name}) — code already active on another device`,
      {
        ipAddress: clientIp,
        endpoint: "POST /api/auth/voter",
        method: "POST",
        reason: "session_active_other_device",
      }
    );
    return res.status(acquired.status).json({
      code: acquired.code,
      message: SESSION_ACTIVE_CONFLICT_MESSAGE,
    });
  }

  const sessionExpiresAt = acquired.expiresAt.toISOString();
  setVoterSessionCookies(res, req, acquired);

  await logAudit("Voter login", `${voter.name} accessed voter dashboard`);
  res.json({
    user: sanitizeVoterForClient(voter, { sessionExpiresAt, ballotSessionMinutes }),
    sessionToken: acquired.sessionToken,
  });
}));

app.get("/api/auth/voter/session", requireAuthorizedDevice, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const result = await validateActiveVoterSession(prisma, req);
  if (!result.ok) {
    return res.json({
      authenticated: false,
      code: result.code,
    });
  }
  const ballotSessionMinutes = await getBallotSessionMinutes();
  const sessionExpiresAt = new Date(result.session.expiresAt).toISOString();
  res.json({
    authenticated: true,
    sessionExpiresAt,
    user: sanitizeVoterForClient(result.voter, { sessionExpiresAt, ballotSessionMinutes }),
  });
}));

app.get("/api/auth/voter/me", requireAuthorizedDevice, requireVoterSession, asyncHandler(async (req, res) => {
  const ballotSessionMinutes = await getBallotSessionMinutes();
  const sessionExpiresAt = new Date(req.voterSession.expiresAt).toISOString();
  res.json({
    user: sanitizeVoterForClient(req.voter, { sessionExpiresAt, ballotSessionMinutes }),
  });
}));

app.post("/api/auth/voter/logout", requireAuthorizedDevice, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const outcome = await logoutVoterSession(prisma, req);
  if (outcome.mismatch) {
    await logAudit(
      "Security: Unauthorized voter logout attempt",
      "Blocked logout attempt with mismatched device binding token",
      {
        ipAddress: getAuditClientIp(req),
        endpoint: "POST /api/auth/voter/logout",
        method: "POST",
        reason: "device_binding_mismatch",
      }
    );
    return res.status(403).json({
      code: "VOTER_DEVICE_MISMATCH",
      message: SESSION_ACTIVE_CONFLICT_MESSAGE,
    });
  }

  clearVoterSessionCookies(res, req);
  if (outcome.deleted && outcome.voterId) {
    await logAudit("Voter logout", `Voter ${outcome.voterId} ended active session`);
  }
  res.json({ ok: true });
}));

/** Called after voting session ends; requires an active bound voter session. */
app.post("/api/auth/revoke-access", requireAuthorizedDevice, requireVoterSession, asyncHandler(async (req, res) => {
  const requestedVoterId = typeof req.body?.voterId === "string" ? req.body.voterId.trim() : "";
  if (requestedVoterId && requestedVoterId !== req.voterSession.voterId) {
    return res.status(403).json({
      code: "VOTER_SESSION_MISMATCH",
      message: "You can only expire your own voting session.",
    });
  }

  if (req.body?.secretCode !== undefined && req.body?.secretCode !== null && req.body?.secretCode !== "") {
    if (typeof req.body.secretCode !== "string" || !safeSecretEqual(req.voter.secretCode, req.body.secretCode)) {
      return res.status(403).json({ message: "Unable to expire this session." });
    }
  }

  const voterId = req.voter.id;
  await revokeVoterSecret(voterId);
  clearVoterSessionCookies(res, req);
  await logAudit("Revoked voter access", `${req.voter.name} secret code retired after voting`);

  const { smsSenderId } = await getSmsSettings();
  const smsVerification = req.voter.hasVoted
    ? await dispatchVoterVerificationSms(prisma, voterId, {
        trigger: "sign_off",
        markSignedOff: true,
        senderId: smsSenderId,
        onAudit: logAudit,
      })
    : null;

  res.json({ ok: true, ...(smsVerification ? { smsVerification } : {}) });
}));

/** Arkesel SMS delivery callback webhook (supports signed HMAC-SHA256 verification and query-string payloads). */
app.all("/api/webhooks/arkesel", asyncHandler(async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ ok: false, message: "Method not allowed." });
  }

  const queryIndex = req.originalUrl.indexOf("?");
  const queryString = queryIndex >= 0 ? req.originalUrl.slice(queryIndex + 1) : "";
  const verification = verifyArkeselWebhookSignature({
    rawBody: req.rawBody || "",
    queryString,
    timestamp: req.get("x-arkesel-webhook-timestamp") || "",
    signature: req.get("x-arkesel-webhook-signature") || "",
    webhookId: req.get("x-arkesel-webhook-id") || "",
  });

  if (!verification.ok) {
    return res.status(401).json({ ok: false, message: verification.error || "Unauthorized webhook." });
  }

  const q = req.query && typeof req.query === "object" ? req.query : {};
  const b = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};

  const messageId = readScalarParam(q.id || q.message_id || q.sms_id || b.id || b.message_id || b.sms_id)
    .trim()
    .slice(0, 120);
  const rawStatus = readScalarParam(q.status || q.delivery_status || q.state || b.status || b.delivery_status || b.state)
    .trim()
    .slice(0, 60);
  const phone = readScalarParam(q.recipient || q.phone || q.to || b.recipient || b.phone || b.to)
    .trim()
    .slice(0, 40);
  const rawError = readScalarParam(q.error || q.reason || q.description || b.error || b.reason || b.description)
    .trim()
    .slice(0, 180);

  const normalizedStatus = normalizeArkeselDeliveryStatus(rawStatus);
  let matchedLogs = 0;

  if (messageId) {
    const updateRes = await prisma.smsDeliveryLog.updateMany({
      where: { messageId },
      data: {
        status: normalizedStatus,
        ...(rawError ? { error: rawError } : {}),
        webhookVerified: Boolean(verification.verified),
        webhookUpdatedAt: new Date(),
      },
    });
    matchedLogs = updateRes.count || 0;

    await prisma.voter.updateMany({
      where: { smsMessageId: messageId },
      data: {
        smsStatus: normalizedStatus,
        ...(rawError ? { smsError: rawError } : normalizedStatus === "delivered" ? { smsError: null } : {}),
      },
    });
  }

  if (matchedLogs === 0 && (messageId || phone || rawStatus)) {
    await prisma.smsDeliveryLog.create({
      data: {
        voterId: null,
        recipientName: "Webhook callback",
        phone: phone || "—",
        type: "webhook_callback",
        preview: rawStatus ? `Arkesel status: ${rawStatus}` : "Arkesel delivery callback received",
        status: normalizedStatus,
        provider: "arkesel",
        messageId: messageId || null,
        error: rawError || null,
        webhookVerified: Boolean(verification.verified),
      },
    });
  }

  res.status(200).json({ ok: true, status: normalizedStatus, verified: Boolean(verification.verified) });
}));

const handleAutoClosedElections = async (closedElections = []) => {
  if (!closedElections.length) return;
  await Promise.all([
    cacheDelByPrefix("positions:"),
    cacheDelByPrefix("elections:"),
    cacheDelByPrefix("results:"),
  ]);
  for (const election of closedElections) {
    const endLabel = election.endTime ? new Date(election.endTime).toISOString() : "scheduled time";
    await logAudit("Auto-closed election", `${election.title} automatically ended at ${endLabel}`);
    try {
      await generateAndSaveReconciliationReport(prisma, election.id, { trigger: "auto_close" });
    } catch (err) {
      console.error("Failed to generate reconciliation report on auto-close:", err?.message || err);
    }
  }
};

const enforceElectionClosures = async (now = new Date()) =>
  closeExpiredElections(prisma, { now, onElectionsClosed: handleAutoClosedElections });

app.get("/api/dashboard", requirePermission("dashboard:view"), asyncHandler(async (_req, res) => {
  await enforceElectionClosures();
  const payload = await cached(
    "dashboard:summary",
    async () => {
      const [
        rawElections,
        registeredVoters,
        verifiedVoters,
        votersWhoVoted,
        alerts,
        positionsCount,
        counts,
      ] = await Promise.all([
        prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
        prisma.voter.count(),
        prisma.voter.count({ where: { status: "Verified" } }),
        prisma.voter.count({ where: { hasVoted: true } }),
        prisma.auditLog.count({ where: { event: { contains: "Duplicate" } } }),
        prisma.position.count(),
        getElectionVoteCounts(),
      ]);
      const elections = await hydrateElectionsWithCandidates(prisma, rawElections);
      const votersNotVoted = Math.max(registeredVoters - votersWhoVoted, 0);
      const turnoutPct = registeredVoters
        ? Number(((votersWhoVoted / registeredVoters) * 100).toFixed(1))
        : 0;

      return {
        stats: {
          activeElections: elections.filter((election) => election.status === "active").length,
          totalVotes: votersWhoVoted,
          registeredVoters,
          verifiedVoters,
          votersWhoVoted,
          votersNotVoted,
          turnoutPct,
          positionsCount,
          fraudAlerts: alerts,
        },
        elections: elections.map((election) => toElectionSummary(election, counts.get(election.id) || 0)),
      };
    },
    5
  );
  res.json(payload);
}));

// ─── Roles & Permissions API ────────────────────────────────────────────────

app.get(
  "/api/roles/catalog",
  requirePermission("roles:view", "roles:manage", "roles:grant", "admins:view", "admins:create", "admins:edit"),
  asyncHandler(async (_req, res) => {
    res.json({
      modules: PERMISSION_MODULES,
      allPermissions: ALL_PERMISSION_KEYS,
      superAdminOnlyPermissions: SUPER_ADMIN_ONLY_PERMISSIONS,
      colors: ROLE_COLORS,
    });
  })
);

app.get(
  "/api/roles",
  requirePermission("roles:view", "roles:manage", "roles:grant", "admins:view", "admins:create", "admins:edit", "admins:assign_role"),
  asyncHandler(async (_req, res) => {
    const [roles, admins] = await Promise.all([
      listRoles(prisma),
      prisma.admin.findMany({ select: { id: true, role: true } }),
    ]);
    const userCountByRole = new Map();
    for (const admin of admins) {
      const key = String(admin.role || "").trim() || ROLES.VIEWER;
      userCountByRole.set(key, (userCountByRole.get(key) || 0) + 1);
    }
    res.json(
      roles.map((role) => ({
        ...role,
        userCount: userCountByRole.get(role.name) || 0,
      }))
    );
  })
);

app.post(
  "/api/roles",
  requirePermission("roles:manage"),
  asyncHandler(async (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const description =
      typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 280) : "";
    const rawColor = typeof req.body?.color === "string" ? req.body.color.trim().toLowerCase() : "indigo";
    const color = ROLE_COLORS.includes(rawColor) ? rawColor : "indigo";
    const rawPermissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

    if (!name || name.length < 2 || name.length > 48) {
      return res.status(400).json({ message: "Role name must be between 2 and 48 characters." });
    }
    const invalid = findInvalidPermissions(rawPermissions);
    if (invalid.length > 0) {
      return res.status(400).json({ message: `Unknown permission(s): ${invalid.slice(0, 5).join(", ")}` });
    }
    const reserved = findSuperAdminOnlyPermissions(rawPermissions);
    if (reserved.length > 0) {
      return res.status(403).json({
        message: `These permission(s) are reserved exclusively for Super Admin: ${reserved.join(", ")}.`,
      });
    }
    const permissions = sanitizePermissionList(rawPermissions, { allowSuperAdminOnly: false });

    // Non-Super Admins cannot create a role with permissions they do not hold themselves.
    if (!req.adminUser.isSuperAdmin) {
      const actorSet = new Set(req.adminUser.permissions || []);
      const escalated = permissions.filter((p) => !actorSet.has(p));
      if (escalated.length > 0) {
        return res.status(403).json({
          message: "You cannot grant permissions that your own account does not possess.",
        });
      }
    }

    const existing = await prisma.role.findUnique({ where: { name } });
    if (existing) {
      return res.status(409).json({ message: `A role named "${name}" already exists.` });
    }

    const created = await prisma.role.create({
      data: {
        name,
        description,
        color,
        permissions,
        isSystem: false,
        isLocked: false,
      },
    });
    invalidateRolesCache();
    await logAudit(
      "Created role",
      `Role "${created.name}" created with ${permissions.length} permission(s) by ${req.adminUser.username}`
    );
    res.status(201).json({ ...created, userCount: 0 });
  })
);

app.patch(
  "/api/roles/:id",
  requirePermission("roles:manage"),
  asyncHandler(async (req, res) => {
    const existing = await prisma.role.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Role not found." });

    if (existing.isLocked || existing.name === ROLES.SUPER_ADMIN) {
      return res.status(403).json({
        message: "The Super Admin role is locked with full system access and cannot be modified.",
      });
    }

    const nextName =
      typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim() : existing.name;
    if ((existing.isSystem || existing.isLocked || existing.name === ROLES.SUPER_ADMIN) && nextName !== existing.name) {
      return res.status(400).json({ message: "The Super Admin system role cannot be renamed." });
    }
    if (!nextName || nextName.length < 2 || nextName.length > 48) {
      return res.status(400).json({ message: "Role name must be between 2 and 48 characters." });
    }
    if (nextName !== existing.name) {
      const duplicate = await prisma.role.findUnique({ where: { name: nextName } });
      if (duplicate && duplicate.id !== existing.id) {
        return res.status(409).json({ message: `A role named "${nextName}" already exists.` });
      }
    }

    const description =
      typeof req.body?.description === "string"
        ? req.body.description.trim().slice(0, 280)
        : existing.description || "";
    const rawColor =
      typeof req.body?.color === "string" ? req.body.color.trim().toLowerCase() : existing.color;
    const color = ROLE_COLORS.includes(rawColor) ? rawColor : existing.color || "indigo";

    let permissions = sanitizePermissionList(existing.permissions);
    if (req.body?.permissions !== undefined) {
      if (!Array.isArray(req.body.permissions)) {
        return res.status(400).json({ message: "permissions must be an array." });
      }
      const invalid = findInvalidPermissions(req.body.permissions);
      if (invalid.length > 0) {
        return res.status(400).json({ message: `Unknown permission(s): ${invalid.slice(0, 5).join(", ")}` });
      }
      const reserved = findSuperAdminOnlyPermissions(req.body.permissions);
      if (reserved.length > 0) {
        return res.status(403).json({
          message: `These permission(s) are reserved exclusively for Super Admin: ${reserved.join(", ")}.`,
        });
      }
      permissions = sanitizePermissionList(req.body.permissions, { allowSuperAdminOnly: false });
      if (!req.adminUser.isSuperAdmin) {
        const actorSet = new Set(req.adminUser.permissions || []);
        const existingSet = new Set(sanitizePermissionList(existing.permissions));
        const newlyAdded = permissions.filter((p) => !existingSet.has(p) && !actorSet.has(p));
        if (newlyAdded.length > 0) {
          return res.status(403).json({
            message: "You cannot grant permissions that your own account does not possess.",
          });
        }
      }
    }

    const updated = await prisma.role.update({
      where: { id: existing.id },
      data: { name: nextName, description, color, permissions },
    });

    // Keep assigned admin accounts synced if a custom role was renamed.
    if (nextName !== existing.name) {
      const assigned = await prisma.admin.findMany({ where: { role: existing.name } });
      await Promise.all(
        assigned.map((admin) =>
          prisma.admin.update({ where: { id: admin.id }, data: { role: nextName } })
        )
      );
    }

    invalidateRolesCache();
    const userCount = await prisma.admin.count({ where: { role: updated.name } });
    await logAudit(
      "Updated role",
      `Role "${updated.name}" updated (${permissions.length} permissions) by ${req.adminUser.username}`
    );
    res.json({ ...updated, userCount });
  })
);

app.delete(
  "/api/roles/:id",
  requirePermission("roles:manage"),
  asyncHandler(async (req, res) => {
    const existing = await prisma.role.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Role not found." });
    if (existing.isSystem || existing.isLocked || existing.name === ROLES.SUPER_ADMIN) {
      return res.status(400).json({ message: "The Super Admin system role cannot be deleted." });
    }
    const assignedCount = await prisma.admin.count({ where: { role: existing.name } });
    if (assignedCount > 0) {
      return res.status(409).json({
        message: `Cannot delete "${existing.name}" because it is assigned to ${assignedCount} user${assignedCount === 1 ? "" : "s"}. Reassign them first.`,
      });
    }
    await prisma.role.delete({ where: { id: existing.id } });
    invalidateRolesCache();
    await logAudit("Deleted role", `Role "${existing.name}" deleted by ${req.adminUser.username}`);
    res.status(204).end();
  })
);

// ─── Administrators & Per-User Permission Overrides API ─────────────────────

app.get(
  "/api/admins",
  requirePermission("admins:view", "roles:view", "roles:manage", "roles:grant"),
  asyncHandler(async (_req, res) => {
    const [admins, rolesMap] = await Promise.all([
      prisma.admin.findMany({ orderBy: { createdAt: "desc" } }),
      getRolesMap(prisma),
    ]);
    const enriched = await Promise.all(
      admins.map((admin) => enrichAdminWithAccess(prisma, admin, rolesMap))
    );
    res.json(enriched);
  })
);

app.post(
  "/api/admins",
  requirePermission("admins:create"),
  asyncHandler(async (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const role = typeof req.body?.role === "string" && req.body.role.trim()
      ? req.body.role.trim()
      : ROLES.ADMIN;

    if (!name || !username) {
      return res.status(400).json({ message: "Name and username are required." });
    }
    const rolesMap = await getRolesMap(prisma);
    const targetRoleRecord = rolesMap.get(role);
    if (!targetRoleRecord) {
      return res.status(400).json({ message: `Role "${role}" does not exist.` });
    }
    if (role === ROLES.SUPER_ADMIN && !req.adminUser.isSuperAdmin) {
      return res.status(403).json({
        message: "Only a Super Admin can create another Super Admin account.",
      });
    }
    if (!req.adminUser.isSuperAdmin) {
      const actorSet = new Set(req.adminUser.permissions || []);
      const roleEscalated = sanitizePermissionList(targetRoleRecord.permissions).filter(
        (p) => !actorSet.has(p)
      );
      if (roleEscalated.length > 0) {
        return res.status(403).json({
          message: "You cannot assign a role containing permissions your own account does not possess.",
        });
      }
    }
    if (!password.trim() || password.length < 8) {
      return res.status(400).json({ message: "Password is required (minimum 8 characters)." });
    }

    const hasCustomInput = req.body?.customPermissions !== undefined;
    const hasRevokedInput = req.body?.revokedPermissions !== undefined;
    if ((hasCustomInput || hasRevokedInput) && !req.adminUser.isSuperAdmin && !hasPermission(req.adminUser.permissions, "roles:grant")) {
      return res.status(403).json({
        message: "You do not have permission to assign individual permission overrides.",
      });
    }
    if (hasCustomInput && !Array.isArray(req.body.customPermissions)) {
      return res.status(400).json({ message: "customPermissions must be an array." });
    }
    if (hasRevokedInput && !Array.isArray(req.body.revokedPermissions)) {
      return res.status(400).json({ message: "revokedPermissions must be an array." });
    }
    const invalidCustom = hasCustomInput ? findInvalidPermissions(req.body.customPermissions) : [];
    const invalidRevoked = hasRevokedInput ? findInvalidPermissions(req.body.revokedPermissions) : [];
    const invalidAny = [...invalidCustom, ...invalidRevoked];
    if (invalidAny.length > 0) {
      return res.status(400).json({ message: `Unknown permission(s): ${invalidAny.slice(0, 5).join(", ")}` });
    }

    if (role !== ROLES.SUPER_ADMIN) {
      const reservedCustom = findSuperAdminOnlyPermissions(req.body?.customPermissions);
      if (reservedCustom.length > 0) {
        return res.status(403).json({
          message: `These permission(s) are reserved exclusively for Super Admin: ${reservedCustom.join(", ")}.`,
        });
      }
    }

    let customPermissions = sanitizePermissionList(req.body?.customPermissions, {
      allowSuperAdminOnly: false,
    });
    const revokedPermissions = sanitizePermissionList(req.body?.revokedPermissions, {
      allowSuperAdminOnly: false,
    });
    const revokeSet = new Set(revokedPermissions);
    customPermissions = customPermissions.filter((p) => !revokeSet.has(p));

    if (!req.adminUser.isSuperAdmin && customPermissions.length > 0) {
      const actorSet = new Set(req.adminUser.permissions || []);
      if (customPermissions.some((p) => !actorSet.has(p))) {
        return res.status(403).json({
          message: "You cannot grant permissions that your own account does not possess.",
        });
      }
    }

    const existing = await prisma.admin.findUnique({ where: { username } });
    if (existing) {
      return res.status(409).json({ message: "An admin with this username already exists." });
    }

    const admin = await prisma.admin.create({
      data: {
        name,
        username,
        password: hashPassword(password.trim()),
        role,
        customPermissions: role === ROLES.SUPER_ADMIN ? [] : customPermissions,
        revokedPermissions: role === ROLES.SUPER_ADMIN ? [] : revokedPermissions,
      },
    });

    await logAudit(
      "Created admin",
      `${admin.name} (${admin.username}) added as ${admin.role} by ${req.adminUser.username}`
    );
    res.status(201).json(await enrichAdminWithAccess(prisma, admin, rolesMap));
  })
);

app.patch(
  "/api/admins/:id/permissions",
  requirePermission("roles:grant", "admins:assign_role"),
  asyncHandler(async (req, res) => {
    const existing = await prisma.admin.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "User account not found." });

    const rolesMap = await getRolesMap(prisma);
    const nextRole =
      typeof req.body?.role === "string" && req.body.role.trim()
        ? req.body.role.trim()
        : existing.role;

    if (!rolesMap.has(nextRole)) {
      return res.status(400).json({ message: `Role "${nextRole}" does not exist.` });
    }

    const roleChanging = nextRole !== existing.role;
    if (roleChanging && !req.adminUser.isSuperAdmin && !hasPermission(req.adminUser.permissions, "admins:assign_role")) {
      return res.status(403).json({
        message: "You do not have permission to reassign user roles.",
      });
    }

    if ((existing.role === ROLES.SUPER_ADMIN || nextRole === ROLES.SUPER_ADMIN) && !req.adminUser.isSuperAdmin) {
      return res.status(403).json({
        message: "Only a Super Admin can modify or assign the Super Admin role.",
      });
    }
    if (roleChanging && !req.adminUser.isSuperAdmin) {
      const actorSet = new Set(req.adminUser.permissions || []);
      const targetRoleRecord = rolesMap.get(nextRole);
      const roleEscalated = sanitizePermissionList(targetRoleRecord?.permissions).filter(
        (p) => !actorSet.has(p)
      );
      if (roleEscalated.length > 0) {
        return res.status(403).json({
          message: "You cannot assign a role containing permissions your own account does not possess.",
        });
      }
    }

    if (existing.role === ROLES.SUPER_ADMIN && nextRole !== ROLES.SUPER_ADMIN && !getEnvAdmin()) {
      const superAdminCount = await prisma.admin.count({ where: { role: ROLES.SUPER_ADMIN } });
      if (superAdminCount <= 1) {
        return res.status(400).json({ message: "Cannot demote the last remaining Super Admin account." });
      }
    }

    let customPermissions = sanitizePermissionList(existing.customPermissions);
    let revokedPermissions = sanitizePermissionList(existing.revokedPermissions);

    const hasOverrideChange =
      req.body?.customPermissions !== undefined || req.body?.revokedPermissions !== undefined;
    if (hasOverrideChange && !req.adminUser.isSuperAdmin && !hasPermission(req.adminUser.permissions, "roles:grant")) {
      return res.status(403).json({
        message: "You do not have permission to grant or revoke individual user permissions.",
      });
    }

    if (req.body?.customPermissions !== undefined) {
      const invalid = findInvalidPermissions(req.body.customPermissions);
      if (invalid.length > 0) {
        return res.status(400).json({ message: `Unknown permission(s): ${invalid.slice(0, 5).join(", ")}` });
      }
      if (nextRole !== ROLES.SUPER_ADMIN) {
        const reserved = findSuperAdminOnlyPermissions(req.body.customPermissions);
        if (reserved.length > 0) {
          return res.status(403).json({
            message: `These permission(s) are reserved exclusively for Super Admin: ${reserved.join(", ")}.`,
          });
        }
      }
      customPermissions = sanitizePermissionList(req.body.customPermissions, {
        allowSuperAdminOnly: false,
      });
    }
    if (req.body?.revokedPermissions !== undefined) {
      const invalid = findInvalidPermissions(req.body.revokedPermissions);
      if (invalid.length > 0) {
        return res.status(400).json({ message: `Unknown permission(s): ${invalid.slice(0, 5).join(", ")}` });
      }
      revokedPermissions = sanitizePermissionList(req.body.revokedPermissions, {
        allowSuperAdminOnly: false,
      });
    }

    // Ensure custom grants and revokes are mutually exclusive.
    const revokeSet = new Set(revokedPermissions);
    customPermissions = customPermissions.filter((p) => !revokeSet.has(p));

    if (!req.adminUser.isSuperAdmin) {
      const actorSet = new Set(req.adminUser.permissions || []);
      const disallowed = customPermissions.filter((p) => !actorSet.has(p));
      if (disallowed.length > 0) {
        return res.status(403).json({
          message: "You cannot grant permissions that your own account does not possess.",
        });
      }
    }

    const updated = await prisma.admin.update({
      where: { id: existing.id },
      data: {
        role: nextRole,
        customPermissions: nextRole === ROLES.SUPER_ADMIN ? [] : customPermissions,
        revokedPermissions: nextRole === ROLES.SUPER_ADMIN ? [] : revokedPermissions,
      },
    });

    await logAudit(
      "Updated permissions",
      `${updated.name} (${updated.username}) role=${updated.role}, +${updated.customPermissions?.length || 0} granted, -${updated.revokedPermissions?.length || 0} revoked by ${req.adminUser.username}`
    );
    res.json(await enrichAdminWithAccess(prisma, updated, rolesMap));
  })
);

app.patch(
  "/api/admins/:id",
  requirePermission("admins:edit"),
  asyncHandler(async (req, res) => {
    const existing = await prisma.admin.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Admin not found." });

    const name = typeof req.body?.name === "string" ? req.body.name.trim() : existing.name;
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : existing.username;
    const role = typeof req.body?.role === "string" && req.body.role.trim() ? req.body.role.trim() : existing.role;
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!name || !username) {
      return res.status(400).json({ message: "Name and username are required." });
    }
    const rolesMap = await getRolesMap(prisma);
    if (!rolesMap.has(role)) {
      return res.status(400).json({ message: `Role "${role}" does not exist.` });
    }
    if (role !== existing.role && !req.adminUser.isSuperAdmin && !hasPermission(req.adminUser.permissions, "admins:assign_role")) {
      return res.status(403).json({
        message: "You do not have permission to change an administrator's role.",
      });
    }
    if ((role === ROLES.SUPER_ADMIN || existing.role === ROLES.SUPER_ADMIN) && !req.adminUser.isSuperAdmin) {
      return res.status(403).json({
        message: "Only a Super Admin can assign or modify the Super Admin role.",
      });
    }
    if (role !== existing.role && !req.adminUser.isSuperAdmin) {
      const actorSet = new Set(req.adminUser.permissions || []);
      const targetRoleRecord = rolesMap.get(role);
      const roleEscalated = sanitizePermissionList(targetRoleRecord?.permissions).filter(
        (p) => !actorSet.has(p)
      );
      if (roleEscalated.length > 0) {
        return res.status(403).json({
          message: "You cannot assign a role containing permissions your own account does not possess.",
        });
      }
    }
    if (password.trim() && password.trim().length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters." });
    }
    if (existing.role === ROLES.SUPER_ADMIN && role !== ROLES.SUPER_ADMIN && !getEnvAdmin()) {
      const superAdminCount = await prisma.admin.count({ where: { role: ROLES.SUPER_ADMIN } });
      if (superAdminCount <= 1) {
        return res.status(400).json({ message: "Cannot demote the last remaining Super Admin account." });
      }
    }
    if (username !== existing.username) {
      const duplicate = await prisma.admin.findUnique({ where: { username } });
      if (duplicate && duplicate.id !== existing.id) {
        return res.status(409).json({ message: "An admin with this username already exists." });
      }
    }

    const data = { name, username, role };
    if (password.trim()) {
      data.password = hashPassword(password.trim());
    }
    if (role === ROLES.SUPER_ADMIN) {
      data.customPermissions = [];
      data.revokedPermissions = [];
    }

    const updated = await prisma.admin.update({ where: { id: req.params.id }, data });
    if (password.trim()) {
      await revokeAllSessionsForAdmin(prisma, req.params.id);
    }
    await logAudit("Updated admin", `${updated.name} (${updated.username}) set to ${updated.role} by ${req.adminUser.username}`);
    res.json(await enrichAdminWithAccess(prisma, updated, rolesMap));
  })
);

app.delete(
  "/api/admins/:id",
  requirePermission("admins:delete"),
  asyncHandler(async (req, res) => {
    const admin = await prisma.admin.findUnique({ where: { id: req.params.id } });
    if (!admin) return res.status(404).json({ message: "Admin not found." });
    if (admin.role === ROLES.SUPER_ADMIN && !req.adminUser.isSuperAdmin) {
      return res.status(403).json({ message: "Only a Super Admin can delete a Super Admin account." });
    }
    if (req.adminUser.id && req.adminUser.id === admin.id) {
      return res.status(400).json({ message: "You cannot delete the account you are currently signed in with." });
    }
    if (admin.role === ROLES.SUPER_ADMIN && !getEnvAdmin()) {
      const superAdminCount = await prisma.admin.count({ where: { role: ROLES.SUPER_ADMIN } });
      if (superAdminCount <= 1) {
        return res.status(400).json({ message: "Cannot delete the last remaining Super Admin account." });
      }
    }
    await prisma.admin.delete({ where: { id: req.params.id } });
    await revokeAllSessionsForAdmin(prisma, req.params.id);
    await logAudit("Deleted admin", `${admin.name} (${admin.username}) removed by ${req.adminUser.username}`);
    res.status(204).end();
  })
);

app.get("/api/elections", requirePermission("elections:view", "positions:view", "candidates:view", "results:view"), asyncHandler(async (_req, res) => {
  const now = new Date();
  await enforceElectionClosures(now);
  const rawElections = await prisma.election.findMany({ orderBy: { createdAt: "desc" } });
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);
  const counts = await getElectionVoteCounts();
  const serverTime = now.toISOString();
  res.json(
    elections.map((election) => ({
      ...toElectionSummary(election, counts.get(election.id) || 0),
      serverTime,
    }))
  );
}));

app.post("/api/elections", requirePermission("elections:create"), asyncHandler(async (req, res) => {
  const { title, description, startTime, endTime, maxVotes } = req.body;
  if (typeof title !== "string" || !title.trim()) return res.status(400).json({ message: "Election title is required." });

  const parsedStart = parseElectionDate(startTime, { fieldName: "start date and time" });
  if (!parsedStart.ok) return res.status(parsedStart.status).json({ message: parsedStart.message });
  const parsedEnd = parseElectionDate(endTime, { fieldName: "end date and time" });
  if (!parsedEnd.ok) return res.status(parsedEnd.status).json({ message: parsedEnd.message });
  if (parsedStart.date && parsedEnd.date && parsedEnd.date.getTime() <= parsedStart.date.getTime()) {
    return res.status(400).json({ message: "Election end date and time must be after the start date and time." });
  }

  const election = await prisma.election.create({
    data: {
      title: title.trim(),
      description: typeof description === "string" && description.trim() ? description.trim() : "No description provided.",
      startTime: parsedStart.provided ? parsedStart.date : null,
      endTime: parsedEnd.provided ? parsedEnd.date : null,
      maxVotes: Math.max(Number(maxVotes) || 1, 1),
      allowWriteIn: false,
      status: "draft",
      candidates: [],
    },
  });
  await cacheDelByPrefix("elections:");
  await cacheDelByPrefix("results:");
  await logAudit("Created election", `election - ${election.title}`);
  res.status(201).json({ ...toElectionSummary(election, 0), serverTime: new Date().toISOString() });
}));

app.patch("/api/elections/:id/candidates", requirePermission("candidates:edit"), asyncHandler(async (req, res) => {
  const candidates = req.body.candidates;
  if (!Array.isArray(candidates)) {
    return res.status(400).json({ message: "candidates array is required." });
  }

  const election = await prisma.election.findUnique({ where: { id: req.params.id } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  await prisma.$transaction(async (tx) => {
    await tx.candidate.deleteMany({ where: { electionId: req.params.id } });
    for (const [index, candidate] of candidates.entries()) {
      if (!candidate?.name?.trim()) continue;
      await tx.candidate.create({
        data: {
          electionId: req.params.id,
          name: candidate.name.trim(),
          position: candidate.position?.trim() || election.title,
          photoUrl: typeof candidate.photoUrl === "string" ? candidate.photoUrl.trim() : "",
          party: typeof candidate.party === "string" ? candidate.party.trim() : "",
          color: candidate.color || "bg-emerald-600",
        },
      });
    }
    await tx.election.update({ where: { id: req.params.id }, data: { candidates: [] } });
  });
  await invalidateCandidateCaches();
  const hydrated = (await hydrateElectionsWithCandidates(prisma, [election]))[0];
  await logAudit("Updated candidates", `${election.title}`);
  const voteCount = await countDistinctElectionVoters(election.id);
  res.json(toElectionSummary(hydrated, voteCount));
}));

app.get("/api/positions", requirePermission("positions:view", "elections:view", "candidates:view"), asyncHandler(async (req, res) => {
  const electionId = typeof req.query.electionId === "string" && req.query.electionId.trim()
    ? req.query.electionId.trim()
    : null;

  await syncPositionsFromCandidates(prisma, electionId);

  const [positions, elections, candidates, voteRows] = await Promise.all([
    prisma.position.findMany({
      where: electionId ? { electionId } : undefined,
      orderBy: [{ electionId: "asc" }, { order: "asc" }, { createdAt: "asc" }],
    }),
    prisma.election.findMany({
      where: electionId ? { id: electionId } : undefined,
      orderBy: { createdAt: "desc" },
    }),
    prisma.candidate.findMany({
      where: electionId ? { electionId } : undefined,
      orderBy: [{ createdAt: "asc" }],
    }),
    prisma.vote.findMany({
      where: electionId ? { electionId } : undefined,
      select: { electionId: true, position: true, voterId: true },
    }),
  ]);

  const electionById = new Map(elections.map((e) => [e.id, e]));
  const votersByKey = new Map();
  for (const row of voteRows) {
    if (!row.voterId) continue;
    const key = `${row.electionId}::${String(row.position || "").trim().toLowerCase()}`;
    if (!votersByKey.has(key)) votersByKey.set(key, new Set());
    votersByKey.get(key).add(row.voterId);
  }
  const votesByKey = new Map(
    Array.from(votersByKey.entries(), ([key, set]) => [key, set.size])
  );

  const payload = positions.map((pos) => {
    const titleLower = String(pos.title || "").trim().toLowerCase();
    const assigned = candidates
      .filter((c) => c.electionId === pos.electionId && String(c.position || "").trim().toLowerCase() === titleLower)
      .map(normalizeCandidate);
    const election = electionById.get(pos.electionId);
    const base = normalizePosition(pos);
    return {
      ...base,
      electionTitle: election?.title || "",
      electionStatus: election?.status || "draft",
      candidateCount: assigned.length,
      voteCount: votesByKey.get(`${pos.electionId}::${titleLower}`) || 0,
      candidates: assigned,
    };
  });

  res.json(payload);
}));

app.post("/api/positions", requirePermission("positions:create"), asyncHandler(async (req, res) => {
  const electionId = typeof req.body?.electionId === "string" ? req.body.electionId.trim() : "";
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 500) : "";
  const maxCandidates = normalizeMaxCandidates(req.body?.maxCandidates);
  const orderInput = req.body?.order !== undefined && req.body?.order !== "" ? Number(req.body.order) : undefined;

  if (!electionId) return res.status(400).json({ message: "Select an election for this position." });
  if (!title || title.length < 2) return res.status(400).json({ message: "Position title is required." });
  if (Number.isNaN(maxCandidates)) {
    return res.status(400).json({ message: "Maximum candidates must be a whole number between 1 and 500 (or blank for unlimited)." });
  }

  const election = await prisma.election.findUnique({ where: { id: electionId } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  const existingRows = await prisma.position.findMany({ where: { electionId } });
  if (existingRows.some((p) => String(p.title || "").trim().toLowerCase() === title.toLowerCase())) {
    return res.status(409).json({ message: `Position "${title}" already exists in this election.` });
  }

  const order = Number.isInteger(orderInput) && orderInput >= 0 ? orderInput : existingRows.length;
  const created = await prisma.position.create({
    data: { electionId, title, description, maxCandidates, order },
  });
  await invalidateCandidateCaches();
  await logAudit("Created position", `${title} added to ${election.title}`);
  res.status(201).json({
    ...normalizePosition(created),
    electionTitle: election.title,
    electionStatus: election.status,
    candidateCount: 0,
    voteCount: 0,
    candidates: [],
  });
}));

app.patch("/api/positions/:id", requirePermission("positions:edit"), asyncHandler(async (req, res) => {
  const existing = await prisma.position.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Position not found." });

  const nextTitle = typeof req.body?.title === "string" ? req.body.title.trim() : existing.title;
  const nextDescription = typeof req.body?.description === "string"
    ? req.body.description.trim().slice(0, 500)
    : existing.description || "";
  const nextMaxCandidates = req.body?.maxCandidates !== undefined
    ? normalizeMaxCandidates(req.body.maxCandidates)
    : existing.maxCandidates ?? null;
  const nextOrder = req.body?.order !== undefined && req.body?.order !== ""
    ? Number(req.body.order)
    : existing.order ?? 0;

  if (!nextTitle || nextTitle.length < 2) return res.status(400).json({ message: "Position title is required." });
  if (Number.isNaN(nextMaxCandidates)) {
    return res.status(400).json({ message: "Maximum candidates must be a whole number between 1 and 500 (or blank for unlimited)." });
  }
  if (!Number.isInteger(nextOrder) || nextOrder < 0) {
    return res.status(400).json({ message: "Display order must be 0 or higher." });
  }

  const allInElection = await prisma.position.findMany({ where: { electionId: existing.electionId } });
  if (
    nextTitle.toLowerCase() !== String(existing.title || "").trim().toLowerCase() &&
    allInElection.some((p) => p.id !== existing.id && String(p.title || "").trim().toLowerCase() === nextTitle.toLowerCase())
  ) {
    return res.status(409).json({ message: `Position "${nextTitle}" already exists in this election.` });
  }

  const electionCandidates = await prisma.candidate.findMany({ where: { electionId: existing.electionId } });
  const assignedCount = electionCandidates.filter(
    (c) => String(c.position || "").trim().toLowerCase() === String(existing.title || "").trim().toLowerCase()
  ).length;
  if (nextMaxCandidates !== null && nextMaxCandidates < assignedCount) {
    return res.status(400).json({
      message: `Cannot set maximum candidates to ${nextMaxCandidates} because ${assignedCount} candidate${assignedCount === 1 ? " is" : "s are"} already assigned.`,
    });
  }

  const renamed = nextTitle !== existing.title;
  const updated = await prisma.$transaction(async (tx) => {
    const pos = await tx.position.update({
      where: { id: existing.id },
      data: {
        title: nextTitle,
        description: nextDescription,
        maxCandidates: nextMaxCandidates,
        order: nextOrder,
      },
    });
    if (renamed) {
      await tx.candidate.updateMany({
        where: { electionId: existing.electionId, position: existing.title },
        data: { position: nextTitle },
      });
      await tx.vote.updateMany({
        where: { electionId: existing.electionId, position: existing.title },
        data: { position: nextTitle },
      });
    }
    return pos;
  });

  await invalidateCandidateCaches();
  await logAudit("Updated position", `${existing.title}${renamed ? ` renamed to ${nextTitle}` : ""}`);
  res.json(normalizePosition(updated));
}));

app.post("/api/positions/:id/assign-candidates", requirePermission("positions:assign"), asyncHandler(async (req, res) => {
  const existing = await prisma.position.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Position not found." });

  const candidateIds = Array.isArray(req.body?.candidateIds)
    ? [...new Set(req.body.candidateIds.map((id) => String(id || "").trim()).filter(Boolean))]
    : null;
  if (!candidateIds) {
    return res.status(400).json({ message: "candidateIds array is required." });
  }

  const electionCandidates = await prisma.candidate.findMany({ where: { electionId: existing.electionId } });
  const validIds = new Set(electionCandidates.map((c) => c.id));
  const invalid = candidateIds.filter((id) => !validIds.has(id));
  if (invalid.length) {
    return res.status(400).json({ message: "One or more selected candidates do not belong to this election." });
  }

  const existingTitleLower = String(existing.title || "").trim().toLowerCase();
  const alreadyAssignedIds = electionCandidates
    .filter((c) => String(c.position || "").trim().toLowerCase() === existingTitleLower)
    .map((c) => c.id);

  const combinedIds = [...new Set([...alreadyAssignedIds, ...candidateIds])];
  if (existing.maxCandidates !== null && combinedIds.length > existing.maxCandidates) {
    return res.status(400).json({
      message: `Position "${existing.title}" allows at most ${existing.maxCandidates} candidate${existing.maxCandidates === 1 ? "" : "s"}. Remove a candidate or increase the limit first.`,
    });
  }

  if (candidateIds.length) {
    await prisma.candidate.updateMany({
      where: { id: { in: candidateIds }, electionId: existing.electionId },
      data: { position: existing.title },
    });
  }

  await invalidateCandidateCaches();
  await logAudit("Assigned candidates", `${candidateIds.length} candidate(s) assigned to ${existing.title}`);
  res.json({ ok: true, assignedCount: combinedIds.length });
}));

app.delete("/api/positions/:id", requirePermission("positions:delete"), asyncHandler(async (req, res) => {
  const existing = await prisma.position.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Position not found." });

  const voteCount = await prisma.vote.count({
    where: { electionId: existing.electionId, position: existing.title },
  });
  if (voteCount > 0) {
    return res.status(409).json({
      message: `Cannot delete "${existing.title}" because ${voteCount} vote${voteCount === 1 ? " has" : "s have"} already been cast for it.`,
    });
  }

  const force = String(req.query.force || "").toLowerCase() === "true";
  const candidates = await prisma.candidate.findMany({
    where: { electionId: existing.electionId, position: existing.title },
  });
  if (candidates.length > 0 && !force) {
    return res.status(409).json({
      message: `Position "${existing.title}" has ${candidates.length} assigned candidate${candidates.length === 1 ? "" : "s"}. Reassign them or confirm deletion.`,
      candidateCount: candidates.length,
    });
  }

  await prisma.$transaction(async (tx) => {
    if (candidates.length > 0 && force) {
      await tx.candidate.deleteMany({
        where: { electionId: existing.electionId, position: existing.title },
      });
    }
    await tx.position.delete({ where: { id: existing.id } });
  });

  await invalidateCandidateCaches();
  await logAudit("Deleted position", `${existing.title} removed by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.get("/api/audit-logs", requirePermission("audit:view"), asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req);
  const type = String(req.query.type || "activity");
  const where =
    type === "login"
      ? { event: { contains: "login" } }
      : type === "security"
        ? { event: { contains: "Security" } }
        : undefined;
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: limit }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({ items, page, limit, total, totalPages: Math.ceil(total / limit) });
}));

app.get("/api/audit-logs/verify", requirePermission("audit:verify", "audit:view"), asyncHandler(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  await flushAuditLogs();
  const report = await verifyAuditChain(prisma);
  res.json(report);
}));

app.get("/api/candidates", requirePermission("candidates:view", "positions:view"), asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req);
  const electionId = typeof req.query.electionId === "string" ? req.query.electionId : undefined;
  const where = electionId ? { electionId } : undefined;
  const [items, total] = await Promise.all([
    prisma.candidate.findMany({
      where,
      orderBy: [{ electionId: "asc" }, { position: "asc" }, { createdAt: "asc" }],
      skip,
      take: limit,
    }),
    prisma.candidate.count({ where }),
  ]);
  res.json({ items: items.map(normalizeCandidate), page, limit, total, totalPages: Math.ceil(total / limit) });
}));

app.post("/api/candidates/import", requirePermission("candidates:import"), asyncHandler(async (req, res) => {
  const electionId = typeof req.body?.electionId === "string" ? req.body.electionId.trim() : "";
  const candidates = Array.isArray(req.body?.candidates) ? req.body.candidates : [];
  const updateExisting = req.body?.updateExisting !== false;

  if (!electionId) return res.status(400).json({ message: "Select a target election first." });
  if (!candidates.length) return res.status(400).json({ message: "Provide at least one candidate row to import." });
  if (candidates.length > 500) return res.status(400).json({ message: "Maximum 500 candidates per import batch." });

  const election = await prisma.election.findUnique({ where: { id: electionId } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  const result = await importCandidates(prisma, { electionId, candidates, updateExisting });
  await logAudit(
    "Imported candidates",
    `${result.createdCount} added, ${result.updatedCount} updated, ${result.skippedCount} skipped in ${election.title}`
  );
  res.status(201).json(result);
}));

app.post("/api/candidates", requirePermission("candidates:create"), asyncHandler(async (req, res) => {
  const { electionId, name, position, photoUrl = "", party = "" } = req.body;
  if (typeof electionId !== "string" || !electionId.trim()) return res.status(400).json({ message: "ElectionID is required." });
  if (typeof name !== "string" || !name.trim()) return res.status(400).json({ message: "Candidate name is required." });
  if (typeof position !== "string" || !position.trim()) return res.status(400).json({ message: "Position is required." });
  const cleanPhotoUrl = typeof photoUrl === "string" ? photoUrl.trim() : "";
  const cleanParty = typeof party === "string" ? party.trim() : "";
  if (cleanPhotoUrl && !isSafePhotoUrl(cleanPhotoUrl)) return res.status(400).json({ message: "Candidate photo must be an http(s) URL or image data URI." });

  const election = await prisma.election.findUnique({ where: { id: electionId.trim() } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  try {
    const candidate = await createCandidate(prisma, { electionId: electionId.trim(), name, position, photoUrl: cleanPhotoUrl, party: cleanParty });
    await logAudit("Created candidate", `${candidate.name} added to ${election.title}`);
    res.status(201).json(candidate);
  } catch (err) {
    if (err.code === "POSITION_FULL") {
      return res.status(err.status || 400).json({ message: err.message });
    }
    throw err;
  }
}));

app.patch("/api/candidates/:id", requirePermission("candidates:edit"), asyncHandler(async (req, res) => {
  const existing = await prisma.candidate.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Candidate not found." });

  const electionId = typeof req.body?.electionId === "string" && req.body.electionId.trim()
    ? req.body.electionId.trim()
    : existing.electionId;
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : existing.name;
  const position = typeof req.body?.position === "string" ? req.body.position.trim() : existing.position;
  const photoUrl = typeof req.body?.photoUrl === "string" ? req.body.photoUrl.trim() : existing.photoUrl;
  const party = typeof req.body?.party === "string" ? req.body.party.trim() : existing.party || "";

  if (!name) return res.status(400).json({ message: "Candidate name is required." });
  if (!position) return res.status(400).json({ message: "Position is required." });
  if (photoUrl && !isSafePhotoUrl(photoUrl)) return res.status(400).json({ message: "Candidate photo must be an http(s) URL or image data URI." });

  const election = await prisma.election.findUnique({ where: { id: electionId } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  try {
    const candidate = await updateCandidate(prisma, req.params.id, { electionId, name, position, photoUrl, party });
    await logAudit("Updated candidate", `${candidate.name} updated in ${election.title}`);
    res.json(candidate);
  } catch (err) {
    if (err.code === "POSITION_FULL") {
      return res.status(err.status || 400).json({ message: err.message });
    }
    throw err;
  }
}));

app.delete("/api/candidates/:id", requirePermission("candidates:delete"), asyncHandler(async (req, res) => {
  await deleteCandidate(prisma, req.params.id);
  await logAudit("Deleted candidate", `candidate ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.patch("/api/elections/:id/status", requirePermission("elections:manage"), asyncHandler(async (req, res) => {
  const now = new Date();
  await enforceElectionClosures(now);
  const existing = await prisma.election.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Election not found." });

  const status = normalizeStatus(req.body.status);
  const allowed = ["active", "paused", "ended", "draft"];
  if (!allowed.includes(status)) return res.status(400).json({ message: "Invalid election status." });

  const isSuperAdmin = Boolean(req.adminUser?.isSuperAdmin && req.adminUser?.roleType === ROLES.SUPER_ADMIN);
  if (status === "active" && isElectionPastEndTime(existing, now)) {
    if (!isSuperAdmin) {
      await logAudit(
        "Security: Unauthorized election reopen attempt",
        `Blocked non-Super Admin "${req.adminUser.username}" from reopening ended election "${existing.title}"`,
        {
          ipAddress: getAuditClientIp(req),
          endpoint: `PATCH /api/elections/${req.params.id}/status`,
          method: "PATCH",
          reason: "super_admin_required",
        }
      );
      return res.status(403).json({
        code: "SUPER_ADMIN_REQUIRED",
        message: "Only the Super Admin can extend an ended election's end date and time.",
      });
    }
    return res.status(400).json({
      code: "ELECTION_PAST_END_TIME",
      message: "This election has passed its end date and time. Edit the end date and time to extend and resume voting.",
    });
  }

  const statusUpdateData =
    status === "ended"
      ? { status, endedAt: now, endReason: "manual" }
      : { status, endedAt: null, endReason: null };

  const election = await prisma.election.update({ where: { id: req.params.id }, data: statusUpdateData });
  await Promise.all([
    cacheDelByPrefix("positions:"),
    cacheDelByPrefix("elections:"),
    cacheDelByPrefix("results:"),
  ]);
  await logAudit("Updated election", `${election.title} changed to ${status}`);
  if (status === "ended") {
    try {
      await generateAndSaveReconciliationReport(prisma, election.id, {
        generatedBy: req.adminUser,
        trigger: "manual_close",
      });
    } catch (err) {
      console.error("Failed to generate reconciliation report on manual close:", err?.message || err);
    }
  }
  const voteCount = await countDistinctElectionVoters(election.id);
  res.json({ ...toElectionSummary(election, voteCount), serverTime: now.toISOString() });
}));

app.get("/api/elections/:id/reconciliation-report", requireSuperAdmin, asyncHandler(async (req, res) => {
  await enforceElectionClosures();
  const election = await prisma.election.findUnique({ where: { id: req.params.id } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  const report = await prisma.reconciliationReport.findFirst({
    where: { electionId: election.id },
    orderBy: { generatedAt: "desc" },
  });
  if (!report) {
    return res.status(404).json({ message: "No reconciliation report has been generated for this election yet." });
  }
  res.setHeader("Cache-Control", "no-store, private");
  res.json(report);
}));

app.post("/api/elections/:id/reconciliation-report", requireSuperAdmin, asyncHandler(async (req, res) => {
  await enforceElectionClosures();
  const election = await prisma.election.findUnique({ where: { id: req.params.id } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  const report = await generateAndSaveReconciliationReport(prisma, election.id, {
    generatedBy: req.adminUser,
    trigger: "manual_regeneration",
  });
  await logAudit(
    "Generated reconciliation report",
    `Super Admin ${req.adminUser.username} generated reconciliation report (${report.reconciliationStatus}) for "${election.title}"`
  );
  res.setHeader("Cache-Control", "no-store, private");
  res.status(201).json(report);
}));

app.patch("/api/elections/:id", requirePermission("elections:edit"), asyncHandler(async (req, res) => {
  const now = new Date();
  await enforceElectionClosures(now);
  const existing = await prisma.election.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Election not found." });

  const title = typeof req.body?.title === "string" ? req.body.title.trim() : existing.title;
  if (!title) return res.status(400).json({ message: "Election title is required." });

  const description = typeof req.body?.description === "string"
    ? (req.body.description.trim() || "No description provided.")
    : existing.description;

  const parsedStart = parseElectionDate(req.body?.startTime, { fieldName: "start date and time" });
  if (!parsedStart.ok) return res.status(parsedStart.status).json({ message: parsedStart.message });
  const parsedEnd = parseElectionDate(req.body?.endTime, { fieldName: "end date and time" });
  if (!parsedEnd.ok) return res.status(parsedEnd.status).json({ message: parsedEnd.message });

  const startTime = parsedStart.provided ? parsedStart.date : existing.startTime;
  const endTime = parsedEnd.provided ? parsedEnd.date : existing.endTime;

  if (startTime && endTime && new Date(endTime).getTime() <= new Date(startTime).getTime()) {
    return res.status(400).json({ message: "Election end date and time must be after the start date and time." });
  }

  const endTimeChanged = parsedEnd.provided && hasEndTimeChanged(existing.endTime, endTime);
  const extending = endTimeChanged && isEndTimeExtension(existing.endTime, endTime);
  const editingEndedDeadline = endTimeChanged && (existing.status === "ended" || isElectionPastEndTime(existing, now));
  const isSuperAdmin = Boolean(req.adminUser?.isSuperAdmin && req.adminUser?.roleType === ROLES.SUPER_ADMIN);

  if ((extending || editingEndedDeadline) && !isSuperAdmin) {
    await logAudit(
      "Security: Unauthorized election extension attempt",
      `Blocked non-Super Admin "${req.adminUser.username}" (${req.adminUser.roleType}) from extending election "${existing.title}"`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: `PATCH /api/elections/${req.params.id}`,
        method: "PATCH",
        reason: "super_admin_required",
      }
    );
    return res.status(403).json({
      code: "SUPER_ADMIN_REQUIRED",
      message: "Only the Super Admin can extend an election's end date and time.",
    });
  }

  const nextStatus = endTimeChanged
    ? resolveStatusForUpdatedEndTime({ existing, nextEndTime: endTime, now })
    : existing.status;

  const statusChanged = nextStatus !== existing.status;
  const reopened = existing.status === "ended" && nextStatus === "active";
  const autoClosed = existing.status !== "ended" && nextStatus === "ended";

  const maxVotes = req.body?.maxVotes !== undefined
    ? Math.max(Number(req.body.maxVotes) || 1, 1)
    : existing.maxVotes;

  const updateData = {
    title,
    description,
    startTime,
    endTime,
    maxVotes,
    allowWriteIn: false,
    ...(statusChanged ? { status: nextStatus } : {}),
    ...(autoClosed ? { endedAt: now, endReason: "scheduled_end" } : {}),
    ...(reopened ? { endedAt: null, endReason: null } : {}),
  };

  const updated = await prisma.election.update({
    where: { id: req.params.id },
    data: updateData,
  });
  await Promise.all([
    invalidateCandidateCaches(),
    cacheDelByPrefix("results:"),
  ]);
  const hydrated = (await hydrateElectionsWithCandidates(prisma, [updated]))[0];
  const auditEvent = reopened
    ? "Extended and reopened election"
    : extending
      ? "Extended election"
      : autoClosed
        ? "Ended election"
        : "Updated election";
  const auditDetail = endTimeChanged
    ? `${updated.title} end time updated to ${endTime ? new Date(endTime).toISOString() : "none"} by ${req.adminUser.username}`
    : `election - ${updated.title}`;
  await logAudit(auditEvent, auditDetail);
  if (autoClosed) {
    try {
      await generateAndSaveReconciliationReport(prisma, updated.id, {
        generatedBy: req.adminUser,
        trigger: "scheduled_end_update",
      });
    } catch (err) {
      console.error("Failed to generate reconciliation report on end-time closure:", err?.message || err);
    }
  }
  const voteCount = await countDistinctElectionVoters(updated.id);
  res.json({
    ...toElectionSummary(hydrated, voteCount),
    serverTime: now.toISOString(),
    extended: extending,
    reopened,
    autoClosed,
  });
}));

app.delete("/api/elections/:id", requirePermission("elections:delete"), asyncHandler(async (req, res) => {
  await prisma.election.delete({ where: { id: req.params.id } });
  await invalidateCandidateCaches();
  await logAudit("Deleted election", `election ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

// Zero-DB-query lightweight SMS configuration status for UI banners/toolbars
app.get("/api/voters/sms-status", requirePermission("voters:view"), asyncHandler(async (_req, res) => {
  const smsConfig = getSmsConfigStatus();
  res.json({
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
  });
}));

app.get("/api/voters/participation", requirePermission("voters:view"), asyncHandler(async (req, res) => {
  const summaryOnly = req.query.summaryOnly === "1" || req.query.summaryOnly === "true";
  const listLimit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
  const [totalRegisteredVoters, verifiedVoters, votedCount, smsSentCount] = await Promise.all([
    prisma.voter.count(),
    prisma.voter.count({ where: { status: "Verified" } }),
    prisma.voter.count({ where: { hasVoted: true } }),
    prisma.voter.count({ where: { smsStatus: "sent" } }),
  ]);
  const notVotedCount = Math.max(totalRegisteredVoters - votedCount, 0);
  const smsConfig = getSmsConfigStatus();

  const [voted, notVoted] = summaryOnly
    ? [[], []]
    : await Promise.all([
        prisma.voter.findMany({
          where: { hasVoted: true },
          orderBy: { votedAt: "desc" },
          take: listLimit,
          select: {
            id: true,
            name: true,
            phone: true,
            status: true,
            hasVoted: true,
            votedAt: true,
            smsStatus: true,
          },
        }),
        prisma.voter.findMany({
          where: { hasVoted: false },
          orderBy: { createdAt: "desc" },
          take: listLimit,
          select: {
            id: true,
            name: true,
            phone: true,
            status: true,
            hasVoted: true,
            smsStatus: true,
          },
        }),
      ]);

  res.json({
    totalRegisteredVoters,
    verifiedVoters,
    votedCount,
    notVotedCount,
    turnoutPct: totalRegisteredVoters
      ? Number(((votedCount / totalRegisteredVoters) * 100).toFixed(1))
      : 0,
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    smsSentCount,
    voted,
    notVoted,
    truncated: !summaryOnly && (votedCount > listLimit || notVotedCount > listLimit),
  });
}));

app.post("/api/voters/send-verification-sms", requirePermission("voters:verify_sms"), asyncHandler(async (req, res) => {
  const mode = typeof req.body?.mode === "string" ? req.body.mode.trim() : "selected";
  const force = Boolean(req.body?.force);
  const rawIds = Array.isArray(req.body?.voterIds)
    ? req.body.voterIds.map((id) => String(id || "").trim()).filter(Boolean).slice(0, 200)
    : [];

  let targetWhere = null;
  if (mode === "all_voted_signed_off") {
    targetWhere = { hasVoted: true, accessRevoked: true };
  } else if (mode === "all_voted") {
    targetWhere = { hasVoted: true };
  } else {
    if (!rawIds.length) {
      return res.status(400).json({ message: "Select at least one voter to send verification SMS." });
    }
    targetWhere = { id: { in: rawIds } };
  }

  const targets = await prisma.voter.findMany({
    where: targetWhere,
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, phone: true },
  });

  if (!targets.length) {
    return res.status(400).json({ message: "No eligible voters matched for SMS verification." });
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let notConfigured = 0;
  const results = [];

  const { smsSenderId } = await getSmsSettings();
  for (const target of targets.slice(0, 200)) {
    const outcome = await dispatchVoterVerificationSms(prisma, target.id, {
      trigger: mode === "selected" ? "admin_manual" : "admin_bulk",
      force,
      senderId: smsSenderId,
      onAudit: logAudit,
    });
    if (outcome.skipped) skipped += 1;
    else if (outcome.status === "sent") sent += 1;
    else if (outcome.status === "not_configured") notConfigured += 1;
    else failed += 1;

    results.push({
      voterId: target.id,
      phone: target.phone,
      code: outcome.code,
      status: outcome.status,
      skipped: Boolean(outcome.skipped),
      sentAt: outcome.sentAt || null,
      error: outcome.error || null,
    });
  }

  const smsConfig = getSmsConfigStatus();
  res.json({
    sent,
    skipped,
    failed,
    notConfigured,
    totalTargeted: targets.length,
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    results,
  });
}));

const invalidateVoterCaches = async () => {
  await Promise.all([
    cacheDelByPrefix("voters:"),
    cacheDelByPrefix("broadcast:"),
    cacheDelByPrefix("podium:"),
    cacheDelByPrefix("dashboard:"),
    cacheDelByPrefix("results:"),
    cacheDelByPrefix("sms:"),
  ]);
};

const getVoterStatsCached = async () =>
  cached(
    "voters:stats",
    async () => {
      const [total, voted, verified, pending] = await Promise.all([
        prisma.voter.count(),
        prisma.voter.count({ where: { hasVoted: true } }),
        prisma.voter.count({ where: { status: "Verified" } }),
        prisma.voter.count({ where: { status: "Pending" } }),
      ]);
      const notVoted = Math.max(total - voted, 0);
      const turnoutPct = total ? Number(((voted / total) * 100).toFixed(1)) : 0;
      return { total, voted, notVoted, turnoutPct, verified, pending };
    },
    5
  );

const buildEnrichedVoterList = async (voters, voteVoterIdSet = null) => {
  if (!voters.length) return [];
  const pageIds = voters.map((v) => v.id).filter(Boolean);
  const activeSessions = pageIds.length
    ? await prisma.voterSession.findMany({
        where: { voterId: { in: pageIds }, expiresAt: { gt: new Date() } },
        select: { voterId: true, expiresAt: true },
      })
    : [];
  const sessionByVoterId = new Map();
  for (const s of activeSessions) {
    if (s.voterId) sessionByVoterId.set(s.voterId, s.expiresAt);
  }
  return voters.map((v) => {
    const activeExpiresAt = sessionByVoterId.get(v.id) || null;
    return {
      ...v,
      hasVoted: Boolean(v.hasVoted || voteVoterIdSet?.has(v.id)),
      hasActiveSession: Boolean(activeExpiresAt),
      activeSessionExpiresAt: activeExpiresAt ? new Date(activeExpiresAt).toISOString() : null,
      smsStatus: v.smsStatus || "not_sent",
      smsVerificationCode: v.smsVerificationCode || null,
      smsSentAt: v.smsSentAt || null,
      smsError: v.smsError || null,
      votedAt: v.votedAt || null,
      signedOffAt: v.signedOffAt || null,
    };
  });
};

app.get("/api/voters", requirePermission("voters:view", "cards:view"), asyncHandler(async (req, res) => {
  const wantsPaginated =
    req.query.paginated === "1" ||
    req.query.paginated === "true" ||
    req.query.page !== undefined ||
    req.query.pageSize !== undefined;

  const filter = typeof req.query.filter === "string"
    ? req.query.filter.trim().toLowerCase()
    : typeof req.query.participation === "string"
      ? req.query.participation.trim().toLowerCase()
      : "all";

  if (wantsPaginated) {
    const pageSize = Math.min(Math.max(Number(req.query.pageSize) || 25, 1), 150);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
    const allowedSort = new Set(["name", "phone", "status", "createdAt"]);
    const sortBy = typeof req.query.sortBy === "string" && allowedSort.has(req.query.sortBy)
      ? req.query.sortBy
      : "createdAt";
    const sortDir = String(req.query.sortDir || "desc").toLowerCase() === "asc" ? "asc" : "desc";

    const where = {};
    if (filter === "voted") where.hasVoted = true;
    else if (filter === "not_voted") where.hasVoted = false;
    else if (filter === "verified") where.status = "Verified";
    else if (filter === "pending") where.status = "Pending";

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { phone: { contains: search } },
        { secretCode: { contains: search } },
        { smsVerificationCode: { contains: search } },
      ];
    }

    const [total, stats] = await Promise.all([
      prisma.voter.count({ where }),
      getVoterStatsCached(),
    ]);
    const totalPages = Math.max(Math.ceil(total / pageSize), 1);
    const safePage = Math.min(page, totalPages);
    const skip = (safePage - 1) * pageSize;

    const voters = await prisma.voter.findMany({
      where,
      orderBy: { [sortBy]: sortDir },
      skip,
      take: pageSize,
    });
    const items = await buildEnrichedVoterList(voters);
    return res.json({
      items,
      total,
      page: safePage,
      pageSize,
      totalPages,
      stats,
    });
  }

  // Backward-compatible array response for callers without pagination (e.g. printable voter cards)
  const [voters, voteVoterRows] = await Promise.all([
    prisma.voter.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.vote.findMany({ select: { voterId: true } }),
  ]);
  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  const enriched = await buildEnrichedVoterList(voters, votedIds);

  if (filter === "voted") {
    return res.json(enriched.filter((v) => v.hasVoted));
  }
  if (filter === "not_voted") {
    return res.json(enriched.filter((v) => !v.hasVoted));
  }
  res.json(enriched);
}));

const getSmsAudienceCountsCached = async () =>
  cached(
    "sms:audience-counts",
    async () => {
      const [
        totalVoters,
        verified,
        verifiedNotVoted,
        verifiedWithActiveCode,
        verifiedNotVotedWithActiveCode,
      ] = await Promise.all([
        prisma.voter.count(),
        prisma.voter.count({ where: { status: "Verified" } }),
        prisma.voter.count({ where: { status: "Verified", hasVoted: false } }),
        prisma.voter.count({ where: { status: "Verified", accessRevoked: false } }),
        prisma.voter.count({ where: { status: "Verified", accessRevoked: false, hasVoted: false } }),
      ]);
      return {
        totalVoters,
        verified,
        verifiedNotVoted,
        verifiedWithActiveCode,
        verifiedNotVotedWithActiveCode,
      };
    },
    5
  );

app.get("/api/sms/broadcasts", requirePermission("sms:view", "sms:broadcast"), asyncHandler(async (_req, res) => {
  const [audienceCounts, broadcasts] = await Promise.all([
    getSmsAudienceCountsCached(),
    prisma.smsBroadcast.findMany({ orderBy: { createdAt: "desc" }, take: 25 }),
  ]);
  const smsConfig = getSmsConfigStatus();

  res.json({
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    webhookSecretConfigured: Boolean(smsConfig.webhookSecretConfigured),
    audienceCounts: {
      verified: audienceCounts.verified,
      verifiedNotVoted: audienceCounts.verifiedNotVoted,
      verifiedWithActiveCode: audienceCounts.verifiedWithActiveCode,
      verifiedNotVotedWithActiveCode: audienceCounts.verifiedNotVotedWithActiveCode,
    },
    broadcasts,
  });
}));

app.get("/api/sms/overview", requirePermission("sms:view", "sms:broadcast"), asyncHandler(async (req, res) => {
  const pageSize = Math.min(Math.max(Number(req.query.pageSize) || 25, 1), 100);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const filter = typeof req.query.filter === "string" ? req.query.filter.trim().toLowerCase() : "all";
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";

  const where = {};
  if (filter === "verified") where.status = "Verified";
  else if (filter === "verified_not_voted") {
    where.status = "Verified";
    where.hasVoted = false;
  } else if (filter === "pending") where.status = "Pending";
  else if (filter === "voted") where.hasVoted = true;

  if (search) {
    where.OR = [
      { name: { contains: search } },
      { phone: { contains: search } },
    ];
  }

  const [audienceCounts, voterTotal, broadcasts, deliveryLogs, smsSettings] = await Promise.all([
    getSmsAudienceCountsCached(),
    prisma.voter.count({ where }),
    prisma.smsBroadcast.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.smsDeliveryLog.findMany({ orderBy: { createdAt: "desc" }, take: 80 }),
    getSmsSettings(),
  ]);

  const totalPages = Math.max(Math.ceil(voterTotal / pageSize), 1);
  const safePage = Math.min(page, totalPages);
  const pageVoters = await prisma.voter.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (safePage - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      name: true,
      phone: true,
      status: true,
      hasVoted: true,
      accessRevoked: true,
      secretCode: true,
      smsStatus: true,
    },
  });

  const voters = pageVoters.map(({ secretCode, ...v }) => ({
    ...v,
    hasVoted: Boolean(v.hasVoted),
    hasActiveCode: Boolean(
      getVerifiedVoterActiveCode({
        status: v.status,
        accessRevoked: v.accessRevoked,
        secretCode,
      })
    ),
    smsStatus: v.smsStatus || "not_sent",
  }));
  const smsConfig = getSmsConfigStatus();

  res.json({
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    webhookSecretConfigured: Boolean(smsConfig.webhookSecretConfigured),
    senderId: smsSettings.smsSenderId,
    phoneBook: smsSettings.arkeselPhoneBook,
    webhookPath: "/api/webhooks/arkesel",
    audienceCounts,
    voters,
    votersPagination: {
      total: voterTotal,
      page: safePage,
      pageSize,
      totalPages,
    },
    broadcasts,
    deliveryLogs,
  });
}));

app.get("/api/sms/balance", requirePermission("sms:view", "sms:broadcast", "sms:configure"), asyncHandler(async (_req, res) => {
  const balance = await checkArkeselBalance();
  res.json(balance);
}));

app.put("/api/sms/config", requirePermission("sms:configure"), asyncHandler(async (req, res) => {
  const rawSender = typeof req.body?.smsSenderId === "string" ? req.body.smsSenderId : "";
  const rawBook = typeof req.body?.arkeselPhoneBook === "string" ? req.body.arkeselPhoneBook : "";
  const smsSenderId = sanitizeSenderId(rawSender);
  const arkeselPhoneBook = sanitizePhoneBook(rawBook);

  await prisma.setting.upsert({
    where: { singleton: "system" },
    update: { smsSenderId, arkeselPhoneBook },
    create: { smsSenderId, arkeselPhoneBook },
  });
  await invalidateSettingsCache();

  await logAudit(
    "Updated SMS settings",
    `Sender ID set to "${smsSenderId}", phone book "${arkeselPhoneBook}" by ${req.adminUser.username}`
  );

  res.json({ ok: true, senderId: smsSenderId, phoneBook: arkeselPhoneBook });
}));

app.post("/api/sms/contacts/sync", requirePermission("sms:configure"), asyncHandler(async (req, res) => {
  const smsSettings = await getSmsSettings();
  const phoneBook = sanitizePhoneBook(
    typeof req.body?.phoneBook === "string" ? req.body.phoneBook : smsSettings.arkeselPhoneBook
  );
  const rawIds = Array.isArray(req.body?.voterIds)
    ? req.body.voterIds.map((id) => String(id || "").trim()).filter(Boolean).slice(0, 500)
    : [];

  const targets = await prisma.voter.findMany({
    where: rawIds.length ? { id: { in: rawIds } } : { status: "Verified" },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, name: true, phone: true, status: true },
  });
  if (!targets.length) {
    return res.status(400).json({ message: "No voters matched to sync to Arkesel." });
  }

  let synced = 0;
  let failed = 0;
  let notConfigured = 0;
  let firstError = null;

  const chunkSize = 5;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const chunk = targets.slice(i, i + chunkSize);
    const outcomes = await Promise.all(
      chunk.map((voter) => syncContactToArkesel({ phone: voter.phone, name: voter.name, phoneBook }))
    );
    for (const outcome of outcomes) {
      if (outcome.status === "synced") synced += 1;
      else if (outcome.status === "not_configured") notConfigured += 1;
      else failed += 1;
      if (!firstError && outcome.error) firstError = outcome.error;
    }
  }

  await logAudit(
    "Synced Arkesel contacts",
    `${synced} synced, ${failed} failed, ${notConfigured} pending setup in "${phoneBook}" by ${req.adminUser.username}`
  );

  res.json({
    ok: true,
    phoneBook,
    totalTargeted: targets.length,
    synced,
    failed,
    notConfigured,
    error: firstError,
  });
}));

app.post("/api/sms/broadcast", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
  const rawTitle = typeof req.body?.title === "string" ? req.body.title : "";
  const rawMessage = typeof req.body?.message === "string" ? req.body.message : "";
  const audience = typeof req.body?.audience === "string" ? req.body.audience.trim() : "verified";
  const includeAccessCode = Boolean(req.body?.includeAccessCode);
  const includePortalUrl = Boolean(req.body?.includePortalUrl);
  const rawPortalUrl = typeof req.body?.portalUrl === "string" ? req.body.portalUrl.trim() : "";
  const fallbackBaseUrl = String(
    process.env.APP_URL ||
      `${req.get("x-forwarded-proto") || req.protocol || "https"}://${req.get("host") || ""}`
  ).replace(/\/+$/, "");
  const portalUrl = includePortalUrl
    ? rawPortalUrl || (fallbackBaseUrl ? `${fallbackBaseUrl}/login/voter` : "")
    : "";
  const scheduleAt = typeof req.body?.scheduleAt === "string" && req.body.scheduleAt.trim() ? req.body.scheduleAt.trim() : null;
  const voterIds = Array.isArray(req.body?.voterIds)
    ? req.body.voterIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];

  const safeMessage = sanitizeSmsBody(rawMessage, 480);
  if (!safeMessage || safeMessage.length < 5) {
    return res.status(400).json({ message: "Enter a message of at least 5 characters." });
  }
  if (!["verified", "verified_not_voted", "selected"].includes(audience)) {
    return res.status(400).json({ message: "Invalid target audience selected." });
  }
  if (audience === "selected" && !voterIds.length) {
    return res.status(400).json({ message: "Select at least one voter to message." });
  }

  const { smsSenderId } = await getSmsSettings();
  const outcome = await dispatchBulkBroadcastSms(prisma, {
    title: rawTitle,
    message: safeMessage,
    audience,
    voterIds,
    includeAccessCode,
    includePortalUrl,
    portalUrl,
    senderId: smsSenderId,
    scheduleAt,
    sentBy: req.adminUser?.name || req.adminUser?.username || "Super Admin",
    onAudit: logAudit,
  });

  if (!outcome.ok) {
    return res.status(outcome.status || 400).json({ message: outcome.message });
  }

  res.status(201).json(outcome);
}));

app.patch("/api/sms/broadcasts/:id", requirePermission("sms:edit"), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "").trim();
  const existing = await prisma.smsBroadcast.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ message: "SMS broadcast not found." });

  const updates = {};
  if (typeof req.body?.title === "string") {
    const safeTitle = sanitizeSmsBody(req.body.title, 100);
    if (!safeTitle) return res.status(400).json({ message: "Message label cannot be empty." });
    updates.title = safeTitle;
  }
  if (typeof req.body?.message === "string") {
    const safeMessage = sanitizeSmsBody(req.body.message, 480);
    if (safeMessage.length < 5) {
      return res.status(400).json({ message: "Message must be at least 5 characters." });
    }
    updates.message = safeMessage;
  }
  if (typeof req.body?.senderId === "string" && req.body.senderId.trim()) {
    updates.senderId = sanitizeSenderId(req.body.senderId);
  }
  if (req.body?.scheduledFor !== undefined) {
    if (!req.body.scheduledFor) {
      updates.scheduledFor = null;
    } else {
      const dt = new Date(String(req.body.scheduledFor));
      if (Number.isNaN(dt.getTime())) {
        return res.status(400).json({ message: "Invalid scheduled date and time." });
      }
      updates.scheduledFor = dt.toISOString();
    }
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ message: "No valid fields provided to update." });
  }

  const updated = await prisma.smsBroadcast.update({ where: { id }, data: updates });
  await logAudit(
    "Updated SMS broadcast",
    `"${updated.title || existing.title}" edited by ${req.adminUser.username}`
  );
  res.json(updated);
}));

app.delete("/api/sms/broadcasts/:id", requirePermission("sms:delete"), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "").trim();
  const existing = await prisma.smsBroadcast.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ message: "SMS broadcast not found." });

  await prisma.smsBroadcast.delete({ where: { id } });
  const linkedLogs = await prisma.smsDeliveryLog.deleteMany({ where: { broadcastId: id } });
  await logAudit(
    "Deleted SMS broadcast",
    `"${existing.title || "Broadcast"}" and ${linkedLogs.count || 0} delivery log(s) deleted by ${req.adminUser.username}`
  );
  res.json({ ok: true, id, deletedLogs: linkedLogs.count || 0 });
}));

const ALLOWED_SMS_STATUSES = new Set([
  "delivered",
  "sent",
  "scheduled",
  "failed",
  "expired",
  "pending",
  "not_configured",
]);

app.patch("/api/sms/logs/:id", requirePermission("sms:edit"), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "").trim();
  const existing = await prisma.smsDeliveryLog.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ message: "SMS delivery record not found." });

  const updates = {};
  if (typeof req.body?.recipientName === "string") {
    updates.recipientName = sanitizeSmsBody(req.body.recipientName, 120) || "Recipient";
  }
  if (typeof req.body?.phone === "string") {
    const safePhone = sanitizeSmsBody(req.body.phone, 40);
    if (!safePhone) return res.status(400).json({ message: "Phone number cannot be empty." });
    updates.phone = safePhone;
  }
  if (typeof req.body?.preview === "string") {
    const safePreview = sanitizeSmsBody(req.body.preview, 480);
    if (!safePreview) return res.status(400).json({ message: "Message text cannot be empty." });
    updates.preview = safePreview;
  }
  if (typeof req.body?.status === "string") {
    const normalized = req.body.status.trim().toLowerCase();
    if (!ALLOWED_SMS_STATUSES.has(normalized)) {
      return res.status(400).json({ message: "Invalid delivery status." });
    }
    updates.status = normalized;
  }
  if (req.body?.scheduledFor !== undefined) {
    if (!req.body.scheduledFor) {
      updates.scheduledFor = null;
    } else {
      const dt = new Date(String(req.body.scheduledFor));
      if (Number.isNaN(dt.getTime())) {
        return res.status(400).json({ message: "Invalid scheduled date and time." });
      }
      updates.scheduledFor = dt.toISOString();
    }
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ message: "No valid fields provided to update." });
  }

  const updated = await prisma.smsDeliveryLog.update({ where: { id }, data: updates });
  await logAudit(
    "Updated SMS record",
    `Delivery record for ${updated.recipientName || existing.recipientName || "recipient"} edited by ${req.adminUser.username}`
  );
  res.json(updated);
}));

app.delete("/api/sms/logs/:id", requirePermission("sms:delete"), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "").trim();
  const existing = await prisma.smsDeliveryLog.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ message: "SMS delivery record not found." });

  await prisma.smsDeliveryLog.delete({ where: { id } });
  await logAudit(
    "Deleted SMS record",
    `Delivery record for ${existing.recipientName || "recipient"} deleted by ${req.adminUser.username}`
  );
  res.json({ ok: true, id });
}));

app.post("/api/voters", requirePermission("voters:create"), asyncHandler(async (req, res) => {
  const { name, phone, status = "Verified" } = req.body;
  if (!name?.trim() || !phone?.trim()) return res.status(400).json({ message: "Name and phone are required." });

  const voter = await prisma.voter.create({
    data: { name: name.trim(), phone: phone.trim(), status, secretCode: generateVoterCode(), accessRevoked: false },
  });
  await invalidateVoterCaches();
  await logAudit("Added voter", `${voter.name} was registered`);
  res.status(201).json(voter);
}));

// Durable Background Voter Import Jobs (supports controlled 500-1,000 row batches, progress polling, retries, and serverless ticks)
app.get("/api/voters/import/jobs", requirePermission("voters:import", "voters:view"), asyncHandler(async (_req, res) => {
  const jobs = await prisma.voterImportJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 15,
  });
  res.json(jobs.map(serializeImportJob));
}));

app.post("/api/voters/import/jobs", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const fileName = typeof req.body?.fileName === "string" ? req.body.fileName.trim() : "voters.csv";
  const defaultStatus = String(req.body?.defaultStatus || "Verified").trim().toLowerCase() === "pending"
    ? "Pending"
    : "Verified";
  const totalExpected = Math.max(0, Math.min(Number(req.body?.totalExpected) || 0, 500_000));
  const job = await createImportJob(prisma, {
    fileName,
    defaultStatus,
    totalExpected,
    createdBy: req.adminUser?.username || "admin",
  });
  res.status(201).json(serializeImportJob(job));
}));

app.get("/api/voters/import/jobs/:jobId", requirePermission("voters:import", "voters:view"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) return res.status(404).json({ message: "Import job not found." });

  // Serverless environments (e.g. Vercel) do not guarantee background timers stay alive across requests.
  // Allow polling to safely drain one pending batch if work remains queued.
  if (process.env.VERCEL === "1" && (job.status === "queued" || job.status === "processing")) {
    await processPendingImportBatches(prisma, {
      jobId,
      maxBatches: 1,
      onCacheInvalidate: invalidateVoterCaches,
      onAudit: logAudit,
    });
  }

  const latest = await syncImportJobStats(prisma, jobId, { onAudit: logAudit });
  res.json(serializeImportJob(latest || job));
}));

app.post("/api/voters/import/jobs/:jobId/batches", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const batchIndex = Number(req.body?.batchIndex);
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length || rows.length > IMPORT_BATCH_SIZE_MAX) {
    return res.status(400).json({
      message: `Each batch must contain between 1 and ${IMPORT_BATCH_SIZE_MAX} voter rows.`,
    });
  }

  const result = await enqueueImportBatch(prisma, { jobId, batchIndex, rows });
  // Process immediately on serverless or kick background worker on long-lived Node servers.
  if (process.env.VERCEL !== "1") {
    triggerVoterImportTick();
  }
  res.status(202).json({
    ok: true,
    jobId,
    batchIndex,
    duplicate: Boolean(result.duplicate),
    status: result.batch?.status || "pending",
  });
}));

app.post("/api/voters/import/jobs/:jobId/finalize", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const totalBatches = Number(req.body?.totalBatches);
  const totalExpected = Number(req.body?.totalExpected);
  const job = await finalizeImportJob(
    prisma,
    jobId,
    { totalBatches, totalExpected },
    { onAudit: logAudit }
  );

  if (process.env.VERCEL === "1") {
    await processPendingImportBatches(prisma, {
      jobId,
      maxBatches: 2,
      onCacheInvalidate: invalidateVoterCaches,
      onAudit: logAudit,
    });
    const updated = await syncImportJobStats(prisma, jobId, { onAudit: logAudit });
    return res.json(serializeImportJob(updated || job));
  }

  triggerVoterImportTick();
  res.json(serializeImportJob(job));
}));

app.post("/api/voters/import/jobs/:jobId/tick", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) return res.status(404).json({ message: "Import job not found." });

  if (
    job.status === "stopped" ||
    job.stopRequested ||
    job.status === "cancelled" ||
    job.cancelRequested
  ) {
    const latest = await syncImportJobStats(prisma, jobId, { onAudit: logAudit });
    return res.json(serializeImportJob(latest || job));
  }

  await processPendingImportBatches(prisma, {
    jobId,
    maxBatches: 2,
    onCacheInvalidate: invalidateVoterCaches,
    onAudit: logAudit,
  });
  const latest = await syncImportJobStats(prisma, jobId, { onAudit: logAudit });
  res.json(serializeImportJob(latest || job));
}));

app.post("/api/voters/import/jobs/:jobId/stop", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const stopped = await stopImportJob(prisma, jobId, {
    stoppedBy: req.adminUser?.username || "admin",
    onAudit: logAudit,
  });
  await invalidateVoterCaches();
  res.json(serializeImportJob(stopped));
}));

app.post("/api/voters/import/jobs/:jobId/resume", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const resumed = await resumeImportJob(prisma, jobId, {
    resumedBy: req.adminUser?.username || "admin",
    onAudit: logAudit,
  });
  if (process.env.VERCEL === "1") {
    await processPendingImportBatches(prisma, {
      jobId,
      maxBatches: 2,
      onCacheInvalidate: invalidateVoterCaches,
      onAudit: logAudit,
    });
    const latest = await syncImportJobStats(prisma, jobId, { onAudit: logAudit });
    return res.json(serializeImportJob(latest || resumed));
  }
  triggerVoterImportTick();
  res.json(serializeImportJob(resumed));
}));

app.post("/api/voters/import/jobs/:jobId/cancel", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const cancelled = await cancelImportJob(prisma, jobId, {
    cancelledBy: req.adminUser?.username || "admin",
    onAudit: logAudit,
  });
  await invalidateVoterCaches();
  res.json(serializeImportJob(cancelled));
}));

app.post("/api/voters/import/jobs/:jobId/retry", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const jobId = String(req.params.jobId || "").trim();
  const job = await retryFailedImportJob(prisma, jobId, { onAudit: logAudit });
  if (process.env.VERCEL === "1") {
    await processPendingImportBatches(prisma, {
      jobId,
      maxBatches: 2,
      onCacheInvalidate: invalidateVoterCaches,
      onAudit: logAudit,
    });
    const latest = await syncImportJobStats(prisma, jobId, { onAudit: logAudit });
    return res.json(serializeImportJob(latest || job));
  }
  triggerVoterImportTick();
  res.json(serializeImportJob(job));
}));

// Fast bulkWrite direct import (preserves backward compatibility for API callers)
app.post("/api/voters/import", requirePermission("voters:import"), asyncHandler(async (req, res) => {
  const voters = Array.isArray(req.body.voters) ? req.body.voters : [];
  if (!voters.length) {
    return res.status(400).json({ message: "No voter records provided." });
  }
  if (voters.length > 50_000) {
    return res.status(400).json({
      message: "Large imports exceeding 50,000 rows must use the chunked import job endpoints.",
    });
  }
  const defaultStatus = String(req.body?.defaultStatus || "Pending").trim().toLowerCase() === "verified"
    ? "Verified"
    : "Pending";
  const summary = await runFastDirectVoterImport(prisma, voters, {
    defaultStatus,
    onCacheInvalidate: invalidateVoterCaches,
  });

  await logAudit(
    "Imported voters",
    `${summary.insertedCount} added, ${summary.updatedCount} updated, ${summary.duplicateCount} duplicates, ${summary.errorCount} errors`
  );
  res.status(201).json(summary);
}));

app.post("/api/voters/:id/revoke-session", requirePermission("voters:approve", "voters:regenerate"), asyncHandler(async (req, res) => {
  const voter = await prisma.voter.findUnique({ where: { id: req.params.id } });
  if (!voter) return res.status(404).json({ message: "Voter not found." });
  const result = await revokeAllSessionsForVoter(prisma, req.params.id);
  await logAudit(
    "Admin revoked voter session",
    `Ended active session (${result.count}) for ${voter.name} by ${req.adminUser.username}`
  );
  res.json({ ok: true, revoked: result.count });
}));

app.patch("/api/voters/:id/regenerate", requirePermission("voters:regenerate"), asyncHandler(async (req, res) => {
  const voter = await prisma.voter.update({
    where: { id: req.params.id },
    data: { secretCode: generateVoterCode(), accessRevoked: false },
  });
  await revokeAllSessionsForVoter(prisma, req.params.id);
  await logAudit("Regenerated voter code", `${voter.name} received a new secret code`);
  res.json({ ...voter, hasActiveSession: false, activeSessionExpiresAt: null });
}));

app.patch("/api/voters/:id", requirePermission("voters:edit", "voters:approve"), asyncHandler(async (req, res) => {
  const existing = await prisma.voter.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Voter not found." });

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : existing.name;
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : existing.phone;
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : existing.status;

  if (
    status !== existing.status &&
    !req.adminUser.isSuperAdmin &&
    !hasPermission(req.adminUser.permissions, "voters:approve")
  ) {
    return res.status(403).json({
      message: "You do not have permission to verify or change voter approval status.",
    });
  }
  if (
    (name !== existing.name || phone !== existing.phone) &&
    !req.adminUser.isSuperAdmin &&
    !hasPermission(req.adminUser.permissions, "voters:edit")
  ) {
    return res.status(403).json({
      message: "You do not have permission to edit voter profile details.",
    });
  }

  if (!name || !phone) {
    return res.status(400).json({ message: "Name and phone are required." });
  }
  const allowedStatuses = ["Verified", "Pending"];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ message: "Invalid voter status." });
  }

  const updated = await prisma.voter.update({
    where: { id: req.params.id },
    data: { name, phone, status },
  });
  if (status !== "Verified") {
    await revokeAllSessionsForVoter(prisma, req.params.id);
  }
  await logAudit("Updated voter", `${updated.name} record updated`);
  await invalidateVoterCaches();
  res.json(
    status !== "Verified"
      ? { ...updated, hasActiveSession: false, activeSessionExpiresAt: null }
      : updated
  );
}));

app.post("/api/voters/bulk-update", requirePermission("voters:approve"), asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : "";
  if (!ids.length) return res.status(400).json({ message: "Select at least one voter to update." });
  if (!["Verified", "Pending"].includes(status)) {
    return res.status(400).json({ message: "Invalid voter status." });
  }

  const result = await prisma.voter.updateMany({ where: { id: { in: ids } }, data: { status } });
  if (status !== "Verified") {
    await revokeAllSessionsForVoters(prisma, ids);
  }
  await invalidateVoterCaches();
  await logAudit("Updated voters", `${result.count} voter records set to ${status}`);
  res.json({ updated: result.count, status });
}));

app.post("/api/voters/bulk-delete", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? Array.from(
        new Set(
          req.body.ids
            .map((id) => (typeof id === "string" ? id.trim() : ""))
            .filter(Boolean)
        )
      )
    : [];
  if (!ids.length) return res.status(400).json({ message: "Select at least one voter to delete." });

  const result = await prisma.voter.deleteMany({ where: { id: { in: ids } } });
  await revokeAllSessionsForVoters(prisma, ids);
  await invalidateVoterCaches();
  await logAudit("Deleted voters", `${result.count} voter records deleted by ${req.adminUser.username}`);
  res.json({ deleted: result.count });
}));

app.post("/api/voters/delete-all", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  if (req.body?.confirm !== true) {
    return res.status(400).json({ message: "Confirmation is required to delete all voters." });
  }

  const result = await prisma.voter.deleteMany({ where: {} });
  await prisma.voterSession.deleteMany({ where: {} }).catch(() => {});
  await invalidateVoterCaches();
  await logAudit("Deleted all voters", `${result.count} voter records deleted by ${req.adminUser.username}`);
  res.json({ deleted: result.count });
}));

app.delete("/api/voters/:id", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  await prisma.voter.delete({ where: { id: req.params.id } });
  await revokeAllSessionsForVoter(prisma, req.params.id);
  await invalidateVoterCaches();
  await logAudit("Deleted voter", `voter ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.get("/api/results", requirePermission("results:view", "results:export"), asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  await enforceElectionClosures();
  const settings = await getSystemSettings();
  const broadcastVisibilityMode = normalizeBroadcastVisibilityMode(settings?.broadcastVisibilityMode);
  const isConfidential = broadcastVisibilityMode === "confidential";

  if (isConfidential) {
    const payload = await cached(
      "results:confidential",
      async () => {
        const [rawElections, totalRegisteredVoters, totalVoters, votersVoted] = await Promise.all([
          prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
          prisma.voter.count(),
          prisma.voter.count({ where: { status: "Verified" } }),
          prisma.voter.count({ where: { status: "Verified", hasVoted: true } }),
        ]);
        const denominator = totalVoters || totalRegisteredVoters;
        const turnoutPct = denominator ? Number(((votersVoted / denominator) * 100).toFixed(1)) : 0;

        return rawElections.map((election) => ({
          id: election.id,
          title: election.title,
          description: election.description,
          status: election.status,
          startTime: election.startTime || null,
          endTime: election.endTime || null,
          endedAt: election.endedAt || null,
          createdAt: election.createdAt || null,
          broadcastVisibilityMode: "confidential",
          totalRegisteredVoters,
          totalVoters,
          votersVoted,
          electionBallotsCast: votersVoted,
          positionVotesCast: 0,
          votesCast: votersVoted,
          turnoutPct,
          candidates: [],
        }));
      },
      3
    );
    return res.json(payload);
  }

  const voterId = typeof req.query.voterId === "string" ? req.query.voterId : null;

  const [rawElections, totalRegisteredVoters, totalVoters, voteGroups, electionDistinctRows, voterElectionRows] =
    await Promise.all([
      prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.voter.count(),
      prisma.voter.count({ where: { status: "Verified" } }),
      prisma.vote.groupBy({
        by: ["electionId", "candidateId"],
        _count: { _all: true },
      }),
      prisma.vote.countDistinctVotersByElection(),
      voterId
        ? prisma.vote.findMany({
            where: { voterId },
            select: { electionId: true },
          })
        : Promise.resolve([]),
    ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);

  const countsByElection = new Map();
  for (const row of voteGroups) {
    if (!countsByElection.has(row.electionId)) countsByElection.set(row.electionId, new Map());
    countsByElection.get(row.electionId).set(row.candidateId, row._count._all);
  }

  const votersByElectionCount = new Map();
  for (const row of electionDistinctRows || []) {
    if (row.electionId) votersByElectionCount.set(row.electionId, Number(row.count || 0));
  }

  const votedElectionIds = new Set(voterElectionRows.map((v) => v.electionId));

  const results = elections.map((election) => {
    const perCandidate = countsByElection.get(election.id) || new Map();
    const rawCandidates = (Array.isArray(election.candidates) ? election.candidates : []).map((candidate) => ({
      ...candidate,
      votes: perCandidate.get(candidate.id) || 0,
    }));
    const totalCandidateVotes = rawCandidates.reduce((sum, candidate) => sum + candidate.votes, 0);
    const totalByPosition = new Map();
    for (const candidate of rawCandidates) {
      const posKey = String(candidate.position || "General").trim().toLowerCase();
      totalByPosition.set(posKey, (totalByPosition.get(posKey) || 0) + candidate.votes);
    }
    const candidates = rawCandidates.map((candidate) => {
      const posKey = String(candidate.position || "General").trim().toLowerCase();
      const positionTotalVotes = totalByPosition.get(posKey) || 0;
      return {
        ...candidate,
        sharePct:
          positionTotalVotes > 0 ? Number(((candidate.votes / positionTotalVotes) * 100).toFixed(1)) : 0,
      };
    });
    const votersVoted = votersByElectionCount.get(election.id) || 0;
    const denominator = totalRegisteredVoters || totalVoters;

    return {
      ...election,
      broadcastVisibilityMode: "live_results",
      totalRegisteredVoters,
      totalVoters,
      votersVoted,
      electionBallotsCast: votersVoted,
      positionVotesCast: totalCandidateVotes,
      votesCast: votersVoted,
      turnoutPct: denominator ? Number(((votersVoted / denominator) * 100).toFixed(1)) : 0,
      candidates,
      ...(voterId ? { hasVoted: votedElectionIds.has(election.id) } : {}),
    };
  });

  res.json(results);
}));

app.get("/api/results/verify", requirePermission("results:verify", "results:view", "results:export"), asyncHandler(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  await enforceElectionClosures();
  const settings = await getSystemSettings();
  if (normalizeBroadcastVisibilityMode(settings?.broadcastVisibilityMode) === "confidential") {
    return res.status(403).json({
      code: "CONFIDENTIAL_MODE_ACTIVE",
      message: "Verification tally receipts are hidden while Confidential Voting Mode is active.",
    });
  }
  const [rawElections, voteGroups] = await Promise.all([
    prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.vote.groupBy({
      by: ["electionId", "candidateId"],
      _count: { _all: true },
    }),
  ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);
  const countsByElection = new Map();
  for (const row of voteGroups) {
    if (!countsByElection.has(row.electionId)) countsByElection.set(row.electionId, new Map());
    countsByElection.get(row.electionId).set(row.candidateId, row._count._all);
  }
  const enriched = elections.map((election) => {
    const perCandidate = countsByElection.get(election.id) || new Map();
    return {
      ...election,
      candidates: (Array.isArray(election.candidates) ? election.candidates : []).map((candidate) => ({
        ...candidate,
        votes: perCandidate.get(candidate.id) || 0,
      })),
    };
  });
  res.json(buildResultsVerificationReceipt(enriched));
}));

app.get("/api/positions/active", requireAuthorizedDevice, requireVoterSession, asyncHandler(async (req, res) => {
  const now = new Date();
  await enforceElectionClosures(now);
  const requestedVoterId = typeof req.query.voterId === "string" ? req.query.voterId.trim() : "";
  if (requestedVoterId && requestedVoterId !== req.voterSession.voterId) {
    return res.status(403).json({
      code: "VOTER_SESSION_MISMATCH",
      message: "Active session does not match the requested voter.",
    });
  }
  const voterId = req.voterSession.voterId;
  const positions = await getActivePositions(prisma, { now });
  const existingVotes = positions.length
    ? await prisma.vote.findMany({
        where: { voterId, electionId: { in: [...new Set(positions.map((position) => position.electionId))] } },
        select: { electionId: true, position: true },
      })
    : [];
  const votedKeys = new Set(existingVotes.map((vote) => `${vote.electionId}:${vote.position}`));
  res.json(
    positions.map((position) => ({
      positionId: position.id,
      electionId: position.electionId,
      title: position.title,
      description: position.description,
      status: position.status,
      endTime: position.endTime || null,
      serverTime: now.toISOString(),
      hasVoted: votedKeys.has(`${position.electionId}:${position.title}`),
      candidates: Array.isArray(position.candidates) ? position.candidates : [],
    }))
  );
}));

app.get("/api/results/podium", requirePermission("results:view", "results:broadcast", "dashboard:view"), asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  await enforceElectionClosures();
  const settings = await getSystemSettings();
  const broadcastVisibilityMode = normalizeBroadcastVisibilityMode(settings?.broadcastVisibilityMode);
  const positionId = typeof req.query.positionId === "string" ? req.query.positionId : null;
  const cacheKey = `podium:${broadcastVisibilityMode}:${positionId || "all"}`;
  const payload = await cached(
    cacheKey,
    async () => {
      if (broadcastVisibilityMode === "confidential") {
        return buildConfidentialPodiumResults(prisma, { positionId });
      }
      const podium = await buildPodiumResults(prisma, { positionId });
      return podium.map((row) => ({
        ...row,
        broadcastVisibilityMode: "live_results",
      }));
    },
    3
  );
  res.json(payload);
}));

app.get(
  "/api/broadcast/mode",
  requirePermission("results:view", "results:broadcast", "dashboard:view", "settings:view"),
  asyncHandler(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store, private");
    const settings = await getSystemSettings();
    const broadcastVisibilityMode = normalizeBroadcastVisibilityMode(settings?.broadcastVisibilityMode);
    res.json({
      broadcastVisibilityMode,
      isConfidential: broadcastVisibilityMode === "confidential",
      serverTime: new Date().toISOString(),
    });
  })
);

app.put(
  "/api/broadcast/mode",
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store, private");
    const { admin, csrfFailed } = await resolveAdminSession(req);
    if (csrfFailed) {
      return res.status(403).json({
        message: "Request origin could not be verified. Please refresh and try again.",
        code: "CSRF_REJECTED",
      });
    }
    if (!admin) {
      return res.status(401).json({
        message: "Your administrator session has expired. Please sign in again.",
        code: "AUTH_REQUIRED",
      });
    }
    if (!admin.isSuperAdmin || admin.roleType !== ROLES.SUPER_ADMIN) {
      await logAudit(
        "Security: Unauthorized broadcast mode change attempt",
        `Blocked non-Super Admin "${admin.username}" (${admin.roleType}) from changing Broadcast Visibility Mode`,
        {
          ipAddress: getAuditClientIp(req),
          endpoint: "PUT /api/broadcast/mode",
          method: "PUT",
          reason: "super_admin_required",
          mandatory: true,
        }
      );
      return res.status(403).json({
        message: "Access denied. Only the Super Admin can change the Broadcast Visibility Mode.",
        code: "SUPER_ADMIN_REQUIRED",
      });
    }

    const rawMode =
      typeof req.body?.broadcastVisibilityMode === "string"
        ? req.body.broadcastVisibilityMode.trim()
        : typeof req.body?.mode === "string"
          ? req.body.mode.trim()
          : "";
    if (!BROADCAST_VISIBILITY_MODES.has(rawMode)) {
      return res.status(400).json({
        message: "Mode must be either 'live_results' or 'confidential'.",
      });
    }

    const previousSettings = await getSystemSettings();
    const prevMode = normalizeBroadcastVisibilityMode(previousSettings?.broadcastVisibilityMode);
    await prisma.setting.upsert({
      where: { singleton: "system" },
      update: { broadcastVisibilityMode: rawMode },
      create: { broadcastVisibilityMode: rawMode },
    });
    await Promise.all([
      invalidateSettingsCache(),
      cacheDelByPrefix("results:"),
      cacheDelByPrefix("podium:"),
      cacheDelByPrefix("broadcast:"),
      cacheDelByPrefix("dashboard:"),
    ]);

    if (prevMode !== rawMode) {
      await logAudit(
        rawMode === "confidential"
          ? "Security: Confidential voting broadcast enabled"
          : "Security: Live election results broadcast enabled",
        `Super Admin ${admin.username} switched broadcast visibility mode from "${prevMode}" to "${rawMode}"`,
        {
          ipAddress: getAuditClientIp(req),
          endpoint: "PUT /api/broadcast/mode",
          method: "PUT",
          reason: rawMode === "confidential" ? "broadcast_confidential_enabled" : "broadcast_live_results_enabled",
          mandatory: true,
        }
      );
    }

    res.json({
      broadcastVisibilityMode: rawMode,
      isConfidential: rawMode === "confidential",
      serverTime: new Date().toISOString(),
    });
  })
);

app.get(
  "/api/broadcast/participation",
  requirePermission("results:participation", "results:view", "results:broadcast", "dashboard:view"),
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store, private");
    const now = new Date();
    await enforceElectionClosures(now);

    const pageSize = Math.min(Math.max(Number(req.query.pageSize) || 50, 1), 150);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const filter = typeof req.query.filter === "string" ? req.query.filter.trim().toLowerCase() : "all";
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";

    const summary = await cached(
      "broadcast:participation:summary",
      async () => {
        const [settings, eligibleVoters, ballotsCast, elections] = await Promise.all([
          getSystemSettings(),
          prisma.voter.count({ where: { status: "Verified" } }),
          prisma.voter.count({ where: { status: "Verified", hasVoted: true } }),
          prisma.election.findMany({
            select: {
              id: true,
              title: true,
              status: true,
              startTime: true,
              endTime: true,
              endedAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          }),
        ]);
        const broadcastVisibilityMode = normalizeBroadcastVisibilityMode(settings?.broadcastVisibilityMode);
        const remainingBallots = Math.max(eligibleVoters - ballotsCast, 0);
        const turnoutPct = eligibleVoters > 0 ? Number(((ballotsCast / eligibleVoters) * 100).toFixed(1)) : 0;

        const activeWithEnd = elections
          .filter((e) => e.status === "active" && e.endTime)
          .sort((a, b) => new Date(a.endTime).getTime() - new Date(b.endTime).getTime());
        const primaryElection =
          activeWithEnd[0] ||
          elections.find((e) => e.status === "active") ||
          elections.find((e) => e.status === "paused") ||
          elections.find((e) => e.status === "ended") ||
          elections[0] ||
          null;

        return {
          broadcastVisibilityMode,
          isConfidential: broadcastVisibilityMode === "confidential",
          eligibleVoters,
          ballotsCast,
          remainingBallots,
          turnoutPct,
          election: primaryElection
            ? {
                id: primaryElection.id,
                title: primaryElection.title,
                status: primaryElection.status,
                startTime: primaryElection.startTime ? new Date(primaryElection.startTime).toISOString() : null,
                endTime: primaryElection.endTime ? new Date(primaryElection.endTime).toISOString() : null,
                endedAt: primaryElection.endedAt ? new Date(primaryElection.endedAt).toISOString() : null,
              }
            : null,
        };
      },
      3
    );

    // Strictly query verified voters' participation status and timestamp ONLY.
    // Never touch vote selections, candidates, positions, emails, phones, or secret codes.
    const where = { status: "Verified" };
    if (filter === "voted") where.hasVoted = true;
    else if (filter === "not_voted") where.hasVoted = false;
    if (search) where.name = { contains: search };

    const matchingTotal =
      !search && filter === "all"
        ? summary.eligibleVoters
        : !search && filter === "voted"
          ? summary.ballotsCast
          : !search && filter === "not_voted"
            ? summary.remainingBallots
            : await prisma.voter.count({ where });

    const totalPages = Math.max(Math.ceil(matchingTotal / pageSize), 1);
    const safePage = Math.min(page, totalPages);
    const pageRows = await prisma.voter.findMany({
      where,
      orderBy: [{ hasVoted: "desc" }, { votedAt: "desc" }, { name: "asc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: { id: true, name: true, hasVoted: true, votedAt: true },
    });

    const voters = pageRows.map((voter) => {
      const hasVoted = Boolean(voter.hasVoted);
      return {
        id: voter.id,
        name: voter.name,
        hasVoted,
        statusLabel: hasVoted ? "Voted" : "Not Yet Voted",
        votedAt: hasVoted && voter.votedAt ? new Date(voter.votedAt).toISOString() : null,
      };
    });

    res.json({
      ...summary,
      serverTime: now.toISOString(),
      voters,
      pagination: {
        total: matchingTotal,
        page: safePage,
        pageSize,
        totalPages,
      },
    });
  })
);

app.post("/api/ballots/confirm", requireAuthorizedDevice, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const voterId = typeof req.body?.voterId === "string" ? req.body.voterId.trim() : "";
  const submissionId = typeof req.body?.submissionId === "string" ? req.body.submissionId.trim() : null;
  const secretCode = typeof req.body?.secretCode === "string" ? req.body.secretCode.trim() : null;

  if (!voterId) {
    return res.status(400).json({ message: "voterId is required." });
  }

  const sessionCheck = await validateActiveVoterSession(prisma, req);
  if (sessionCheck.ok) {
    if (sessionCheck.voter.id !== voterId) {
      return res.status(403).json({
        code: "VOTER_SESSION_MISMATCH",
        message: "Active session does not match this ballot.",
      });
    }
    const status = await checkBallotConfirmationStatus(prisma, {
      voterId,
      submissionId,
      secretCode,
      authenticatedVoterId: sessionCheck.voter.id,
    });
    return res.json(status);
  }

  // Allow read-only post-commit confirmation ONLY when the exact idempotent submissionId matches.
  const committedVoter = await isPostCommitSubmissionMatch(voterId, submissionId);
  if (committedVoter && committedVoter.hasVoted) {
    const status = await checkBallotConfirmationStatus(prisma, {
      voterId,
      submissionId,
      secretCode: null,
    });
    return res.json(status);
  }

  return res.status(sessionCheck.status).json({
    code: sessionCheck.code,
    message: sessionCheck.message,
  });
}));

app.post("/api/ballots/submit", requireAuthorizedDevice, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  await enforceElectionClosures();
  const { voterId, votes, submissionId = null, secretCode = null, revokeAfterSubmit = true } = req.body || {};
  if (typeof voterId !== "string" || !voterId.trim()) {
    return res.status(400).json({
      message: "voterId is required.",
      confirmationStatus: "failed_retryable",
      canRetry: true,
    });
  }
  const cleanVoterId = voterId.trim();
  const cleanSecretCode = typeof secretCode === "string" ? secretCode.trim() : "";

  const sessionCheck = await validateActiveVoterSession(prisma, req);
  if (sessionCheck.ok) {
    if (sessionCheck.voter.id !== cleanVoterId) {
      return res.status(403).json({
        code: "VOTER_SESSION_MISMATCH",
        message: "Active session does not match this ballot.",
        confirmationStatus: "failed_retryable",
        canRetry: false,
      });
    }
  } else {
    // Allow strictly read-only idempotent replay ONLY if this exact submissionId already committed.
    const committedVoter = await isPostCommitSubmissionMatch(cleanVoterId, submissionId);
    if (committedVoter && committedVoter.hasVoted) {
      const status = await checkBallotConfirmationStatus(prisma, {
        voterId: cleanVoterId,
        submissionId,
        secretCode: null,
      });
      if (status.confirmationStatus === "recorded" || status.confirmationStatus === "already_submitted") {
        clearVoterSessionCookies(res, req);
        return res.status(200).json({
          ok: true,
          confirmationStatus: "recorded",
          alreadyRecorded: true,
          recordedAt: status.recordedAt || committedVoter.votedAt || new Date().toISOString(),
          positionsSubmitted: status.positionsSubmitted,
          smsVerification: status.smsVerification || null,
        });
      }
    }
    return res.status(sessionCheck.status).json({
      code: sessionCheck.code,
      message: sessionCheck.message,
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }

  let clientAborted = false;
  const onResponseClose = () => {
    if (!res.writableEnded) clientAborted = true;
  };
  res.once("close", onResponseClose);

  try {
    const smsConfig = getSmsConfigStatus();
    const smsCode = generateVerificationCode();
    const initialSmsStatus = smsConfig.configured ? "queued" : "not_configured";

    const result = await submitFullBallot(prisma, {
      voterId: cleanVoterId,
      votes,
      submissionId,
      secretCode: cleanSecretCode || null,
      requireSecretCode: false,
      shouldAbort: () => clientAborted,
      revokeAccessData: revokeAfterSubmit ? buildRevokeVoterData() : null,
      revokeSessions: Boolean(revokeAfterSubmit),
      voterUpdateExtra: {
        smsVerificationCode: smsCode,
        smsStatus: initialSmsStatus,
      },
    });

    if (!result.ok) {
      if (result.aborted) {
        return res.writableEnded
          ? undefined
          : res.status(499).json({
              message: result.message,
              confirmationStatus: "unknown",
              canRetry: true,
            });
      }
      return res.status(result.status).json({
        ...(result.code ? { code: result.code } : {}),
        message: result.message,
        confirmationStatus: result.confirmationStatus || "failed_retryable",
        canRetry: Boolean(result.canRetry),
        recordedAt: result.recordedAt || null,
        positionsSubmitted: result.positionsSubmitted ?? null,
        smsVerification: result.smsVerification || null,
      });
    }

    if (revokeAfterSubmit) {
      clearVoterSessionCookies(res, req);
    }

    // Idempotent retry: first submission already committed — do not duplicate audit logs or SMS.
    if (result.idempotentReplay) {
      return res.status(200).json({
        ok: true,
        confirmationStatus: "recorded",
        alreadyRecorded: true,
        recordedAt: result.recordedAt,
        positionsSubmitted: result.positionsSubmitted,
        smsVerification: result.smsVerification || null,
      });
    }

    await Promise.all([
      cacheDelByPrefix("elections:"),
      invalidateVoterCaches(),
    ]);
    logAudit("Submitted full ballot", `${result.positionsSubmitted} position votes recorded`);

    const trigger = revokeAfterSubmit ? "ballot_submit_sign_off" : "ballot_submit";
    await enqueueSmsJob(prisma, {
      jobKey: `ballot:${cleanVoterId}:${submissionId || result.recordedAt}`,
      voterId: cleanVoterId,
      trigger,
      markSignedOff: Boolean(revokeAfterSubmit),
      force: true,
    });
    triggerSmsQueueTick();

    // Ballot secrecy: do NOT return raw voter-to-candidate vote records in the HTTP response.
    return res.status(201).json({
      ok: true,
      confirmationStatus: "recorded",
      recordedAt: result.recordedAt,
      positionsSubmitted: result.positionsSubmitted,
      smsVerification: {
        ok: true,
        queued: smsConfig.configured,
        code: smsCode,
        status: initialSmsStatus,
        providerConfigured: smsConfig.configured,
        error: null,
      },
    });
  } finally {
    res.off("close", onResponseClose);
  }
}));

app.post("/api/votes", requireAuthorizedDevice, requireVoterSession, asyncHandler(async (req, res) => {
  const { voterId, electionId, candidateId, secretCode } = req.body || {};
  if (typeof voterId !== "string" || !voterId.trim() || typeof electionId !== "string" || !electionId.trim() || typeof candidateId !== "string" || !candidateId.trim()) {
    return res.status(400).json({ message: "voterId, electionId, and candidateId are required.", confirmationStatus: "failed_retryable", canRetry: false });
  }
  const cleanVoterId = voterId.trim();
  const cleanElectionId = electionId.trim();
  const cleanCandidateId = candidateId.trim();
  const cleanSecret = typeof secretCode === "string" ? secretCode.trim() : "";

  if (cleanVoterId !== req.voterSession.voterId) {
    return res.status(403).json({
      code: "VOTER_SESSION_MISMATCH",
      message: "Active session does not match this voter.",
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }

  const now = new Date();
  await enforceElectionClosures(now);
  const voter = req.voter;
  const election = await prisma.election.findUnique({ where: { id: cleanElectionId } });

  if (!voter || voter.status !== "Verified") return res.status(403).json({ message: "Only verified voters can vote.", confirmationStatus: "failed_retryable", canRetry: false });
  if (cleanSecret && !safeSecretEqual(voter.secretCode, cleanSecret)) {
    return res.status(403).json({
      message: "Invalid voting credentials for this ballot.",
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }
  if (voter.accessRevoked) {
    if (voter.hasVoted) {
      return res.status(409).json({ message: "Your ballot has already been submitted and recorded.", confirmationStatus: "already_submitted", canRetry: false });
    }
    return res.status(403).json({ message: "This access code is no longer valid.", confirmationStatus: "failed_retryable", canRetry: false });
  }
  if (!election || election.status !== "active" || isElectionPastEndTime(election, now)) {
    return res.status(400).json({
      code: "ELECTION_ENDED",
      message: isElectionPastEndTime(election, now)
        ? "This election has reached its scheduled end time. Voting is now closed."
        : "This election is not active.",
      confirmationStatus: "failed_retryable",
      canRetry: false,
    });
  }

  const [hydratedElection] = await hydrateElectionsWithCandidates(prisma, [election]);
  const candidate = (Array.isArray(hydratedElection.candidates) ? hydratedElection.candidates : []).find((item) => item.id === cleanCandidateId);
  if (!candidate) return res.status(400).json({ message: "Selected candidate was not found.", confirmationStatus: "failed_retryable", canRetry: true });

  const smsConfig = getSmsConfigStatus();
  const smsCode = voter.smsVerificationCode || generateVerificationCode();
  const initialSmsStatus =
    voter.smsStatus === "sent"
      ? "sent"
      : smsConfig.configured
        ? "queued"
        : "not_configured";
  const votedAt = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      await tx.vote.create({
        data: {
          voterId: cleanVoterId,
          electionId: cleanElectionId,
          candidateId: cleanCandidateId,
          candidateName: candidate.name,
          position: candidate.position || election.title,
        },
      });
      await tx.voter.update({
        where: { id: cleanVoterId },
        data: {
          hasVoted: true,
          votedAt,
          ...(voter.smsVerificationCode ? {} : { smsVerificationCode: smsCode }),
          ...(voter.smsStatus === "sent" ? {} : { smsStatus: initialSmsStatus }),
        },
      });
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({
        message: "You have already voted in this election.",
        confirmationStatus: "already_submitted",
        canRetry: false,
      });
    }
    throw error;
  }

  await Promise.all([
    cacheDelByPrefix("elections:"),
    invalidateVoterCaches(),
  ]);
  logAudit("Cast vote", `vote - ${election.title}`);

  if (voter.smsStatus !== "sent") {
    await enqueueSmsJob(prisma, {
      jobKey: `single_vote:${cleanVoterId}:${cleanElectionId}:${candidate.position || election.title}`,
      voterId: cleanVoterId,
      trigger: "single_vote_cast",
      markSignedOff: false,
      force: false,
    });
    triggerSmsQueueTick();
  }

  // Ballot secrecy: omit voterId/candidateId mapping from response.
  res.status(201).json({
    ok: true,
    confirmationStatus: "recorded",
    electionId: cleanElectionId,
    position: candidate.position || election.title,
    recordedAt: votedAt.toISOString(),
    smsVerification: {
      ok: true,
      queued: initialSmsStatus === "queued",
      code: smsCode,
      status: initialSmsStatus,
      providerConfigured: smsConfig.configured,
      error: null,
    },
  });
}));

app.get("/api/settings", requirePermission("settings:view", "settings:manage"), asyncHandler(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const settings = await getSystemSettings();
  res.json(await serializeSettingsResponse(settings));
}));

app.put("/api/settings", requirePermission("settings:manage"), asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const isSuperAdminActor = Boolean(
    req.adminUser.isSuperAdmin && req.adminUser.roleType === ROLES.SUPER_ADMIN
  );
  const touchingDeviceRestriction = Object.prototype.hasOwnProperty.call(
    req.body || {},
    "deviceRestrictionEnabled"
  );
  if (touchingDeviceRestriction && !isSuperAdminActor) {
    await logAudit(
      "Security: Unauthorized device management attempt",
      `Blocked non-Super Admin "${req.adminUser.username}" (${req.adminUser.roleType}) from toggling Registered Device Restriction`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: "PUT /api/settings",
        method: "PUT",
        reason: "super_admin_required",
      }
    );
    return res.status(403).json({
      message: "Access denied. Only the Super Admin can enable or disable Registered Device Restriction.",
      code: "SUPER_ADMIN_REQUIRED",
    });
  }

  const touchingBroadcastMode = Object.prototype.hasOwnProperty.call(
    req.body || {},
    "broadcastVisibilityMode"
  );
  if (touchingBroadcastMode && !isSuperAdminActor) {
    await logAudit(
      "Security: Unauthorized broadcast mode change attempt",
      `Blocked non-Super Admin "${req.adminUser.username}" (${req.adminUser.roleType}) from changing Broadcast Visibility Mode`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: "PUT /api/settings",
        method: "PUT",
        reason: "super_admin_required",
        mandatory: true,
      }
    );
    return res.status(403).json({
      message: "Access denied. Only the Super Admin can change the Broadcast Visibility Mode.",
      code: "SUPER_ADMIN_REQUIRED",
    });
  }

  const sanitized = sanitizeSettingsInput(req.body);
  if (!sanitized.ok) {
    return res.status(400).json({ message: sanitized.message || "Invalid settings payload." });
  }
  const previousSettings = await getSystemSettings();
  const safeUpdate = sanitized.data;
  const settings = await prisma.setting.upsert({
    where: { singleton: "system" },
    update: safeUpdate,
    create: safeUpdate,
  });
  await invalidateSettingsCache();
  const prevBroadcastMode = normalizeBroadcastVisibilityMode(previousSettings?.broadcastVisibilityMode);
  const nextBroadcastMode = normalizeBroadcastVisibilityMode(settings?.broadcastVisibilityMode);
  const broadcastModeChanged =
    safeUpdate.broadcastVisibilityMode !== undefined && prevBroadcastMode !== nextBroadcastMode;
  if (broadcastModeChanged) {
    await Promise.all([
      cacheDelByPrefix("results:"),
      cacheDelByPrefix("podium:"),
      cacheDelByPrefix("broadcast:"),
      cacheDelByPrefix("dashboard:"),
    ]);
  }
  const payload = await serializeSettingsResponse(settings);

  const prevEnabled = Boolean(previousSettings?.deviceRestrictionEnabled);
  const nextEnabled = Boolean(settings?.deviceRestrictionEnabled);
  const prevAuditLogging = previousSettings?.auditLogging !== false;
  const nextAuditLogging = settings?.auditLogging !== false;
  const deviceToggled = safeUpdate.deviceRestrictionEnabled !== undefined && prevEnabled !== nextEnabled;
  const auditToggled = safeUpdate.auditLogging !== undefined && prevAuditLogging !== nextAuditLogging;

  if (deviceToggled) {
    await logAudit(
      nextEnabled ? "Security: Device restriction enabled" : "Security: Device restriction disabled",
      `Super Admin ${req.adminUser.username} ${nextEnabled ? "enabled" : "disabled"} Registered Device Restriction`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: "PUT /api/settings",
        method: "PUT",
        reason: nextEnabled ? "device_restriction_enabled" : "device_restriction_disabled",
      }
    );
  }
  if (broadcastModeChanged) {
    await logAudit(
      nextBroadcastMode === "confidential"
        ? "Security: Confidential voting broadcast enabled"
        : "Security: Live election results broadcast enabled",
      `Super Admin ${req.adminUser.username} switched broadcast visibility mode from "${prevBroadcastMode}" to "${nextBroadcastMode}"`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: "PUT /api/settings",
        method: "PUT",
        reason:
          nextBroadcastMode === "confidential"
            ? "broadcast_confidential_enabled"
            : "broadcast_live_results_enabled",
        mandatory: true,
      }
    );
  }
  if (auditToggled) {
    await logAudit(
      nextAuditLogging ? "Security: Audit logging enabled" : "Security: Audit logging disabled",
      `Admin ${req.adminUser.username} ${nextAuditLogging ? "enabled" : "disabled"} optional audit logging`,
      {
        ipAddress: getAuditClientIp(req),
        endpoint: "PUT /api/settings",
        method: "PUT",
        reason: nextAuditLogging ? "audit_logging_enabled" : "audit_logging_disabled",
        mandatory: true,
      }
    );
  }
  if (!deviceToggled && !auditToggled && !broadcastModeChanged) {
    await logAudit("Updated settings", `System preferences changed by ${req.adminUser.username}`);
  }
  res.json(payload);
}));

// ===================== SUPER ADMIN REGISTERED VOTING DEVICES =====================

app.get("/api/devices", requireSuperAdmin, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const currentRawToken = extractDeviceTokenFromCookie(req);
  const currentTokenHash = currentRawToken ? hashDeviceSecret(currentRawToken) : "";
  const [devices, settings] = await Promise.all([
    prisma.authorizedDevice.findMany({ orderBy: { createdAt: "desc" } }),
    getSystemSettings(),
  ]);
  const activeCount = devices.filter((d) => d.status === "active").length;
  res.json({
    items: devices.map((device) => sanitizeDeviceRecord(device, { currentTokenHash })),
    activeCount,
    totalCount: devices.length,
    deviceRestrictionEnabled: Boolean(settings?.deviceRestrictionEnabled),
    currentDeviceRegistered: Boolean(
      currentTokenHash && devices.some((d) => d.tokenHash === currentTokenHash && d.status === "active")
    ),
  });
}));

app.post("/api/devices", requireSuperAdmin, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const name = sanitizeDeviceLabel(req.body?.name);
  const notes = sanitizeDeviceNotes(req.body?.notes);
  const autoApproveOnEnroll = req.body?.autoApproveOnEnroll !== false;

  if (!name || name.length < 2) {
    return res.status(400).json({ message: "Device name must be at least 2 characters." });
  }

  const enrollmentCode = generateEnrollmentCode();
  const enrollmentCodeHash = hashDeviceSecret(enrollmentCode);
  const enrollmentExpiresAt = new Date(Date.now() + ENROLLMENT_CODE_TTL_MS);

  const created = await prisma.authorizedDevice.create({
    data: {
      name,
      notes,
      status: "pending",
      autoApproveOnEnroll,
      enrollmentCodeHash,
      enrollmentExpiresAt,
      registeredBy: req.adminUser.username,
    },
  });

  await invalidateDeviceCaches();
  const clientIp = getAuditClientIp(req);
  await logAudit(
    "Security: Enrollment code generated",
    `Super Admin ${req.adminUser.username} registered device "${created.name}" (${created.id}) and generated a 24h single-use enrollment code (${autoApproveOnEnroll ? "auto-approve" : "manual approval"})`,
    { ipAddress: clientIp, endpoint: "POST /api/devices", method: "POST", reason: "enrollment_code_generated" }
  );

  res.status(201).json({
    device: sanitizeDeviceRecord(created),
    enrollmentCode,
    enrollmentExpiresAt: enrollmentExpiresAt.toISOString(),
  });
}));

app.post("/api/devices/enroll", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const clientIp = getAuditClientIp(req);
  const limitCheck = checkEnrollRateLimit(clientIp);
  if (!limitCheck.allowed) {
    await logAudit(
      "Security: Suspicious device attempt",
      `Rate-limited device enrollment attempts from ${clientIp}`,
      { ipAddress: clientIp, endpoint: "POST /api/devices/enroll", method: "POST", reason: "enroll_rate_limited" }
    );
    return res.status(429).json({
      message: `Too many enrollment attempts. Try again in ${limitCheck.retryAfterSeconds} seconds.`,
    });
  }

  const normalizedCode = normalizeEnrollmentCode(req.body?.code);
  if (!normalizedCode || normalizedCode.length < 10 || normalizedCode.length > 40) {
    return res.status(400).json({ message: "Enter a valid device enrollment code." });
  }

  const codeHash = hashDeviceSecret(normalizedCode);
  const device = await prisma.authorizedDevice.findUnique({
    where: { enrollmentCodeHash: codeHash },
  });

  if (!device) {
    const previouslyUsed = await prisma.authorizedDevice.findFirst({
      where: { usedEnrollmentCodeHash: codeHash },
    });
    if (previouslyUsed) {
      await logAudit(
        "Security: Enrollment code replay blocked",
        `Attempted reuse of already-consumed enrollment code for device "${previouslyUsed.name}" (${previouslyUsed.id}) from ${clientIp}`,
        { ipAddress: clientIp, endpoint: "POST /api/devices/enroll", method: "POST", reason: "reused_enrollment_code" }
      );
      return res.status(400).json({ message: "This enrollment code has already been used and cannot be reused." });
    }

    await logAudit(
      "Security: Suspicious device attempt",
      `Invalid device enrollment code attempted from ${clientIp}`,
      { ipAddress: clientIp, endpoint: "POST /api/devices/enroll", method: "POST", reason: "invalid_enrollment_code" }
    );
    return res.status(400).json({ message: "This enrollment code is invalid or has already been used." });
  }

  if (device.status === "revoked") {
    await logAudit(
      "Security: Suspicious device attempt",
      `Attempted enrollment on revoked device "${device.name}" (${device.id}) from ${clientIp}`,
      { ipAddress: clientIp, endpoint: "POST /api/devices/enroll", method: "POST", reason: "revoked_device_enroll" }
    );
    return res.status(403).json({ message: "This device registration has been revoked." });
  }

  if (device.enrollmentExpiresAt && new Date(device.enrollmentExpiresAt).getTime() <= Date.now()) {
    await logAudit(
      "Security: Enrollment code expired",
      `Expired enrollment code attempted for device "${device.name}" (${device.id}) from ${clientIp}`,
      { ipAddress: clientIp, endpoint: "POST /api/devices/enroll", method: "POST", reason: "expired_enrollment_code" }
    );
    return res.status(400).json({ message: "This enrollment code has expired. Contact the Super Admin to reissue a new code." });
  }

  const token = generateDeviceToken();
  const tokenHash = hashDeviceSecret(token);
  const now = new Date();
  const userAgentHint = sanitizeUserAgentHint(req.headers["user-agent"]);
  const nextStatus = device.autoApproveOnEnroll ? "active" : "pending";

  const updated = await prisma.authorizedDevice.update({
    where: { id: device.id },
    data: {
      status: nextStatus,
      tokenHash,
      tokenIssuedAt: now,
      enrollmentCodeHash: null,
      usedEnrollmentCodeHash: codeHash,
      enrollmentExpiresAt: null,
      enrolledAt: now,
      enrolledIp: clientIp !== "unknown" ? clientIp : null,
      lastSeenAt: now,
      lastIp: clientIp !== "unknown" ? clientIp : null,
      userAgentHint: userAgentHint || null,
      approvedAt: nextStatus === "active" ? now : device.approvedAt,
      approvedBy: nextStatus === "active" ? device.registeredBy || "Super Admin" : device.approvedBy,
    },
  });

  await invalidateDeviceCaches();
  res.setHeader("Set-Cookie", buildDeviceCookie(req, token));

  await logAudit(
    "Security: Device enrolled",
    `Enrollment code redeemed for device "${updated.name}" (${updated.id}) from ${clientIp} with status ${updated.status}`,
    { ipAddress: clientIp, endpoint: "POST /api/devices/enroll", method: "POST", reason: "enrollment_code_used" }
  );

  res.json({
    device: {
      id: updated.id,
      name: updated.name,
      status: updated.status,
      enrolledAt: updated.enrolledAt,
    },
    active: updated.status === "active",
    message:
      updated.status === "active"
        ? "This device is now authorized to access the voting portal."
        : "This device has been enrolled and is awaiting Super Admin approval.",
  });
}));

app.patch("/api/devices/:id", requireSuperAdmin, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const deviceId = String(req.params.id || "").trim();
  const existing = await prisma.authorizedDevice.findUnique({ where: { id: deviceId } });
  if (!existing) return res.status(404).json({ message: "Device not found." });

  const updateData = {};
  let auditEvent = "Security: Device updated";
  const auditReasons = [];
  let clearCallerCookie = false;

  if (req.body?.name !== undefined) {
    const cleanName = sanitizeDeviceLabel(req.body.name);
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ message: "Device name must be at least 2 characters." });
    }
    updateData.name = cleanName;
    if (cleanName !== existing.name) auditReasons.push(`renamed to "${cleanName}"`);
  }

  if (req.body?.notes !== undefined) {
    updateData.notes = sanitizeDeviceNotes(req.body.notes);
  }

  if (typeof req.body?.autoApproveOnEnroll === "boolean") {
    updateData.autoApproveOnEnroll = req.body.autoApproveOnEnroll;
  }

  const currentRawToken = extractDeviceTokenFromCookie(req);
  const currentTokenHash = currentRawToken ? hashDeviceSecret(currentRawToken) : "";

  if (req.body?.status !== undefined) {
    const nextStatus = String(req.body.status || "").trim().toLowerCase();
    if (!DEVICE_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ message: `Status must be one of: ${DEVICE_STATUSES.join(", ")}.` });
    }

    if (nextStatus === "active" && !existing.tokenHash) {
      return res.status(400).json({
        message: "This device has not completed enrollment yet. Open its enrollment link on the device or reissue a code first.",
      });
    }

    updateData.status = nextStatus;
    if (nextStatus === "active" && existing.status !== "active") {
      updateData.approvedBy = req.adminUser.username;
      updateData.approvedAt = new Date();
      auditEvent = existing.status === "pending" ? "Security: Device approved" : "Security: Device activated";
      auditReasons.push(`status ${existing.status} -> active`);
    } else if (nextStatus === "inactive" && existing.status !== "inactive") {
      auditEvent = "Security: Device deactivated";
      auditReasons.push(`status ${existing.status} -> inactive`);
    } else if (nextStatus === "revoked") {
      updateData.tokenHash = null;
      updateData.enrollmentCodeHash = null;
      updateData.enrollmentExpiresAt = null;
      updateData.revokedAt = new Date();
      auditEvent = "Security: Device revoked";
      auditReasons.push("revoked and token invalidated");
      if (currentTokenHash && existing.tokenHash && currentTokenHash === existing.tokenHash) {
        clearCallerCookie = true;
      }
    }
  }

  if (Object.keys(updateData).length === 0) {
    return res.status(400).json({ message: "No valid fields provided to update." });
  }

  const updated = await prisma.authorizedDevice.update({
    where: { id: existing.id },
    data: updateData,
  });

  await invalidateDeviceCaches();
  if (clearCallerCookie) {
    res.setHeader("Set-Cookie", buildClearDeviceCookie(req));
  }

  const clientIp = getAuditClientIp(req);
  await logAudit(
    auditEvent,
    `Super Admin ${req.adminUser.username} updated device "${updated.name}" (${updated.id})${auditReasons.length ? `: ${auditReasons.join(", ")}` : ""}`,
    { ipAddress: clientIp, endpoint: `PATCH /api/devices/${existing.id}`, method: "PATCH", reason: "device_updated" }
  );

  res.json({ device: sanitizeDeviceRecord(updated, { currentTokenHash }) });
}));

app.post("/api/devices/:id/reissue-code", requireSuperAdmin, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const deviceId = String(req.params.id || "").trim();
  const existing = await prisma.authorizedDevice.findUnique({ where: { id: deviceId } });
  if (!existing) return res.status(404).json({ message: "Device not found." });

  const enrollmentCode = generateEnrollmentCode();
  const enrollmentCodeHash = hashDeviceSecret(enrollmentCode);
  const enrollmentExpiresAt = new Date(Date.now() + ENROLLMENT_CODE_TTL_MS);

  const currentRawToken = extractDeviceTokenFromCookie(req);
  const currentTokenHash = currentRawToken ? hashDeviceSecret(currentRawToken) : "";
  const clearCallerCookie = Boolean(
    currentTokenHash && existing.tokenHash && currentTokenHash === existing.tokenHash
  );

  const updated = await prisma.authorizedDevice.update({
    where: { id: existing.id },
    data: {
      status: "pending",
      tokenHash: null,
      tokenIssuedAt: null,
      enrollmentCodeHash,
      usedEnrollmentCodeHash: existing.enrollmentCodeHash || existing.usedEnrollmentCodeHash || null,
      enrollmentExpiresAt,
      revokedAt: null,
      autoApproveOnEnroll: req.body?.autoApproveOnEnroll !== false,
    },
  });

  await invalidateDeviceCaches();
  if (clearCallerCookie) {
    res.setHeader("Set-Cookie", buildClearDeviceCookie(req));
  }

  const clientIp = getAuditClientIp(req);
  await logAudit(
    "Security: Enrollment code reissued",
    `Super Admin ${req.adminUser.username} revoked previous token and issued a new 24h enrollment code for "${updated.name}" (${updated.id})`,
    { ipAddress: clientIp, endpoint: `POST /api/devices/${existing.id}/reissue-code`, method: "POST", reason: "device_code_reissued" }
  );

  res.json({
    device: sanitizeDeviceRecord(updated),
    enrollmentCode,
    enrollmentExpiresAt: enrollmentExpiresAt.toISOString(),
  });
}));

app.delete("/api/devices/:id", requireSuperAdmin, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  const deviceId = String(req.params.id || "").trim();
  const existing = await prisma.authorizedDevice.findUnique({ where: { id: deviceId } });
  if (!existing) return res.status(404).json({ message: "Device not found." });

  const currentRawToken = extractDeviceTokenFromCookie(req);
  const currentTokenHash = currentRawToken ? hashDeviceSecret(currentRawToken) : "";
  const clearCallerCookie = Boolean(
    currentTokenHash && existing.tokenHash && currentTokenHash === existing.tokenHash
  );

  await prisma.authorizedDevice.delete({ where: { id: existing.id } });
  await invalidateDeviceCaches();
  if (clearCallerCookie) {
    res.setHeader("Set-Cookie", buildClearDeviceCookie(req));
  }

  const clientIp = getAuditClientIp(req);
  await logAudit(
    "Security: Device removed",
    `Super Admin ${req.adminUser.username} permanently removed device "${existing.name}" (${existing.id})`,
    { ipAddress: clientIp, endpoint: `DELETE /api/devices/${existing.id}`, method: "DELETE", reason: "device_deleted" }
  );

  res.status(204).end();
}));

app.post("/api/settings/reset-elections", requirePermission("danger:reset"), asyncHandler(async (req, res) => {
  await prisma.vote.deleteMany();
  await prisma.candidate.deleteMany();
  await prisma.position.deleteMany();
  await prisma.election.deleteMany();
  await prisma.voterSession.deleteMany().catch(() => {});
  await prisma.voter.updateMany({
    data: {
      hasVoted: false,
      accessRevoked: false,
      votedAt: null,
      signedOffAt: null,
      smsVerificationCode: null,
      smsStatus: "not_sent",
      smsSentAt: null,
      smsError: null,
      smsMessageId: null,
    },
  });
  await invalidateCandidateCaches();
  await logAudit("Reset elections", `All election and vote data reset by ${req.adminUser.username}`);
  res.json({ ok: true });
}));

app.post("/api/settings/purge-logs", requirePermission("danger:purge", "audit:purge"), asyncHandler(async (req, res) => {
  await flushAuditLogs();
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const result = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
  resetAuditChainCache();
  await logAudit("Purged audit logs", `${result.count} audit logs older than 90 days purged by ${req.adminUser.username}`);
  res.json({ deleted: result.count });
}));

app.use("/api", (_req, res) => {
  res.status(404).json({ message: "API endpoint not found." });
});

if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      return res.sendFile(path.join(frontendDist, "index.html"));
    }
    next();
  });
}

app.use((error, _req, res, _next) => {
  if (error.code === "DB_NOT_CONFIGURED") {
    return res.status(503).json({ message: error.message, code: "DB_NOT_CONFIGURED" });
  }
  if (
    error.name === "MongoServerSelectionError" ||
    error.name === "MongoNetworkError" ||
    error.name === "MongoParseError" ||
    error.name === "MongoServerError"
  ) {
    const info = classifyMongoError(error);
    console.error("MongoDB error:", info.code, error.name);
    return res.status(503).json({
      message: info.message,
      code: info.code,
    });
  }
  if (error.code === "P2002") {
    return res.status(409).json({ message: "A record with these details already exists." });
  }
  if (error.code === "P2025") {
    return res.status(404).json({ message: "Record not found." });
  }
  if (error.code === "P2003") {
    return res.status(400).json({ message: "Related record could not be found." });
  }
  const explicitStatus = Number(error?.status || error?.statusCode);
  if (Number.isInteger(explicitStatus) && explicitStatus >= 400 && explicitStatus < 500) {
    return res.status(explicitStatus).json({ message: error.message || "Request rejected." });
  }
  console.error(error);
  res.status(500).json({ message: "Server error. Please try again." });
});

const runSmsJobHandler = async (job) => {
  const { smsSenderId } = await getSmsSettings();
  return dispatchVoterVerificationSms(prisma, job.voterId, {
    trigger: job.trigger || "ballot_submit",
    force: Boolean(job.force),
    markSignedOff: Boolean(job.markSignedOff),
    senderId: smsSenderId,
    onAudit: logAudit,
  });
};

// Vercel imports the Express app as a serverless function. Keep the listener
// for local development, but do not open a second listener in that runtime.
export { app, flushAuditLogs, resetAuditChainCache, isMandatoryAuditEvent, getSmsQueueStats, enforceElectionClosures };

if (process.env.VERCEL !== "1") {
  startSmsQueueWorker(prisma, runSmsJobHandler, { intervalMs: 1500, concurrency: 3 });
  startVoterImportWorker(prisma, {
    intervalMs: 1500,
    onCacheInvalidate: invalidateVoterCaches,
    onAudit: logAudit,
  });
  startElectionClosureWorker(prisma, { intervalMs: 5000, onElectionsClosed: handleAutoClosedElections });
  const shutdownFlush = () => {
    stopElectionClosureWorker();
    stopVoterImportWorker();
    Promise.all([
      drainSmsQueue({ timeoutMs: 4000 }),
      drainVoterImportWorker({ timeoutMs: 4000 }),
    ])
      .then(() => Promise.all([flushAuditLogs(), closeCache()]))
      .finally(() => process.exit(0));
  };
  process.once("SIGTERM", shutdownFlush);
  process.once("SIGINT", shutdownFlush);
  app.listen(port, "0.0.0.0", () => {
    console.log(`SecureVote server running on http://0.0.0.0:${port}`);
  });
}
