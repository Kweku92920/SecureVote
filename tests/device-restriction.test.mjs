import assert from "node:assert/strict";
import http from "node:http";
import {
  DEVICE_ACCESS_DENIED_MESSAGE,
  DEVICE_COOKIE_NAME,
  DEVICE_RESTRICTION_EMPTY_WARNING,
  buildDeviceCookie,
  generateDeviceToken,
  generateEnrollmentCode,
  hashDeviceSecret,
  normalizeEnrollmentCode,
  sanitizeDeviceRecord,
  sanitizeUserAgentHint,
} from "../backend/src/deviceService.js";

// ─── 1. Unit Tests ────────────────────────────────────────────────────────────
console.log("=== 1. Unit Tests: deviceService ===");

const tok1 = generateDeviceToken();
const tok2 = generateDeviceToken();
assert.ok(tok1.length >= 40, "Device token must have strong entropy");
assert.notEqual(tok1, tok2, "Device tokens must be unique");
assert.equal(hashDeviceSecret(tok1).length, 64, "SHA-256 hex digest expected");
assert.notEqual(hashDeviceSecret(tok1), tok1, "Hash must never equal raw token");

const code1 = generateEnrollmentCode();
const code2 = generateEnrollmentCode();
assert.match(code1, /^DEV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
assert.notEqual(code1, code2);
assert.equal(normalizeEnrollmentCode(`  ${code1.toLowerCase()}  `), code1);

const httpCookie = buildDeviceCookie({ headers: { host: "localhost:3000" }, protocol: "http" }, tok1);
assert.ok(httpCookie.includes(`${DEVICE_COOKIE_NAME}=`));
assert.ok(httpCookie.includes("HttpOnly"));
assert.ok(httpCookie.includes("SameSite=Lax"));

const httpsCookie = buildDeviceCookie(
  { headers: { "x-forwarded-proto": "https" }, protocol: "https" },
  tok1
);
assert.ok(httpsCookie.includes("HttpOnly"));
assert.ok(httpsCookie.includes("SameSite=None"));
assert.ok(httpsCookie.includes("Secure"));
assert.ok(httpsCookie.includes("Partitioned"));

assert.equal(
  sanitizeUserAgentHint("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"),
  "Chrome on Windows"
);

const sanitized = sanitizeDeviceRecord({
  id: "d1",
  name: "Booth 1",
  status: "active",
  tokenHash: "secret-hash",
  enrollmentCodeHash: "code-hash",
  usedEnrollmentCodeHash: "used-hash",
  enrollmentExpiresAt: null,
});
assert.equal(sanitized.tokenHash, undefined, "Must strip tokenHash");
assert.equal(sanitized.enrollmentCodeHash, undefined, "Must strip enrollmentCodeHash");
assert.equal(sanitized.usedEnrollmentCodeHash, undefined, "Must strip usedEnrollmentCodeHash");
assert.equal(sanitized.isBound, true);
console.log("PASS: Unit tests passed.");

// ─── 2. Isolated In-Memory Integration & Security Tests (NEVER touches Atlas) ─
delete process.env.DATABASE_URL;
delete process.env.MONGODB_URI;
delete process.env.K_SERVICE;
delete process.env.VERCEL;
process.env.NODE_ENV = "test";

const { app } = await import("../backend/src/server.js");
const { prisma } = await import("../backend/src/prisma.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const extractAllCookies = (res) => {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  if (list.length) {
    return list
      .map((header) => header.split(";")[0])
      .filter((pair) => pair.includes("="));
  }
  const single = res.headers.get("set-cookie");
  if (!single) return [];
  return single
    .split(/,\s*(?=[^;=\s]+=)/)
    .map((header) => header.split(";")[0])
    .filter((pair) => pair.includes("="));
};

const mergeCookiePairs = (...sources) => {
  const map = new Map();
  for (const src of sources) {
    if (!src) continue;
    const parts = Array.isArray(src) ? src : String(src).split(";").map((s) => s.trim());
    for (const part of parts) {
      if (!part || !part.includes("=")) continue;
      const eq = part.indexOf("=");
      map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
};

const extractCookiePair = (res, name = DEVICE_COOKIE_NAME) => {
  const pairs = extractAllCookies(res);
  return pairs.find((pair) => pair.startsWith(`${name}=`)) || "";
};

const req = async (method, urlPath, { body, headers = {}, token, cookie } = {}) => {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "SecureVote",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
};

try {
  // Seed Super Admin, regular Admin WITH settings:view + settings:manage overrides, and Viewer
  const setupRes = await req("POST", "/api/auth/admin/setup", {
    body: { name: "Root Super Admin", username: "superadmin", password: "StrongPassword123!" },
  });
  assert.equal(setupRes.status, 201);
  const superAdminToken = setupRes.json.token;

  const adminCreate = await req("POST", "/api/admins", {
    token: superAdminToken,
    body: {
      name: "Delegated Settings Admin",
      username: "admin_settings",
      password: "StrongPassword123!",
      role: "Admin",
      customPermissions: ["settings:view", "settings:manage"],
    },
  });
  assert.equal(adminCreate.status, 201);
  const adminLogin = await req("POST", "/api/auth/admin", {
    body: { username: "admin_settings", password: "StrongPassword123!" },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.json.token;

  const viewerCreate = await req("POST", "/api/admins", {
    token: superAdminToken,
    body: { name: "ReadOnly Viewer", username: "viewer1", password: "StrongPassword123!", role: "Viewer" },
  });
  assert.equal(viewerCreate.status, 201);
  const viewerLogin = await req("POST", "/api/auth/admin", {
    body: { username: "viewer1", password: "StrongPassword123!" },
  });
  assert.equal(viewerLogin.status, 200);
  const viewerToken = viewerLogin.json.token;

  const election = await prisma.election.create({
    data: { title: "Device Access Election", status: "active", candidates: [] },
  });
  await prisma.position.create({
    data: { electionId: election.id, title: "President", description: "Lead", order: 0 },
  });
  const candidate = await prisma.candidate.create({
    data: { electionId: election.id, name: "Candidate A", position: "President", party: "Party A" },
  });
  const voter1 = await prisma.voter.create({
    data: { name: "Synthetic Voter 1", phone: "+15550000101", secretCode: "VOT-DEV-0001", status: "Verified" },
  });
  const voter2 = await prisma.voter.create({
    data: { name: "Synthetic Voter 2", phone: "+15550000102", secretCode: "VOT-DEV-0002", status: "Verified" },
  });

  // 1. Settings API defaults to deviceRestrictionEnabled=false and NO IP restriction fields
  let r = await req("GET", "/api/settings", { token: superAdminToken });
  assert.equal(r.status, 200);
  assert.equal(r.json.deviceRestrictionEnabled, false, "Must be DISABLED by default");
  assert.equal(r.json.deviceAccessEnforced, false);
  assert.equal(r.json.activeDeviceCount, 0);
  assert.equal(r.json.deviceAccessWarning, null, "No blocking warning when disabled");
  assert.equal(r.json.ipRestriction, undefined, "ipRestriction must be removed");
  assert.equal(r.json.allowedIps, undefined, "allowedIps must be removed");
  assert.equal(r.json.deviceRestriction, undefined, "legacy deviceRestriction field must be removed");

  // Attempting to pass obsolete IP fields to PUT /api/settings is safely ignored
  r = await req("PUT", "/api/settings", {
    token: superAdminToken,
    body: { ipRestriction: true, allowedIps: ["10.0.0.1"], deviceRestriction: true },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.deviceRestrictionEnabled, false);
  assert.equal(r.json.ipRestriction, undefined);
  assert.equal(r.json.allowedIps, undefined);

  // 1b. With restriction OFF (default), unregistered devices CAN access portal & voter auth normally
  r = await req("GET", "/api/voter-access/status");
  assert.equal(r.status, 200, "Unregistered device must be allowed when restriction is OFF");
  assert.equal(r.json.allowed, true);
  assert.equal(r.json.deviceRestrictionEnabled, false);

  // Invalid voter secret code is STILL rejected when restriction is OFF
  r = await req("POST", "/api/auth/voter", { body: { secretCode: "VOT-INVALID-9999" } });
  assert.equal(r.status, 401);

  // Eligible voter can sign in and load ballot on any unregistered device when restriction is OFF
  r = await req("POST", "/api/auth/voter", { body: { secretCode: voter1.secretCode } });
  assert.equal(r.status, 200);
  const v1OffToken = r.json.sessionToken;
  const v1OffCookie = mergeCookiePairs(extractAllCookies(r));
  r = await req("GET", `/api/positions/active?voterId=${voter1.id}`, {
    token: v1OffToken,
    cookie: v1OffCookie,
  });
  assert.equal(r.status, 200);
  // Cleanly log out before testing Device Restriction ON with the same voter code
  const v1OffLogout = await req("POST", "/api/auth/voter/logout", {
    token: v1OffToken,
    cookie: v1OffCookie,
  });
  assert.equal(v1OffLogout.status, 200);

  // Non-Super Admin (even with settings:manage!) CANNOT enable or disable deviceRestrictionEnabled
  const adminToggleDenied = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { deviceRestrictionEnabled: true },
  });
  assert.equal(adminToggleDenied.status, 403, "Delegated Admin must NOT toggle deviceRestrictionEnabled");
  assert.equal(adminToggleDenied.json.code, "SUPER_ADMIN_REQUIRED");

  const viewerToggleDenied = await req("PUT", "/api/settings", {
    token: viewerToken,
    body: { deviceRestrictionEnabled: true },
  });
  assert.equal(viewerToggleDenied.status, 403, "Viewer must NOT toggle deviceRestrictionEnabled");

  // Super Admin can still pre-register devices while restriction is OFF
  r = await req("POST", "/api/devices", {
    token: superAdminToken,
    body: { name: "Pre-registered Booth", notes: "Prepared before enabling", autoApproveOnEnroll: true },
  });
  assert.equal(r.status, 201);
  const preRegId = r.json.device.id;
  await req("DELETE", `/api/devices/${preRegId}`, { token: superAdminToken });

  // 1c. Super Admin enables Registered Device Restriction -> takes effect IMMEDIATELY without restart!
  r = await req("PUT", "/api/settings", {
    token: superAdminToken,
    body: { deviceRestrictionEnabled: true },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.deviceRestrictionEnabled, true);
  assert.equal(r.json.deviceAccessEnforced, true);
  assert.equal(r.json.deviceAccessWarning, DEVICE_RESTRICTION_EMPTY_WARNING);

  // 2. When ENABLED with 0 active devices, ALL 7 voter endpoints block unregistered devices!
  for (const [method, urlPath, body] of [
    ["GET", "/api/voter-access/status"],
    ["POST", "/api/auth/voter", { secretCode: voter1.secretCode }],
    ["POST", "/api/auth/revoke-access", { voterId: voter1.id, secretCode: voter1.secretCode }],
    ["GET", `/api/positions/active?voterId=${voter1.id}`],
    ["POST", "/api/ballots/confirm", { voterId: voter1.id }],
    ["POST", "/api/ballots/submit", { voterId: voter1.id, votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }] }],
    ["POST", "/api/votes", { voterId: voter1.id, electionId: election.id, candidateId: candidate.id }],
  ]) {
    const blocked = await req(method, urlPath, { body });
    assert.equal(blocked.status, 403, `Expected 403 on ${method} ${urlPath}`);
    assert.equal(blocked.json.code, "DEVICE_NOT_AUTHORIZED");
    assert.equal(blocked.json.message, DEVICE_ACCESS_DENIED_MESSAGE);
  }

  // 3. Super Admin-ONLY access to device management (even Admin with settings:manage is DENIED!)
  for (const tok of [adminToken, viewerToken]) {
    for (const [method, urlPath, body] of [
      ["GET", "/api/devices"],
      ["POST", "/api/devices", { name: "Sneaky Device" }],
      ["PATCH", "/api/devices/nonexistent", { status: "active" }],
      ["POST", "/api/devices/nonexistent/reissue-code", {}],
      ["DELETE", "/api/devices/nonexistent"],
    ]) {
      const denied = await req(method, urlPath, { token: tok, body });
      assert.equal(denied.status, 403, `Non-Super Admin must get 403 on ${method} ${urlPath}`);
      assert.equal(denied.json.code, "SUPER_ADMIN_REQUIRED");
    }
  }

  // 4. Forged/spoofed tokens, headers, user-agents, and body IDs are strictly blocked
  r = await req("POST", "/api/auth/voter", {
    body: { secretCode: voter1.secretCode, deviceId: "booth-1", deviceToken: "fake" },
    headers: {
      "X-Device-Id": "booth-1",
      "X-Device-Token": "fake",
      "User-Agent": "AuthorizedPollingKiosk/1.0",
    },
    cookie: `${DEVICE_COOKIE_NAME}=${generateDeviceToken()}`,
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "DEVICE_NOT_AUTHORIZED");

  // 5. Super Admin enrolls Booth Alpha via one-time enrollment code -> HttpOnly cookie, zero token leak
  const alphaCreate = await req("POST", "/api/devices", {
    token: superAdminToken,
    body: { name: "Booth Alpha", notes: "Hall A", autoApproveOnEnroll: true },
  });
  assert.equal(alphaCreate.status, 201);
  const boothAlphaId = alphaCreate.json.device.id;
  r = await req("POST", "/api/devices/enroll", {
    body: { code: alphaCreate.json.enrollmentCode },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.active, true);
  const boothAlphaCookie = extractCookiePair(r);
  assert.ok(boothAlphaCookie.startsWith(`${DEVICE_COOKIE_NAME}=`));
  assert.ok((r.headers.get("set-cookie") || "").includes("HttpOnly"));
  assert.equal(r.json.device.tokenHash, undefined);
  assert.equal(r.json.token, undefined);

  // Authorized device works with valid voter secret code, AND rejects invalid voter secret code (separate checks!)
  r = await req("POST", "/api/auth/voter", {
    cookie: boothAlphaCookie,
    body: { secretCode: "VOT-INVALID-9999" },
  });
  assert.equal(r.status, 401, "Authorized device must NOT auto-authorize invalid voter");

  r = await req("POST", "/api/auth/voter", {
    cookie: boothAlphaCookie,
    body: { secretCode: voter1.secretCode },
  });
  assert.equal(r.status, 200);
  const v1AlphaToken = r.json.sessionToken;
  const v1AlphaCookie = mergeCookiePairs(boothAlphaCookie, extractAllCookies(r));

  // Same authorized device works across DIFFERENT networks (Wi-Fi -> mobile data IP changes)
  r = await req("GET", `/api/positions/active?voterId=${voter1.id}`, {
    token: v1AlphaToken,
    cookie: v1AlphaCookie,
    headers: { "X-Forwarded-For": "198.51.100.44" },
  });
  assert.equal(r.status, 200);
  r = await req("GET", `/api/positions/active?voterId=${voter1.id}`, {
    token: v1AlphaToken,
    cookie: v1AlphaCookie,
    headers: { "X-Forwarded-For": "203.0.113.88" },
  });
  assert.equal(r.status, 200);

  // Unregistered device on the EXACT SAME Wi-Fi IP is STILL blocked when restriction is ON
  r = await req("GET", `/api/positions/active?voterId=${voter1.id}`, {
    headers: { "X-Forwarded-For": "198.51.100.44" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "DEVICE_NOT_AUTHORIZED");

  // 6. Remote enrollment code workflow (24h expiry, single-use replay detection, manual approval)
  r = await req("POST", "/api/devices", {
    token: superAdminToken,
    body: { name: "Tablet Bravo", notes: "Room 2", autoApproveOnEnroll: false },
  });
  assert.equal(r.status, 201);
  const bravoId = r.json.device.id;
  const bravoCode = r.json.enrollmentCode;
  assert.ok(bravoCode.startsWith("DEV-"));

  // Cannot activate unbound device
  assert.equal(
    (await req("PATCH", `/api/devices/${bravoId}`, { token: superAdminToken, body: { status: "active" } })).status,
    400
  );

  // Expired code rejected & audited
  const expiredCreate = await req("POST", "/api/devices", {
    token: superAdminToken,
    body: { name: "Expired Tablet", autoApproveOnEnroll: true },
  });
  assert.equal(expiredCreate.status, 201);
  await prisma.authorizedDevice.update({
    where: { id: expiredCreate.json.device.id },
    data: { enrollmentExpiresAt: new Date(Date.now() - 60_000) },
  });
  const expiredRedeem = await req("POST", "/api/devices/enroll", {
    body: { code: expiredCreate.json.enrollmentCode },
  });
  assert.equal(expiredRedeem.status, 400);

  // Valid code redeemed -> pending until Super Admin approves
  r = await req("POST", "/api/devices/enroll", { body: { code: bravoCode } });
  assert.equal(r.status, 200);
  assert.equal(r.json.active, false);
  const bravoCookie = extractCookiePair(r);
  assert.ok(bravoCookie.startsWith(`${DEVICE_COOKIE_NAME}=`));

  // Code replay attempt MUST be rejected with explicit replay message
  const replayRes = await req("POST", "/api/devices/enroll", { body: { code: bravoCode } });
  assert.equal(replayRes.status, 400);
  assert.ok(replayRes.json.message.includes("already been used"));

  // Pending device blocked
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoCookie })).status, 403);

  // Super Admin approves Tablet Bravo -> multiple registered devices work simultaneously!
  r = await req("PATCH", `/api/devices/${bravoId}`, {
    token: superAdminToken,
    body: { status: "active", name: "Tablet Bravo Live" },
  });
  assert.equal(r.status, 200);

  const [s1, s2] = await Promise.all([
    req("GET", "/api/voter-access/status", { cookie: boothAlphaCookie }),
    req("GET", "/api/voter-access/status", { cookie: bravoCookie }),
  ]);
  assert.equal(s1.status, 200);
  assert.equal(s2.status, 200);

  // Sign in voter 2 on Tablet Bravo
  const v2BravoLogin = await req("POST", "/api/auth/voter", {
    cookie: bravoCookie,
    body: { secretCode: voter2.secretCode },
  });
  assert.equal(v2BravoLogin.status, 200);
  const v2BravoToken = v2BravoLogin.json.sessionToken;
  const v2BravoCookie = mergeCookiePairs(bravoCookie, extractAllCookies(v2BravoLogin));

  // Both devices submit ballots concurrently for different voters
  const [b1, b2] = await Promise.all([
    req("POST", "/api/ballots/submit", {
      token: v1AlphaToken,
      cookie: v1AlphaCookie,
      body: {
        voterId: voter1.id,
        submissionId: "multi-dev-1",
        votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
      },
    }),
    req("POST", "/api/ballots/submit", {
      token: v2BravoToken,
      cookie: v2BravoCookie,
      body: {
        voterId: voter2.id,
        submissionId: "multi-dev-2",
        votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
      },
    }),
  ]);
  assert.equal(b1.status, 201);
  assert.equal(b2.status, 201);

  // 7. Mid-session revocation takes effect IMMEDIATELY (including ballot confirm & submit!)
  r = await req("PATCH", `/api/devices/${boothAlphaId}`, {
    token: superAdminToken,
    body: { status: "revoked" },
    cookie: boothAlphaCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.device.isBound, false);
  assert.ok((r.headers.get("set-cookie") || "").includes("Max-Age=0"), "Revoking current device clears cookie");

  assert.equal((await req("GET", `/api/positions/active?voterId=${voter1.id}`, { cookie: boothAlphaCookie })).status, 403);
  assert.equal((await req("POST", "/api/ballots/confirm", { cookie: boothAlphaCookie, body: { voterId: voter1.id } })).status, 403);
  assert.equal((await req("POST", "/api/ballots/submit", { cookie: boothAlphaCookie, body: { voterId: voter1.id, votes: [] } })).status, 403);

  // Revoked device token cannot be re-activated without re-enrollment
  assert.equal(
    (await req("PATCH", `/api/devices/${boothAlphaId}`, { token: superAdminToken, body: { status: "active" } })).status,
    400
  );

  // Deactivate & reactivate Tablet Bravo
  assert.equal((await req("PATCH", `/api/devices/${bravoId}`, { token: superAdminToken, body: { status: "inactive" } })).status, 200);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoCookie })).status, 403);
  assert.equal((await req("PATCH", `/api/devices/${bravoId}`, { token: superAdminToken, body: { status: "active" } })).status, 200);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoCookie })).status, 200);

  // Reissue code revokes previous token immediately
  const reissued = await req("POST", `/api/devices/${bravoId}/reissue-code`, {
    token: superAdminToken,
    body: { autoApproveOnEnroll: true },
  });
  assert.equal(reissued.status, 200);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoCookie })).status, 403);

  // Enrollment code for revoked device works after reissue
  const reEnrolled = await req("POST", "/api/devices/enroll", { body: { code: reissued.json.enrollmentCode } });
  assert.equal(reEnrolled.status, 200);
  assert.equal(reEnrolled.json.active, true);
  const bravoNewCookie = extractCookiePair(reEnrolled);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoNewCookie })).status, 200);

  // Delete device blocks immediately while restriction is ON
  assert.equal((await req("DELETE", `/api/devices/${bravoId}`, { token: superAdminToken })).status, 204);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoNewCookie })).status, 403);

  // 7b. Turning restriction OFF IMMEDIATELY restores normal device-independent access!
  r = await req("PUT", "/api/settings", {
    token: superAdminToken,
    body: { deviceRestrictionEnabled: false },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.deviceRestrictionEnabled, false);
  assert.equal(r.json.deviceAccessWarning, null);

  // Unregistered and deleted-token devices can access immediately again, while voter auth still applies
  assert.equal((await req("GET", "/api/voter-access/status")).status, 200);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoNewCookie })).status, 200);
  assert.equal((await req("POST", "/api/auth/voter", { body: { secretCode: "VOT-INVALID-9999" } })).status, 401);
  assert.equal((await req("POST", "/api/auth/voter", { body: { secretCode: voter1.secretCode } })).status, 401, "Voter 1 retired secret code must remain invalid");
  const voter3 = await prisma.voter.create({
    data: { name: "Synthetic Voter 3", phone: "+15550000103", secretCode: "VOT-DEV-0003", status: "Verified" },
  });
  assert.equal((await req("POST", "/api/auth/voter", { body: { secretCode: voter3.secretCode } })).status, 200);

  // 8. Verify complete Security & Access audit trail
  await new Promise((resolve) => setTimeout(resolve, 650));
  const logsRes = await req("GET", "/api/audit-logs?type=security&limit=100", { token: superAdminToken });
  assert.equal(logsRes.status, 200);
  const events = new Set(logsRes.json.items.map((l) => l.event));
  for (const expected of [
    "Security: Device restriction enabled",
    "Security: Device restriction disabled",
    "Security: Device access blocked",
    "Security: Suspicious device attempt",
    "Security: Unauthorized device management attempt",
    "Security: Enrollment code generated",
    "Security: Device enrolled",
    "Security: Enrollment code replay blocked",
    "Security: Enrollment code expired",
    "Security: Device approved",
    "Security: Device deactivated",
    "Security: Device activated",
    "Security: Device revoked",
    "Security: Enrollment code reissued",
    "Security: Device removed",
  ]) {
    assert.ok(events.has(expected), `Missing audit event: ${expected} (found: ${[...events].join(", ")})`);
  }

  // Ensure no obsolete IP-block event fired
  assert.ok(!events.has("Security: IP access blocked"), "IP access blocked event must never fire");

  console.log("PASS: All Optional Super Admin Registered Device Restriction tests passed!");
} catch (err) {
  console.error("TEST FAILED:", err);
  process.exitCode = 1;
} finally {
  server.close();
  process.exit(process.exitCode || 0);
}
