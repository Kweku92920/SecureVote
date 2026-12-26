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
import { submitFullBallot, getActivePositions } from "./ballotService.js";
import { buildPodiumResults } from "./podiumService.js";
import { asyncHandler, generateVoterCode, normalizeStatus, toElectionSummary } from "./utils.js";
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
  sanitizeAdmin,
  verifyPassword,
} from "./authService.js";
import { ROLES, VALID_ROLES, hasPermission, normalizeRole } from "./permissions.js";
import { cached, cacheDelByPrefix } from "./cacheService.js";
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
import { enqueueJob } from "./jobQueue.js";
import {
  normalizeMaxCandidates,
  normalizePosition,
  syncPositionsFromCandidates,
} from "./positionService.js";
import {
  checkArkeselBalance,
  dispatchBulkBroadcastSms,
  dispatchVoterVerificationSms,
  getSmsConfigStatus,
  sanitizePhoneBook,
  sanitizeSenderId,
  sanitizeSmsBody,
  syncContactToArkesel,
  verifyArkeselWebhookSignature,
} from "./smsService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDist = path.resolve(__dirname, "../../frontend/dist");

const app = express();
const port = Number(process.env.PORT || 3000);
app.set("trust proxy", 1);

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

const revokeVoterSecret = async (voterId, client = prisma) =>
  client.voter.update({
    where: { id: voterId },
    data: {
      accessRevoked: true,
      signedOffAt: new Date(),
      secretCode: `REVOKED-${Date.now()}-${generateVoterCode().replace(/^VOT-/, "")}`,
    },
  });

const getBallotSessionMinutes = async () => {
  const settings = await prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} });
  const minutes = Number(settings.ballotSessionMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 15;
};

const getSmsSettings = async () => {
  const settings = await prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} });
  return {
    smsSenderId: sanitizeSenderId(settings.smsSenderId || process.env.ARKESEL_SENDER_ID || "SecureVote"),
    arkeselPhoneBook: sanitizePhoneBook(
      settings.arkeselPhoneBook || process.env.ARKESEL_PHONE_BOOK || "SecureVote Voters"
    ),
  };
};

const logAudit = async (event, details) => {
  enqueueJob("audit", () => prisma.auditLog.create({ data: { event, details } })).catch(() => {});
};

const getElectionVoteCounts = async () => {
  const entries = await cached("elections:vote-counts", async () => {
    const rows = await prisma.vote.findMany({
      select: { electionId: true, voterId: true },
    });
    const byElection = new Map();
    for (const row of rows) {
      if (!row.electionId || !row.voterId) continue;
      if (!byElection.has(row.electionId)) byElection.set(row.electionId, new Set());
      byElection.get(row.electionId).add(row.voterId);
    }
    return Array.from(byElection.entries(), ([electionId, voterSet]) => [
      electionId,
      voterSet.size,
    ]);
  });
  return new Map(entries);
};

const countDistinctElectionVoters = async (electionId) => {
  const rows = await prisma.vote.findMany({
    where: { electionId },
    select: { voterId: true },
  });
  return new Set(rows.map((row) => row.voterId).filter(Boolean)).size;
};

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
        isEnvAdmin: true,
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
  return {
    admin: {
      id: dbAdmin.id,
      username: dbAdmin.username,
      name: dbAdmin.name,
      roleType: normalizeRole(dbAdmin.role),
      isEnvAdmin: false,
    },
    csrfFailed: false,
  };
};

const requirePermission = (permission) =>
  asyncHandler(async (req, res, next) => {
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
    if (!hasPermission(admin.roleType, permission)) {
      return res.status(403).json({
        message: `Access denied. Your ${admin.roleType} role does not have permission for this action.`,
        code: "FORBIDDEN",
      });
    }
    req.adminUser = admin;
    next();
  });

const sanitizeSettingsInput = (body = {}) => {
  const allowed = {};
  if (typeof body.darkMode === "boolean") allowed.darkMode = body.darkMode;
  if (typeof body.language === "string" && body.language.trim()) allowed.language = body.language.trim().slice(0, 40);
  if (typeof body.auditLogging === "boolean") allowed.auditLogging = body.auditLogging;
  if (typeof body.ipRestriction === "boolean") allowed.ipRestriction = body.ipRestriction;
  if (typeof body.voteConfirmation === "boolean") allowed.voteConfirmation = body.voteConfirmation;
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
  return allowed;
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
    isEnvAdmin: false,
  };
  const { token } = await createAdminSession(prisma, user);
  res.setHeader("Set-Cookie", buildSessionCookie(req, token));
  res.status(201).json({ user, token });
}));

app.post("/api/auth/admin", asyncHandler(async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!username || !password.trim()) {
    return res.status(400).json({ message: "Username and password are required." });
  }

  // First try DB-stored admin
  const dbAdmin = await prisma.admin.findUnique({ where: { username } });
  if (dbAdmin && verifyPassword(password, dbAdmin.password)) {
    const roleType = normalizeRole(dbAdmin.role);
    await logAudit("Admin login", `${dbAdmin.name} (${dbAdmin.username}) signed in as ${roleType}`);
    const user = {
      role: "admin",
      username: dbAdmin.username,
      name: dbAdmin.name,
      roleType,
      id: dbAdmin.id,
      isEnvAdmin: false,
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
      isEnvAdmin: true,
    };
    const { token } = await createAdminSession(prisma, user);
    res.setHeader("Set-Cookie", buildSessionCookie(req, token));
    return res.json({ user, token });
  }

  return res.status(401).json({ message: "Invalid administrator credentials." });
}));

app.post("/api/auth/admin/logout", asyncHandler(async (req, res) => {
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

app.get("/api/auth/admin/me", asyncHandler(async (req, res) => {
  const { admin } = await resolveAdminSession(req);
  if (!admin) {
    return res.status(401).json({ message: "Session expired.", code: "AUTH_REQUIRED" });
  }
  res.json({
    user: {
      role: "admin",
      id: admin.id,
      username: admin.username,
      name: admin.name,
      roleType: admin.roleType,
      isEnvAdmin: admin.isEnvAdmin,
    },
  });
}));

app.post("/api/auth/voter", asyncHandler(async (req, res) => {
  const secretCode = String(req.body.secretCode || "").trim().toUpperCase();
  const voter = await prisma.voter.findUnique({ where: { secretCode } });

  if (!voter) return res.status(401).json({ message: "Secret code was not found." });
  if (voter.accessRevoked) {
    return res.status(403).json({ message: "This secret code has expired. Request a new code from your administrator." });
  }
  if (voter.status !== "Verified") return res.status(403).json({ message: "This voter is not verified yet." });

  const ballotSessionMinutes = await getBallotSessionMinutes();
  const sessionExpiresAt = new Date(Date.now() + ballotSessionMinutes * 60 * 1000).toISOString();

  await logAudit("Voter login", `${voter.name} accessed voter dashboard`);
  res.json({
    user: {
      role: "voter",
      ...voter,
      sessionExpiresAt,
      ballotSessionMinutes,
    },
  });
}));

/** Called after voting session ends; requires the same secret code used to sign in. */
app.post("/api/auth/revoke-access", asyncHandler(async (req, res) => {
  const voterId = String(req.body.voterId || "");
  const secretCode = String(req.body.secretCode || "").trim().toUpperCase();
  if (!voterId || !secretCode) return res.status(400).json({ message: "Invalid request." });

  const voter = await prisma.voter.findUnique({ where: { id: voterId } });
  if (!voter || voter.secretCode !== secretCode) {
    return res.status(403).json({ message: "Unable to expire this session." });
  }

  await revokeVoterSecret(voterId);
  await logAudit("Revoked voter access", `${voter.name} secret code retired after voting`);

  const { smsSenderId } = await getSmsSettings();
  const smsVerification = voter.hasVoted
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

app.get("/api/dashboard", requirePermission("dashboard:view"), asyncHandler(async (_req, res) => {
  const [rawElections, allVoters, voteVoterRows, alerts, positionsCount] = await Promise.all([
    prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.voter.findMany({ select: { id: true, status: true, hasVoted: true } }),
    prisma.vote.findMany({ select: { voterId: true } }),
    prisma.auditLog.count({ where: { event: { contains: "Duplicate" } } }),
    prisma.position.count(),
  ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);
  const counts = await getElectionVoteCounts();

  const registeredVoters = allVoters.length;
  const verifiedVoters = allVoters.filter((v) => v.status === "Verified").length;
  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  for (const v of allVoters) {
    if (v.hasVoted) votedIds.add(v.id);
  }
  const votersWhoVoted = votedIds.size;
  const votersNotVoted = Math.max(registeredVoters - votersWhoVoted, 0);
  const turnoutPct = registeredVoters
    ? Number(((votersWhoVoted / registeredVoters) * 100).toFixed(1))
    : 0;

  res.json({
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
  });
}));

app.get("/api/admins", requirePermission("admins:manage"), asyncHandler(async (_req, res) => {
  const admins = await prisma.admin.findMany({ orderBy: { createdAt: "desc" } });
  res.json(admins.map(sanitizeAdmin));
}));

app.post("/api/admins", requirePermission("admins:manage"), asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const role = typeof req.body?.role === "string" ? req.body.role.trim() : ROLES.ADMIN;
  if (!name || !username) {
    return res.status(400).json({ message: "Name and username are required." });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ message: "Invalid admin role." });
  }
  if (req.adminUser.roleType !== ROLES.SUPER_ADMIN) {
    return res.status(403).json({ message: "Only a Super Admin can create administrator accounts." });
  }
  if (!password.trim() || password.length < 8) {
    return res.status(400).json({ message: "Password is required (minimum 8 characters)." });
  }

  const normalizedUsername = username.trim();
  const normalizedName = name.trim();

  const existing = await prisma.admin.findUnique({ where: { username: normalizedUsername } });
  if (existing) {
    return res.status(409).json({ message: "An admin with this username already exists." });
  }

  const hashed = hashPassword(password.trim());
  const admin = await prisma.admin.create({
    data: {
      name: normalizedName,
      username: normalizedUsername,
      password: hashed,
      role,
    },
  });

  await logAudit("Created admin", `${admin.name} (${admin.username}) added as ${admin.role} by ${req.adminUser.username}`);
  res.status(201).json(sanitizeAdmin(admin));
}));

app.patch("/api/admins/:id", requirePermission("admins:manage"), asyncHandler(async (req, res) => {
  const existing = await prisma.admin.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Admin not found." });

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : existing.name;
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : existing.username;
  const role = typeof req.body?.role === "string" && req.body.role.trim() ? req.body.role.trim() : existing.role;
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!name || !username) {
    return res.status(400).json({ message: "Name and username are required." });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ message: "Invalid admin role." });
  }
  if (req.adminUser.roleType !== ROLES.SUPER_ADMIN) {
    if (role === ROLES.SUPER_ADMIN || existing.role === ROLES.SUPER_ADMIN) {
      return res.status(403).json({
        message: "Only a Super Admin can assign or modify the Super Admin role.",
      });
    }
    return res.status(403).json({
      message: "Only a Super Admin can update administrator accounts.",
    });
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

  const updated = await prisma.admin.update({ where: { id: req.params.id }, data });
  if (password.trim()) {
    await revokeAllSessionsForAdmin(prisma, req.params.id);
  }
  await logAudit("Updated admin", `${updated.name} (${updated.username}) set to ${updated.role} by ${req.adminUser.username}`);
  res.json(sanitizeAdmin(updated));
}));

app.delete("/api/admins/:id", requirePermission("admins:manage"), asyncHandler(async (req, res) => {
  if (req.adminUser.roleType !== ROLES.SUPER_ADMIN) {
    return res.status(403).json({ message: "Only a Super Admin can delete administrator accounts." });
  }
  const admin = await prisma.admin.findUnique({ where: { id: req.params.id } });
  if (!admin) return res.status(404).json({ message: "Admin not found." });
  if (admin.role === ROLES.SUPER_ADMIN && req.adminUser.roleType !== ROLES.SUPER_ADMIN) {
    return res.status(403).json({ message: "An Admin cannot delete a Super Admin account." });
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
}));

app.get("/api/elections", requirePermission("elections:manage"), asyncHandler(async (_req, res) => {
  const rawElections = await prisma.election.findMany({ orderBy: { createdAt: "desc" } });
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);
  const counts = await getElectionVoteCounts();
  res.json(elections.map((election) => toElectionSummary(election, counts.get(election.id) || 0)));
}));

app.post("/api/elections", requirePermission("elections:manage"), asyncHandler(async (req, res) => {
  const { title, description, startTime, endTime, maxVotes, allowWriteIn } = req.body;
  if (!title?.trim()) return res.status(400).json({ message: "Election title is required." });

  const election = await prisma.election.create({
    data: {
      title: title.trim(),
      description: description?.trim() || "No description provided.",
      startTime: startTime ? new Date(startTime) : null,
      endTime: endTime ? new Date(endTime) : null,
      maxVotes: Number(maxVotes) || 1,
      allowWriteIn: Boolean(allowWriteIn),
      status: "draft",
      candidates: [],
    },
  });
  await cacheDelByPrefix("elections:");
  await logAudit("Created election", `election - ${election.title}`);
  res.status(201).json(toElectionSummary(election, 0));
}));

app.patch("/api/elections/:id/candidates", requirePermission("candidates:manage"), asyncHandler(async (req, res) => {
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
          photoUrl: candidate.photoUrl?.trim() || "",
          party: candidate.party?.trim() || "Independent",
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

app.get("/api/positions", requirePermission("elections:manage"), asyncHandler(async (req, res) => {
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

app.post("/api/positions", requirePermission("elections:manage"), asyncHandler(async (req, res) => {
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

app.patch("/api/positions/:id", requirePermission("elections:manage"), asyncHandler(async (req, res) => {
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

app.post("/api/positions/:id/assign-candidates", requirePermission("candidates:manage"), asyncHandler(async (req, res) => {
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

app.delete("/api/positions/:id", requirePermission("elections:delete"), asyncHandler(async (req, res) => {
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
  const where = type === "login" ? { event: { contains: "login" } } : undefined;
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: limit }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({ items, page, limit, total, totalPages: Math.ceil(total / limit) });
}));

app.get("/api/candidates", requirePermission("candidates:manage"), asyncHandler(async (req, res) => {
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

app.post("/api/candidates/import", requirePermission("candidates:manage"), asyncHandler(async (req, res) => {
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

app.post("/api/candidates", requirePermission("candidates:manage"), asyncHandler(async (req, res) => {
  const { electionId, name, position, photoUrl, party } = req.body;
  if (!electionId) return res.status(400).json({ message: "ElectionID is required." });
  if (!name?.trim()) return res.status(400).json({ message: "Candidate name is required." });
  if (!position?.trim()) return res.status(400).json({ message: "Position is required." });
  if (!photoUrl?.trim()) return res.status(400).json({ message: "Candidate photo is required." });
  if (!isSafePhotoUrl(photoUrl)) return res.status(400).json({ message: "Candidate photo must be an http(s) URL or image data URI." });

  const election = await prisma.election.findUnique({ where: { id: electionId } });
  if (!election) return res.status(404).json({ message: "Election not found." });

  try {
    const candidate = await createCandidate(prisma, { electionId, name, position, photoUrl, party });
    await logAudit("Created candidate", `${candidate.name} added to ${election.title}`);
    res.status(201).json(candidate);
  } catch (err) {
    if (err.code === "POSITION_FULL") {
      return res.status(err.status || 400).json({ message: err.message });
    }
    throw err;
  }
}));

app.patch("/api/candidates/:id", requirePermission("candidates:manage"), asyncHandler(async (req, res) => {
  const existing = await prisma.candidate.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Candidate not found." });

  const electionId = typeof req.body?.electionId === "string" && req.body.electionId.trim()
    ? req.body.electionId.trim()
    : existing.electionId;
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : existing.name;
  const position = typeof req.body?.position === "string" ? req.body.position.trim() : existing.position;
  const photoUrl = typeof req.body?.photoUrl === "string" ? req.body.photoUrl.trim() : existing.photoUrl;
  const party = typeof req.body?.party === "string" ? req.body.party.trim() || "Independent" : existing.party;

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
  const status = normalizeStatus(req.body.status);
  const allowed = ["active", "paused", "ended", "draft"];
  if (!allowed.includes(status)) return res.status(400).json({ message: "Invalid election status." });

  const election = await prisma.election.update({ where: { id: req.params.id }, data: { status } });
  await cacheDelByPrefix("positions:");
  await cacheDelByPrefix("elections:");
  await logAudit("Updated election", `${election.title} changed to ${status}`);
  const voteCount = await countDistinctElectionVoters(election.id);
  res.json(toElectionSummary(election, voteCount));
}));

app.patch("/api/elections/:id", requirePermission("elections:manage"), asyncHandler(async (req, res) => {
  const existing = await prisma.election.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Election not found." });

  const title = typeof req.body?.title === "string" ? req.body.title.trim() : existing.title;
  if (!title) return res.status(400).json({ message: "Election title is required." });

  const description = typeof req.body?.description === "string"
    ? (req.body.description.trim() || "No description provided.")
    : existing.description;
  const startTime = req.body?.startTime !== undefined
    ? (req.body.startTime ? new Date(req.body.startTime) : null)
    : existing.startTime;
  const endTime = req.body?.endTime !== undefined
    ? (req.body.endTime ? new Date(req.body.endTime) : null)
    : existing.endTime;
  const maxVotes = req.body?.maxVotes !== undefined
    ? Math.max(Number(req.body.maxVotes) || 1, 1)
    : existing.maxVotes;
  const allowWriteIn = req.body?.allowWriteIn !== undefined
    ? Boolean(req.body.allowWriteIn)
    : existing.allowWriteIn;

  const updated = await prisma.election.update({
    where: { id: req.params.id },
    data: { title, description, startTime, endTime, maxVotes, allowWriteIn },
  });
  await invalidateCandidateCaches();
  const hydrated = (await hydrateElectionsWithCandidates(prisma, [updated]))[0];
  await logAudit("Updated election", `election - ${updated.title}`);
  const voteCount = await countDistinctElectionVoters(updated.id);
  res.json(toElectionSummary(hydrated, voteCount));
}));

app.delete("/api/elections/:id", requirePermission("elections:delete"), asyncHandler(async (req, res) => {
  await prisma.election.delete({ where: { id: req.params.id } });
  await invalidateCandidateCaches();
  await logAudit("Deleted election", `election ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.get("/api/voters/participation", requirePermission("voters:manage"), asyncHandler(async (_req, res) => {
  const [voters, voteVoterRows] = await Promise.all([
    prisma.voter.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.vote.findMany({ select: { voterId: true } }),
  ]);
  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  const enriched = voters.map((v) => ({
    ...v,
    hasVoted: Boolean(v.hasVoted || votedIds.has(v.id)),
  }));
  const totalRegisteredVoters = enriched.length;
  const verifiedVoters = enriched.filter((v) => v.status === "Verified").length;
  const voted = enriched.filter((v) => v.hasVoted);
  const notVoted = enriched.filter((v) => !v.hasVoted);
  const smsSentCount = enriched.filter((v) => v.smsStatus === "sent").length;
  const smsConfig = getSmsConfigStatus();

  res.json({
    totalRegisteredVoters,
    verifiedVoters,
    votedCount: voted.length,
    notVotedCount: notVoted.length,
    turnoutPct: totalRegisteredVoters
      ? Number(((voted.length / totalRegisteredVoters) * 100).toFixed(1))
      : 0,
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    smsSentCount,
    voted,
    notVoted,
  });
}));

app.post("/api/voters/send-verification-sms", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const mode = typeof req.body?.mode === "string" ? req.body.mode.trim() : "selected";
  const force = Boolean(req.body?.force);
  const rawIds = Array.isArray(req.body?.voterIds)
    ? req.body.voterIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];

  const [voters, voteVoterRows] = await Promise.all([
    prisma.voter.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.vote.findMany({ select: { voterId: true } }),
  ]);
  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  const isVoted = (v) => Boolean(v.hasVoted || votedIds.has(v.id));

  let targets = [];
  if (mode === "all_voted_signed_off") {
    targets = voters.filter((v) => isVoted(v) && (v.accessRevoked || v.signedOffAt));
  } else if (mode === "all_voted") {
    targets = voters.filter((v) => isVoted(v));
  } else {
    if (!rawIds.length) {
      return res.status(400).json({ message: "Select at least one voter to send verification SMS." });
    }
    const idSet = new Set(rawIds);
    targets = voters.filter((v) => idSet.has(v.id));
  }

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

app.get("/api/voters", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const participation = typeof req.query.participation === "string" ? req.query.participation.trim().toLowerCase() : "all";
  const [voters, voteVoterRows] = await Promise.all([
    prisma.voter.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.vote.findMany({ select: { voterId: true } }),
  ]);
  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  const enriched = voters.map((v) => ({
    ...v,
    hasVoted: Boolean(v.hasVoted || votedIds.has(v.id)),
    smsStatus: v.smsStatus || "not_sent",
    smsVerificationCode: v.smsVerificationCode || null,
    smsSentAt: v.smsSentAt || null,
    smsError: v.smsError || null,
    votedAt: v.votedAt || null,
    signedOffAt: v.signedOffAt || null,
  }));

  if (participation === "voted") {
    return res.json(enriched.filter((v) => v.hasVoted));
  }
  if (participation === "not_voted") {
    return res.json(enriched.filter((v) => !v.hasVoted));
  }
  res.json(enriched);
}));

app.get("/api/sms/broadcasts", requirePermission("sms:broadcast"), asyncHandler(async (_req, res) => {
  const [verifiedVoters, voteVoterRows, broadcasts] = await Promise.all([
    prisma.voter.findMany({ where: { status: "Verified" }, select: { id: true, hasVoted: true } }),
    prisma.vote.findMany({ select: { voterId: true } }),
    prisma.smsBroadcast.findMany({ orderBy: { createdAt: "desc" }, take: 25 }),
  ]);
  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  const verifiedCount = verifiedVoters.length;
  const verifiedNotVotedCount = verifiedVoters.filter((v) => !(v.hasVoted || votedIds.has(v.id))).length;
  const smsConfig = getSmsConfigStatus();

  res.json({
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    webhookSecretConfigured: Boolean(smsConfig.webhookSecretConfigured),
    audienceCounts: {
      verified: verifiedCount,
      verifiedNotVoted: verifiedNotVotedCount,
    },
    broadcasts,
  });
}));

app.get("/api/sms/overview", requirePermission("sms:broadcast"), asyncHandler(async (_req, res) => {
  const [allVoters, voteVoterRows, broadcasts, deliveryLogs, smsSettings] = await Promise.all([
    prisma.voter.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        phone: true,
        status: true,
        hasVoted: true,
        accessRevoked: true,
        smsStatus: true,
      },
    }),
    prisma.vote.findMany({ select: { voterId: true } }),
    prisma.smsBroadcast.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.smsDeliveryLog.findMany({ orderBy: { createdAt: "desc" }, take: 80 }),
    getSmsSettings(),
  ]);

  const votedIds = new Set(voteVoterRows.map((v) => v.voterId).filter(Boolean));
  const voters = allVoters.map((v) => ({
    ...v,
    hasVoted: Boolean(v.hasVoted || votedIds.has(v.id)),
    smsStatus: v.smsStatus || "not_sent",
  }));
  const verifiedVoters = voters.filter((v) => v.status === "Verified");
  const verifiedNotVotedCount = verifiedVoters.filter((v) => !v.hasVoted).length;
  const smsConfig = getSmsConfigStatus();

  res.json({
    smsConfigured: smsConfig.configured,
    smsProvider: smsConfig.provider,
    webhookSecretConfigured: Boolean(smsConfig.webhookSecretConfigured),
    senderId: smsSettings.smsSenderId,
    phoneBook: smsSettings.arkeselPhoneBook,
    webhookPath: "/api/webhooks/arkesel",
    audienceCounts: {
      totalVoters: voters.length,
      verified: verifiedVoters.length,
      verifiedNotVoted: verifiedNotVotedCount,
    },
    voters,
    broadcasts,
    deliveryLogs,
  });
}));

app.get("/api/sms/balance", requirePermission("sms:broadcast"), asyncHandler(async (_req, res) => {
  const balance = await checkArkeselBalance();
  res.json(balance);
}));

app.put("/api/sms/config", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
  const rawSender = typeof req.body?.smsSenderId === "string" ? req.body.smsSenderId : "";
  const rawBook = typeof req.body?.arkeselPhoneBook === "string" ? req.body.arkeselPhoneBook : "";
  const smsSenderId = sanitizeSenderId(rawSender);
  const arkeselPhoneBook = sanitizePhoneBook(rawBook);

  await prisma.setting.upsert({
    where: { singleton: "system" },
    update: { smsSenderId, arkeselPhoneBook },
    create: { smsSenderId, arkeselPhoneBook },
  });

  await logAudit(
    "Updated SMS settings",
    `Sender ID set to "${smsSenderId}", phone book "${arkeselPhoneBook}" by ${req.adminUser.username}`
  );

  res.json({ ok: true, senderId: smsSenderId, phoneBook: arkeselPhoneBook });
}));

app.post("/api/sms/contacts/sync", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
  const smsSettings = await getSmsSettings();
  const phoneBook = sanitizePhoneBook(
    typeof req.body?.phoneBook === "string" ? req.body.phoneBook : smsSettings.arkeselPhoneBook
  );
  const rawIds = Array.isArray(req.body?.voterIds)
    ? req.body.voterIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];

  const allVoters = await prisma.voter.findMany({
    where: rawIds.length ? undefined : { status: "Verified" },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, phone: true, status: true },
  });

  const selectedSet = new Set(rawIds);
  const targets = (rawIds.length ? allVoters.filter((v) => selectedSet.has(v.id)) : allVoters).slice(0, 500);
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

app.patch("/api/sms/broadcasts/:id", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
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

app.delete("/api/sms/broadcasts/:id", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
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

app.patch("/api/sms/logs/:id", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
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

app.delete("/api/sms/logs/:id", requirePermission("sms:broadcast"), asyncHandler(async (req, res) => {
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

app.post("/api/voters", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const { name, phone, status = "Verified" } = req.body;
  if (!name?.trim() || !phone?.trim()) return res.status(400).json({ message: "Name and phone are required." });

  const voter = await prisma.voter.create({
    data: { name: name.trim(), phone: phone.trim(), status, secretCode: generateVoterCode(), accessRevoked: false },
  });
  await logAudit("Added voter", `${voter.name} was registered`);
  res.status(201).json(voter);
}));

app.post("/api/voters/import", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const voters = Array.isArray(req.body.voters) ? req.body.voters : [];
  const valid = voters
    .map((v) => ({
      name: String(v.name || "").trim(),
      phone: String(v.phone || "").trim(),
      status: String(v.status || "Pending").trim().toLowerCase() === "verified" ? "Verified" : "Pending",
    }))
    .filter((v) => v.name && v.phone);

  const results = [];
  const chunkSize = 40;
  for (let offset = 0; offset < valid.length; offset += chunkSize) {
    const slice = valid.slice(offset, offset + chunkSize);
    const batch = await prisma.$transaction(
      slice.map((v) =>
        prisma.voter.upsert({
          where: { phone: v.phone },
          update: { name: v.name, status: v.status },
          create: {
            name: v.name,
            phone: v.phone,
            status: v.status,
            secretCode: generateVoterCode(),
            accessRevoked: false,
          },
        })
      )
    );
    results.push(...batch);
  }

  await logAudit("Imported voters", `${results.length} voter records imported`);
  res.status(201).json(results);
}));

app.patch("/api/voters/:id/regenerate", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const voter = await prisma.voter.update({
    where: { id: req.params.id },
    data: { secretCode: generateVoterCode(), accessRevoked: false },
  });
  await logAudit("Regenerated voter code", `${voter.name} received a new secret code`);
  res.json(voter);
}));

app.patch("/api/voters/:id", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const existing = await prisma.voter.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Voter not found." });

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : existing.name;
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : existing.phone;
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : existing.status;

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
  await logAudit("Updated voter", `${updated.name} record updated`);
  res.json(updated);
}));

app.post("/api/voters/bulk-update", requirePermission("voters:manage"), asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : "";
  if (!ids.length) return res.status(400).json({ message: "Select at least one voter to update." });
  if (!["Verified", "Pending"].includes(status)) {
    return res.status(400).json({ message: "Invalid voter status." });
  }

  const result = await prisma.voter.updateMany({ where: { id: { in: ids } }, data: { status } });
  await logAudit("Updated voters", `${result.count} voter records set to ${status}`);
  res.json({ updated: result.count, status });
}));

app.post("/api/voters/bulk-delete", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ message: "Select at least one voter to delete." });

  const result = await prisma.voter.deleteMany({ where: { id: { in: ids } } });
  await logAudit("Deleted voters", `${result.count} voter records deleted by ${req.adminUser.username}`);
  res.json({ deleted: result.count });
}));

app.delete("/api/voters/:id", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  await prisma.voter.delete({ where: { id: req.params.id } });
  await logAudit("Deleted voter", `voter ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.get("/api/results", requirePermission("results:view"), asyncHandler(async (req, res) => {
  const voterId = typeof req.query.voterId === "string" ? req.query.voterId : null;

  const [rawElections, allVoters, voteGroups, allVoteVoterRows, voterElectionRows] = await Promise.all([
    prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.voter.findMany({ select: { id: true, status: true, hasVoted: true } }),
    prisma.vote.groupBy({
      by: ["electionId", "candidateId"],
      _count: { _all: true },
    }),
    prisma.vote.findMany({ select: { voterId: true, electionId: true } }),
    voterId
      ? prisma.vote.findMany({
          where: { voterId },
          select: { electionId: true },
        })
      : Promise.resolve([]),
  ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);

  const totalRegisteredVoters = allVoters.length;
  const totalVoters = allVoters.filter((v) => v.status === "Verified").length;

  const countsByElection = new Map();
  for (const row of voteGroups) {
    if (!countsByElection.has(row.electionId)) countsByElection.set(row.electionId, new Map());
    countsByElection.get(row.electionId).set(row.candidateId, row._count._all);
  }

  const votersByElection = new Map();
  for (const row of allVoteVoterRows) {
    if (!votersByElection.has(row.electionId)) votersByElection.set(row.electionId, new Set());
    if (row.voterId) votersByElection.get(row.electionId).add(row.voterId);
  }

  const votedElectionIds = new Set(voterElectionRows.map((v) => v.electionId));

  const results = elections.map((election) => {
    const perCandidate = countsByElection.get(election.id) || new Map();
    const rawCandidates = (Array.isArray(election.candidates) ? election.candidates : []).map((candidate) => ({
      ...candidate,
      votes: perCandidate.get(candidate.id) || 0,
    }));
    const totalCandidateVotes = rawCandidates.reduce((sum, candidate) => sum + candidate.votes, 0);
    const candidates = rawCandidates.map((candidate) => ({
      ...candidate,
      sharePct:
        totalCandidateVotes > 0 ? Number(((candidate.votes / totalCandidateVotes) * 100).toFixed(1)) : 0,
    }));
    const votersVoted = votersByElection.get(election.id)?.size || 0;
    const denominator = totalRegisteredVoters || totalVoters;

    return {
      ...election,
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

app.get("/api/positions/active", asyncHandler(async (req, res) => {
  const positions = await getActivePositions(prisma);
  const voterId = typeof req.query.voterId === "string" ? req.query.voterId : null;
  const existingVotes = voterId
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
      hasVoted: votedKeys.has(`${position.electionId}:${position.title}`),
      candidates: Array.isArray(position.candidates) ? position.candidates : [],
    }))
  );
}));

app.get("/api/results/podium", requirePermission("results:view"), asyncHandler(async (req, res) => {
  const positionId = typeof req.query.positionId === "string" ? req.query.positionId : null;
  const podium = await buildPodiumResults(prisma, { positionId });
  res.json(podium);
}));

app.post("/api/ballots/submit", asyncHandler(async (req, res) => {
  const { voterId, votes, revokeAfterSubmit = true } = req.body;
  if (!voterId) return res.status(400).json({ message: "voterId is required." });

  const result = await submitFullBallot(prisma, {
    voterId,
    votes,
    revokeAccess: revokeAfterSubmit
      ? async (tx, id) => revokeVoterSecret(id, tx)
      : undefined,
  });

  if (!result.ok) return res.status(result.status).json({ message: result.message });

  await cacheDelByPrefix("elections:");
  await cacheDelByPrefix("results:");
  await logAudit("Submitted full ballot", `${result.positionsSubmitted} position votes recorded`);

  const { smsSenderId } = await getSmsSettings();
  const smsVerification = await dispatchVoterVerificationSms(prisma, voterId, {
    trigger: revokeAfterSubmit ? "ballot_submit_sign_off" : "ballot_submit",
    markSignedOff: Boolean(revokeAfterSubmit),
    senderId: smsSenderId,
    onAudit: logAudit,
  });

  res.status(201).json({
    ok: true,
    votes: result.votes,
    positionsSubmitted: result.positionsSubmitted,
    smsVerification,
  });
}));

app.post("/api/votes", asyncHandler(async (req, res) => {
  const { voterId, electionId, candidateId } = req.body;
  const [voter, election] = await Promise.all([
    prisma.voter.findUnique({ where: { id: voterId } }),
    prisma.election.findUnique({ where: { id: electionId } }),
  ]);

  if (!voter || voter.status !== "Verified") return res.status(403).json({ message: "Only verified voters can vote." });
  if (voter.accessRevoked) return res.status(403).json({ message: "This access code is no longer valid." });
  if (!election || election.status !== "active") return res.status(400).json({ message: "This election is not active." });

  const [hydratedElection] = await hydrateElectionsWithCandidates(prisma, [election]);
  const candidate = (Array.isArray(hydratedElection.candidates) ? hydratedElection.candidates : []).find((item) => item.id === candidateId);
  if (!candidate) return res.status(400).json({ message: "Selected candidate was not found." });

  let vote;
  try {
    vote = await prisma.vote.create({
      data: { voterId, electionId, candidateId, candidateName: candidate.name, position: candidate.position || election.title },
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({ message: "You have already voted in this election." });
    }
    throw error;
  }

  await prisma.voter.update({ where: { id: voterId }, data: { hasVoted: true, votedAt: new Date() } });
  await cacheDelByPrefix("elections:");
  await cacheDelByPrefix("results:");
  await logAudit("Cast vote", `vote - ${election.title}`);

  const { smsSenderId } = await getSmsSettings();
  const smsVerification = await dispatchVoterVerificationSms(prisma, voterId, {
    trigger: "single_vote_cast",
    senderId: smsSenderId,
    onAudit: logAudit,
  });

  res.status(201).json({ ...vote, smsVerification });
}));

app.get("/api/settings", requirePermission("settings:manage"), asyncHandler(async (_req, res) => {
  const settings = await prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} });
  res.json(settings);
}));

app.put("/api/settings", requirePermission("settings:manage"), asyncHandler(async (req, res) => {
  const safeUpdate = sanitizeSettingsInput(req.body);
  const settings = await prisma.setting.upsert({
    where: { singleton: "system" },
    update: safeUpdate,
    create: safeUpdate,
  });
  await logAudit("Updated settings", `System preferences changed by ${req.adminUser.username}`);
  res.json(settings);
}));

app.post("/api/settings/reset-elections", requirePermission("danger:reset"), asyncHandler(async (req, res) => {
  await prisma.vote.deleteMany();
  await prisma.candidate.deleteMany();
  await prisma.position.deleteMany();
  await prisma.election.deleteMany();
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

app.post("/api/settings/purge-logs", requirePermission("danger:purge"), asyncHandler(async (req, res) => {
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const result = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
  await logAudit("Purged audit logs", `${result.count} audit logs older than 90 days purged by ${req.adminUser.username}`);
  res.json({ deleted: result.count });
}));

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
  console.error(error);
  res.status(500).json({ message: "Server error. Please try again." });
});

// Vercel imports the Express app as a serverless function. Keep the listener
// for local development, but do not open a second listener in that runtime.
export { app };

if (process.env.VERCEL !== "1") {
  app.listen(port, "0.0.0.0", () => {
    console.log(`SecureVote server running on http://0.0.0.0:${port}`);
  });
}
