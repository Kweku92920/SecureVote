import { randomBytes, timingSafeEqual } from "node:crypto";
import { hashSessionToken, isHttpsRequest, parseCookieHeader } from "./authService.js";
import { sanitizeUserAgentHint } from "./deviceService.js";

export const VOTER_SESSION_COOKIE_NAME = "sv_voter_session";
export const VOTER_DEVICE_COOKIE_NAME = "sv_voter_device";

export const SESSION_ACTIVE_CONFLICT_MESSAGE =
  "This voting code is already active on another device. Please log out from that device before accessing your account here.";

const LAST_ACTIVE_TOUCH_INTERVAL_MS = 30 * 1000;
const lastActiveTouchCache = new Map();

/**
 * Constant-time comparison between a stored SHA-256 hex digest and a raw token string.
 */
export const verifyTokenHash = (rawToken, storedHash) => {
  if (typeof rawToken !== "string" || typeof storedHash !== "string" || !rawToken || !storedHash) {
    return false;
  }
  const computed = hashSessionToken(rawToken);
  if (computed.length !== storedHash.length) return false;
  return timingSafeEqual(Buffer.from(computed, "hex"), Buffer.from(storedHash, "hex"));
};

/**
 * Extract the voter session token from Authorization: Bearer or HttpOnly cookie.
 */
export const extractVoterSessionToken = (req) => {
  const authHeader = String(req?.headers?.authorization || "");
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && bearer.length >= 20 && bearer.length <= 200) return bearer;
  }
  const cookieToken = parseCookieHeader(req?.headers?.cookie || "", VOTER_SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.length >= 20 && cookieToken.length <= 200) return cookieToken;
  return "";
};

/**
 * Extract the cryptographically random server-issued device binding token (HttpOnly cookie only).
 */
export const extractVoterDeviceBindingToken = (req) => {
  const cookieToken = parseCookieHeader(req?.headers?.cookie || "", VOTER_DEVICE_COOKIE_NAME);
  if (cookieToken && cookieToken.length >= 20 && cookieToken.length <= 200) return cookieToken;
  return "";
};

const buildCookie = (req, name, value, maxAgeSeconds) => {
  const secure = isHttpsRequest(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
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

export const buildVoterSessionCookie = (req, token, maxAgeSeconds) =>
  buildCookie(req, VOTER_SESSION_COOKIE_NAME, token, maxAgeSeconds);

export const buildClearVoterSessionCookie = (req) =>
  buildCookie(req, VOTER_SESSION_COOKIE_NAME, "", 0);

export const buildVoterDeviceCookie = (req, token, maxAgeSeconds) =>
  buildCookie(req, VOTER_DEVICE_COOKIE_NAME, token, maxAgeSeconds);

export const buildClearVoterDeviceCookie = (req) =>
  buildCookie(req, VOTER_DEVICE_COOKIE_NAME, "", 0);

export const appendSetCookie = (res, cookieValue) => {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", [cookieValue]);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieValue]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookieValue]);
  }
};

export const setVoterSessionCookies = (res, req, { sessionToken, deviceBindingToken, maxAgeSeconds }) => {
  appendSetCookie(res, buildVoterSessionCookie(req, sessionToken, maxAgeSeconds));
  appendSetCookie(res, buildVoterDeviceCookie(req, deviceBindingToken, maxAgeSeconds));
};

export const clearVoterSessionCookies = (res, req) => {
  appendSetCookie(res, buildClearVoterSessionCookie(req));
  appendSetCookie(res, buildClearVoterDeviceCookie(req));
};

const isSessionExpired = (session, nowMs = Date.now()) => {
  if (!session?.expiresAt) return true;
  const expiresMs =
    session.expiresAt instanceof Date
      ? session.expiresAt.getTime()
      : new Date(session.expiresAt).getTime();
  return Number.isNaN(expiresMs) || expiresMs <= nowMs;
};

/**
 * Strip sensitive internal fields (including raw secretCode and session hashes) from voter responses.
 */
export const sanitizeVoterForClient = (voter, { sessionExpiresAt, ballotSessionMinutes } = {}) => ({
  role: "voter",
  id: voter.id,
  name: voter.name,
  phone: voter.phone,
  status: voter.status,
  hasVoted: Boolean(voter.hasVoted),
  accessRevoked: Boolean(voter.accessRevoked),
  votedAt: voter.votedAt || null,
  signedOffAt: voter.signedOffAt || null,
  smsStatus: voter.smsStatus || "not_sent",
  smsVerificationCode: voter.smsVerificationCode || null,
  ...(sessionExpiresAt ? { sessionExpiresAt } : {}),
  ...(ballotSessionMinutes !== undefined ? { ballotSessionMinutes } : {}),
});

/**
 * Atomically acquire an exclusive single-device session for a voter.
 * Enforced by a UNIQUE database index on voterId (both MongoDB and in-memory adapter),
 * ensuring concurrent login attempts can never both succeed.
 */
export const acquireVoterSession = async (
  prisma,
  { voterId, ballotSessionMinutes, clientIp = "", userAgent = "", deviceId = null }
) => {
  const cleanVoterId = String(voterId || "").trim();
  const ttlMinutes = Number.isFinite(Number(ballotSessionMinutes)) && Number(ballotSessionMinutes) > 0
    ? Number(ballotSessionMinutes)
    : 15;
  const maxAgeSeconds = Math.floor(ttlMinutes * 60);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + maxAgeSeconds * 1000);

  const sessionToken = randomBytes(32).toString("base64url");
  const deviceBindingToken = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(sessionToken);
  const deviceBindingHash = hashSessionToken(deviceBindingToken);
  const deviceHint = sanitizeUserAgentHint(userAgent);

  const attemptCreate = () =>
    prisma.voterSession.create({
      data: {
        voterId: cleanVoterId,
        tokenHash,
        deviceBindingHash,
        deviceId: deviceId ? String(deviceId) : null,
        deviceHint,
        createdIp: clientIp ? String(clientIp).slice(0, 64) : "",
        lastActiveAt: now,
        expiresAt,
      },
    });

  try {
    const session = await attemptCreate();
    return {
      ok: true,
      session,
      sessionToken,
      deviceBindingToken,
      expiresAt,
      maxAgeSeconds,
    };
  } catch (err) {
    if (err?.code !== "P2002") throw err;

    // A session record already exists for this voter — inspect whether it has expired.
    const existing = await prisma.voterSession.findUnique({ where: { voterId: cleanVoterId } });
    if (existing && isSessionExpired(existing, now.getTime())) {
      // Conditionally delete ONLY the exact expired record so a concurrent winner is never evicted.
      await prisma.voterSession
        .deleteMany({
          where: {
            id: existing.id,
            voterId: cleanVoterId,
            expiresAt: { lte: now },
          },
        })
        .catch(() => {});

      try {
        const reclaimed = await attemptCreate();
        return {
          ok: true,
          session: reclaimed,
          sessionToken,
          deviceBindingToken,
          expiresAt,
          maxAgeSeconds,
        };
      } catch (retryErr) {
        if (retryErr?.code !== "P2002") throw retryErr;
      }
    }

    return {
      ok: false,
      status: 409,
      code: "SESSION_ACTIVE_ON_OTHER_DEVICE",
      message: SESSION_ACTIVE_CONFLICT_MESSAGE,
    };
  }
};

/**
 * Throttled non-blocking update to lastActiveAt on an active voter session.
 */
export const touchVoterSessionActivity = (prisma, sessionId) => {
  if (!sessionId) return;
  const now = Date.now();
  const prev = lastActiveTouchCache.get(sessionId) || 0;
  if (now - prev < LAST_ACTIVE_TOUCH_INTERVAL_MS) return;
  lastActiveTouchCache.set(sessionId, now);
  if (lastActiveTouchCache.size > 5000) {
    const oldest = lastActiveTouchCache.keys().next().value;
    if (oldest) lastActiveTouchCache.delete(oldest);
  }
  prisma.voterSession
    .update({ where: { id: sessionId }, data: { lastActiveAt: new Date(now) } })
    .catch(() => {});
};

/**
 * Validate the incoming request's voter session token AND HttpOnly device binding cookie
 * against the server-stored VoterSession and current Voter record.
 */
export const validateActiveVoterSession = async (prisma, req) => {
  const sessionToken = extractVoterSessionToken(req);
  if (!sessionToken) {
    return {
      ok: false,
      status: 401,
      code: "VOTER_SESSION_REQUIRED",
      message: "Your voting session is missing or has ended. Please sign in with your secret code.",
    };
  }

  const deviceBindingToken = extractVoterDeviceBindingToken(req);
  if (!deviceBindingToken) {
    return {
      ok: false,
      status: 403,
      code: "VOTER_DEVICE_MISMATCH",
      message: SESSION_ACTIVE_CONFLICT_MESSAGE,
    };
  }

  const tokenHash = hashSessionToken(sessionToken);
  const session = await prisma.voterSession.findUnique({ where: { tokenHash } });
  if (!session) {
    return {
      ok: false,
      status: 401,
      code: "VOTER_SESSION_INVALID",
      message: "Your voting session has ended or been revoked. Please sign in again.",
    };
  }

  // Constant-time verification of the server-issued device binding token.
  if (!verifyTokenHash(deviceBindingToken, session.deviceBindingHash)) {
    return {
      ok: false,
      status: 403,
      code: "VOTER_DEVICE_MISMATCH",
      message: SESSION_ACTIVE_CONFLICT_MESSAGE,
    };
  }

  // Enforce exact expiration before querying voter state.
  if (isSessionExpired(session)) {
    await prisma.voterSession.deleteMany({ where: { id: session.id } }).catch(() => {});
    return {
      ok: false,
      status: 401,
      code: "VOTER_SESSION_EXPIRED",
      message: "Your voting session has expired. Please sign in again to continue.",
    };
  }

  // If Registered Device Restriction is enabled and session was linked to an authorized device, enforce match.
  if (req.deviceRestrictionEnabled && session.deviceId) {
    if (!req.authorizedDevice || req.authorizedDevice.id !== session.deviceId) {
      return {
        ok: false,
        status: 403,
        code: "VOTER_DEVICE_MISMATCH",
        message: SESSION_ACTIVE_CONFLICT_MESSAGE,
      };
    }
  }

  const voter = await prisma.voter.findUnique({ where: { id: session.voterId } });
  if (!voter || voter.status !== "Verified" || voter.accessRevoked) {
    await prisma.voterSession.deleteMany({ where: { voterId: session.voterId } }).catch(() => {});
    return {
      ok: false,
      status: 401,
      code: voter?.accessRevoked ? "VOTER_ACCESS_REVOKED" : "VOTER_SESSION_INVALID",
      message: voter?.accessRevoked
        ? "Your voting code has been revoked or already used."
        : "Your voter account is no longer active.",
    };
  }

  touchVoterSessionActivity(prisma, session.id);
  return { ok: true, session, voter };
};

/**
 * Logout handler helper: verifies that BOTH the session token and the device binding cookie
 * match the stored session before invalidating it (prevents forced remote logout by another device).
 */
export const logoutVoterSession = async (prisma, req) => {
  const sessionToken = extractVoterSessionToken(req);
  const deviceBindingToken = extractVoterDeviceBindingToken(req);

  if (!sessionToken) {
    return { ok: true, deleted: false, voterId: null };
  }

  const tokenHash = hashSessionToken(sessionToken);
  const session = await prisma.voterSession.findUnique({ where: { tokenHash } });
  if (!session) {
    return { ok: true, deleted: false, voterId: null };
  }

  if (!deviceBindingToken || !verifyTokenHash(deviceBindingToken, session.deviceBindingHash)) {
    return { ok: false, deleted: false, mismatch: true, voterId: null };
  }

  const result = await prisma.voterSession.deleteMany({
    where: { id: session.id, tokenHash },
  });
  return { ok: true, deleted: result.count > 0, voterId: session.voterId };
};

export const revokeAllSessionsForVoter = async (prisma, voterId) => {
  if (!voterId || !prisma?.voterSession?.deleteMany) return { count: 0 };
  return prisma.voterSession.deleteMany({ where: { voterId: String(voterId) } }).catch(() => ({ count: 0 }));
};

export const revokeAllSessionsForVoters = async (prisma, voterIds = []) => {
  const ids = Array.isArray(voterIds) ? voterIds.map((id) => String(id || "").trim()).filter(Boolean) : [];
  if (!ids.length || !prisma?.voterSession?.deleteMany) return { count: 0 };
  return prisma.voterSession.deleteMany({ where: { voterId: { in: ids } } }).catch(() => ({ count: 0 }));
};
