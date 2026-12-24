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
  ADMIN_SESSION_IDLE_TTL_MS,
  adminAccountKey,
  hashPassword,
  hashTokenId,
  sanitizeAdmin,
  signSessionToken,
  signVoterSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyVoterSessionToken,
  voterAccountKey,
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDist = path.resolve(__dirname, "../../frontend/dist");

const app = express();
const port = Number(process.env.PORT || 3000);
const allowedOrigin = process.env.CLIENT_URL || true;

app.use(compression());
app.use(cors({ origin: allowedOrigin, credentials: true }));
app.use(express.json({ limit: "2mb" }));
if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

const revokeVoterSecret = async (voterId, client = prisma) =>
  client.voter.update({
    where: { id: voterId },
    data: {
      accessRevoked: true,
      secretCode: `REVOKED-${Date.now()}-${generateVoterCode().replace(/^VOT-/, "")}`,
    },
  });

const getBallotSessionMinutes = async () => {
  const settings = await prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} });
  const minutes = Number(settings.ballotSessionMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 15;
};

const logAudit = async (event, details) => {
  enqueueJob("audit", () => prisma.auditLog.create({ data: { event, details } })).catch(() => {});
};

const getElectionVoteCounts = async () => {
  const votes = await cached("elections:vote-counts", () =>
    prisma.vote.groupBy({ by: ["electionId"], _count: { _all: true } })
  );
  return new Map(votes.map((vote) => [vote.electionId, vote._count._all]));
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

const extractBearerToken = (req) => {
  const header = String(req.headers.authorization || "");
  if (!header.startsWith("Bearer ")) return null;
  return header.slice(7).trim() || null;
};

const ALREADY_LOGGED_IN_MESSAGE =
  "This account is already logged in on another device. Please log out from the active device first.";

const acquireSingleSession = async ({ role, subjectId, accountKey, tokenIdHash, expiresAt, absoluteExpiresAt, req }) => {
  try {
    await prisma.session.acquire({
      accountKey,
      role,
      subjectId,
      tokenIdHash,
      expiresAt,
      absoluteExpiresAt,
      userAgent: req.headers["user-agent"] || "",
    });
    return true;
  } catch (err) {
    if (err?.code === "P2002") return false;
    throw err;
  }
};

const resolveAdminSession = async (req) => {
  const token = extractBearerToken(req);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const activeSession = await prisma.session.validateAndTouch({
    accountKey: payload.accountKey,
    tokenIdHash: hashTokenId(payload.jti),
    idleMs: ADMIN_SESSION_IDLE_TTL_MS,
  });
  if (!activeSession) return null;

  if (payload.isEnvAdmin) {
    const envAdmin = getEnvAdmin();
    if (!envAdmin || !safeCompare(payload.username, envAdmin.username)) {
      return null;
    }
    return {
      id: null,
      username: envAdmin.username,
      name: "Election Administrator",
      roleType: ROLES.SUPER_ADMIN,
      isEnvAdmin: true,
      sessionAccountKey: payload.accountKey,
      sessionTokenIdHash: hashTokenId(payload.jti),
    };
  }

  if (!payload.sub) return null;
  const dbAdmin = await prisma.admin.findUnique({ where: { id: payload.sub } });
  if (!dbAdmin) return null;
  return {
    id: dbAdmin.id,
    username: dbAdmin.username,
    name: dbAdmin.name,
    roleType: normalizeRole(dbAdmin.role),
    isEnvAdmin: false,
    sessionAccountKey: payload.accountKey,
    sessionTokenIdHash: hashTokenId(payload.jti),
  };
};

const resolveVoterSession = async (req) => {
  const token = extractBearerToken(req);
  if (!token) return null;
  const payload = verifyVoterSessionToken(token);
  if (!payload) return null;

  const activeSession = await prisma.session.validateAndTouch({
    accountKey: payload.accountKey,
    tokenIdHash: hashTokenId(payload.jti),
    idleMs: 0,
  });
  if (!activeSession) return null;

  const voter = await prisma.voter.findUnique({ where: { id: payload.sub } });
  if (!voter || voter.accessRevoked || voter.status !== "Verified") {
    await prisma.session.release({
      accountKey: payload.accountKey,
      tokenIdHash: hashTokenId(payload.jti),
    });
    return null;
  }

  return {
    voter,
    accountKey: payload.accountKey,
    tokenIdHash: hashTokenId(payload.jti),
  };
};

const requireVoterSession = asyncHandler(async (req, res, next) => {
  const session = await resolveVoterSession(req);
  if (!session) {
    return res.status(401).json({
      message: "Your voting session has ended. Please sign in again.",
      code: "VOTER_AUTH_REQUIRED",
    });
  }
  req.voterUser = session.voter;
  req.voterSession = session;
  next();
});

const requirePermission = (permission) =>
  asyncHandler(async (req, res, next) => {
    const admin = await resolveAdminSession(req);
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
  return allowed;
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
  };
  const session = signSessionToken({ ...user, isEnvAdmin: false });
  const acquired = await acquireSingleSession({
    role: "admin",
    subjectId: admin.id,
    accountKey: session.accountKey,
    tokenIdHash: session.tokenIdHash,
    expiresAt: session.expiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    req,
  });
  if (!acquired) {
    return res.status(409).json({
      message: ALREADY_LOGGED_IN_MESSAGE,
      code: "SESSION_ALREADY_ACTIVE",
    });
  }
  res.status(201).json({ user, token: session.token });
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
    const user = {
      role: "admin",
      username: dbAdmin.username,
      name: dbAdmin.name,
      roleType,
      id: dbAdmin.id,
    };
    const session = signSessionToken({ ...user, isEnvAdmin: false });
    const acquired = await acquireSingleSession({
      role: "admin",
      subjectId: dbAdmin.id,
      accountKey: session.accountKey,
      tokenIdHash: session.tokenIdHash,
      expiresAt: session.expiresAt,
      absoluteExpiresAt: session.absoluteExpiresAt,
      req,
    });
    if (!acquired) {
      await logAudit("Blocked duplicate login", `Blocked concurrent admin sign-in for ${dbAdmin.username}`);
      return res.status(409).json({
        message: ALREADY_LOGGED_IN_MESSAGE,
        code: "SESSION_ALREADY_ACTIVE",
      });
    }
    await logAudit("Admin login", `${dbAdmin.name} (${dbAdmin.username}) signed in as ${roleType}`);
    return res.json({ user, token: session.token });
  }

  // Optional environment-level super admin (only active when BOTH env vars are explicitly set)
  const envAdmin = getEnvAdmin();
  if (envAdmin && safeCompare(username, envAdmin.username) && safeCompare(password, envAdmin.password)) {
    const user = {
      role: "admin",
      username,
      name: "Election Administrator",
      roleType: ROLES.SUPER_ADMIN,
      isEnvAdmin: true,
    };
    const session = signSessionToken({
      id: null,
      username,
      name: user.name,
      roleType: ROLES.SUPER_ADMIN,
      isEnvAdmin: true,
    });
    const acquired = await acquireSingleSession({
      role: "admin",
      subjectId: null,
      accountKey: session.accountKey,
      tokenIdHash: session.tokenIdHash,
      expiresAt: session.expiresAt,
      absoluteExpiresAt: session.absoluteExpiresAt,
      req,
    });
    if (!acquired) {
      await logAudit("Blocked duplicate login", `Blocked concurrent admin sign-in for ${username}`);
      return res.status(409).json({
        message: ALREADY_LOGGED_IN_MESSAGE,
        code: "SESSION_ALREADY_ACTIVE",
      });
    }
    await logAudit("Admin login", `Administrator ${username} signed in as Super Admin`);
    return res.json({ user, token: session.token });
  }

  return res.status(401).json({ message: "Invalid administrator credentials." });
}));

app.get("/api/auth/admin/me", asyncHandler(async (req, res) => {
  const admin = await resolveAdminSession(req);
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

app.post("/api/auth/logout", asyncHandler(async (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    const payload = verifySessionToken(token) || verifyVoterSessionToken(token);
    if (payload) {
      await prisma.session.release({
        accountKey: payload.accountKey,
        tokenIdHash: hashTokenId(payload.jti),
      });
    }
  }
  res.json({ ok: true });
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
  const sessionTtlMs = ballotSessionMinutes * 60 * 1000;
  const session = signVoterSessionToken({ id: voter.id, name: voter.name, sessionTtlMs });

  const acquired = await acquireSingleSession({
    role: "voter",
    subjectId: voter.id,
    accountKey: session.accountKey,
    tokenIdHash: session.tokenIdHash,
    expiresAt: session.expiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    req,
  });
  if (!acquired) {
    await logAudit("Blocked duplicate login", `Blocked concurrent voter sign-in for ${voter.name}`);
    return res.status(409).json({
      message: ALREADY_LOGGED_IN_MESSAGE,
      code: "SESSION_ALREADY_ACTIVE",
    });
  }

  const sessionExpiresAt = session.expiresAt.toISOString();
  await logAudit("Voter login", `${voter.name} accessed voter dashboard`);
  const { secretCode: _omitted, ...safeVoter } = voter;
  res.json({
    token: session.token,
    user: {
      role: "voter",
      ...safeVoter,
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
  await prisma.session.deleteByAccountKey(voterAccountKey(voterId));
  await logAudit("Revoked voter access", `${voter.name} secret code retired after voting`);
  res.json({ ok: true });
}));

app.get("/api/dashboard", requirePermission("dashboard:view"), asyncHandler(async (_req, res) => {
  const [rawElections, totalVotes, voters, alerts] = await Promise.all([
    prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.vote.count(),
    prisma.voter.count(),
    prisma.auditLog.count({ where: { event: { contains: "Duplicate" } } }),
  ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawElections);
  const counts = await getElectionVoteCounts();
  res.json({
    stats: {
      activeElections: elections.filter((election) => election.status === "active").length,
      totalVotes,
      registeredVoters: voters,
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
    await prisma.session.deleteByAccountKey(adminAccountKey(req.params.id));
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
  await prisma.session.deleteByAccountKey(adminAccountKey(req.params.id));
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
  const voteCount = await prisma.vote.count({ where: { electionId: election.id } });
  res.json(toElectionSummary(hydrated, voteCount));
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

  const candidate = await createCandidate(prisma, { electionId, name, position, photoUrl, party });
  await logAudit("Created candidate", `${candidate.name} added to ${election.title}`);
  res.status(201).json(candidate);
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

  const candidate = await updateCandidate(prisma, req.params.id, { electionId, name, position, photoUrl, party });
  await logAudit("Updated candidate", `${candidate.name} updated in ${election.title}`);
  res.json(candidate);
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
  const voteCount = await prisma.vote.count({ where: { electionId: election.id } });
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
  const voteCount = await prisma.vote.count({ where: { electionId: updated.id } });
  res.json(toElectionSummary(hydrated, voteCount));
}));

app.delete("/api/elections/:id", requirePermission("elections:delete"), asyncHandler(async (req, res) => {
  await prisma.election.delete({ where: { id: req.params.id } });
  await invalidateCandidateCaches();
  await logAudit("Deleted election", `election ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.get("/api/voters", requirePermission("voters:manage"), asyncHandler(async (_req, res) => {
  const voters = await prisma.voter.findMany({ orderBy: { createdAt: "desc" } });
  res.json(voters);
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
  await prisma.session.deleteByAccountKey(voterAccountKey(req.params.id));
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
  if (status !== "Verified") {
    await prisma.session.deleteByAccountKey(voterAccountKey(req.params.id));
  }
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
  if (status !== "Verified") {
    await prisma.session.deleteByAccountKeys(ids.map((id) => voterAccountKey(id)));
  }
  await logAudit("Updated voters", `${result.count} voter records set to ${status}`);
  res.json({ updated: result.count, status });
}));

app.post("/api/voters/bulk-delete", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ message: "Select at least one voter to delete." });

  const result = await prisma.voter.deleteMany({ where: { id: { in: ids } } });
  await prisma.session.deleteByAccountKeys(ids.map((id) => voterAccountKey(id)));
  await logAudit("Deleted voters", `${result.count} voter records deleted by ${req.adminUser.username}`);
  res.json({ deleted: result.count });
}));

app.delete("/api/voters/:id", requirePermission("voters:delete"), asyncHandler(async (req, res) => {
  await prisma.voter.delete({ where: { id: req.params.id } });
  await prisma.session.deleteByAccountKey(voterAccountKey(req.params.id));
  await logAudit("Deleted voter", `voter ${req.params.id} by ${req.adminUser.username}`);
  res.status(204).end();
}));

app.get("/api/results", requirePermission("results:view"), asyncHandler(async (req, res) => {
  const voterId = typeof req.query.voterId === "string" ? req.query.voterId : null;

  const [rawElections, totalVoters, voteGroups, voterElectionRows] = await Promise.all([
    prisma.election.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.voter.count({ where: { status: "Verified" } }),
    prisma.vote.groupBy({
      by: ["electionId", "candidateId"],
      _count: { _all: true },
    }),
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

  const votedElectionIds = new Set(voterElectionRows.map((v) => v.electionId));

  const results = elections.map((election) => {
    const perCandidate = countsByElection.get(election.id) || new Map();
    const candidates = (Array.isArray(election.candidates) ? election.candidates : []).map((candidate) => ({
      ...candidate,
      votes: perCandidate.get(candidate.id) || 0,
    }));
    const votesCast = candidates.reduce((sum, candidate) => sum + candidate.votes, 0);
    return {
      ...election,
      totalVoters,
      votesCast,
      candidates,
      ...(voterId ? { hasVoted: votedElectionIds.has(election.id) } : {}),
    };
  });

  res.json(results);
}));

app.get("/api/positions/active", requireVoterSession, asyncHandler(async (req, res) => {
  const positions = await getActivePositions(prisma);
  const voterId = req.voterUser.id;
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

app.post("/api/ballots/submit", requireVoterSession, asyncHandler(async (req, res) => {
  const voterId = req.voterUser.id;
  const { votes, revokeAfterSubmit = true } = req.body;

  const result = await submitFullBallot(prisma, {
    voterId,
    votes,
    revokeAccess: revokeAfterSubmit
      ? async (tx, id) => revokeVoterSecret(id, tx)
      : undefined,
  });

  if (!result.ok) return res.status(result.status).json({ message: result.message });

  if (revokeAfterSubmit) {
    await prisma.session.release({
      accountKey: req.voterSession.accountKey,
      tokenIdHash: req.voterSession.tokenIdHash,
    });
  }
  await cacheDelByPrefix("elections:");
  await cacheDelByPrefix("results:");
  await logAudit("Submitted full ballot", `${result.positionsSubmitted} position votes recorded`);
  res.status(201).json({
    ok: true,
    votes: result.votes,
    positionsSubmitted: result.positionsSubmitted,
  });
}));

app.post("/api/votes", requireVoterSession, asyncHandler(async (req, res) => {
  const voterId = req.voterUser.id;
  const { electionId, candidateId } = req.body;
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

  await prisma.voter.update({ where: { id: voterId }, data: { hasVoted: true } });
  await cacheDelByPrefix("elections:");
  await cacheDelByPrefix("results:");
  await logAudit("Cast vote", `vote - ${election.title}`);
  res.status(201).json(vote);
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
  await prisma.election.deleteMany();
  await prisma.voter.updateMany({ data: { hasVoted: false, accessRevoked: false } });
  await prisma.session.deleteByRole("voter");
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
