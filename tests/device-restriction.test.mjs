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
  enrollmentExpiresAt: null,
});
assert.equal(sanitized.tokenHash, undefined, "Must strip tokenHash");
assert.equal(sanitized.enrollmentCodeHash, undefined, "Must strip enrollmentCodeHash");
assert.equal(sanitized.isBound, true);
console.log("PASS: Unit tests passed.");

// ─── 2. Isolated In-Memory Integration Tests (NEVER touches Atlas) ───────────
delete process.env.DATABASE_URL;
delete process.env.MONGODB_URI;
delete process.env.K_SERVICE;
delete process.env.VERCEL;
process.env.NODE_ENV = "test";
process.env.TRUST_PROXY = "1";

const { app } = await import("../backend/src/server.js");
const { prisma } = await import("../backend/src/prisma.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const extractCookiePair = (res, name = DEVICE_COOKIE_NAME) => {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const header of list) {
    if (header.startsWith(`${name}=`)) {
      return header.split(";")[0];
    }
  }
  const single = res.headers.get("set-cookie");
  if (single && single.includes(`${name}=`)) {
    const match = single.match(new RegExp(`(?:^|,\\s*)(${name}=[^;]+)`));
    if (match) return match[1];
  }
  return "";
};

const req = async (method, urlPath, { body, headers = {}, token, cookie } = {}) => {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "SecureVote",
      "X-Forwarded-For": "203.0.113.20",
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
  // Seed admin, viewer, election, position, candidate, verified voter
  const setupRes = await req("POST", "/api/auth/admin/setup", {
    body: { name: "Test Super Admin", username: "superadmin", password: "StrongPassword123!" },
  });
  assert.equal(setupRes.status, 201);
  const adminToken = setupRes.json.token;

  const viewerCreate = await req("POST", "/api/admins", {
    token: adminToken,
    body: { name: "ReadOnly Viewer", username: "viewer1", password: "StrongPassword123!", role: "Viewer" },
  });
  assert.equal(viewerCreate.status, 201);
  const viewerLogin = await req("POST", "/api/auth/admin", {
    body: { username: "viewer1", password: "StrongPassword123!" },
  });
  assert.equal(viewerLogin.status, 200);
  const viewerToken = viewerLogin.json.token;

  const election = await prisma.election.create({
    data: { title: "Device Test Election", status: "active", candidates: [] },
  });
  await prisma.position.create({
    data: { electionId: election.id, title: "President", description: "Lead", order: 0 },
  });
  const candidate = await prisma.candidate.create({
    data: { electionId: election.id, name: "Candidate A", position: "President", party: "Party A" },
  });
  const voter = await prisma.voter.create({
    data: {
      name: "Synthetic Voter",
      phone: "+15550000099",
      secretCode: "VOT-DEV-TEST1",
      status: "Verified",
    },
  });

  // 1. Default disabled state
  let r = await req("GET", "/api/voter-access/status");
  assert.equal(r.status, 200);
  assert.equal(r.json.allowed, true);
  assert.equal(r.json.ipRestrictionEnabled, false);
  assert.equal(r.json.deviceRestrictionEnabled, false);

  r = await req("POST", "/api/auth/voter", { body: { secretCode: voter.secretCode } });
  assert.equal(r.status, 200);

  // 2. RBAC: Viewer cannot mutate devices or device restriction setting
  assert.equal((await req("GET", "/api/devices", { token: viewerToken })).status, 403);
  assert.equal((await req("POST", "/api/devices", { token: viewerToken, body: { name: "Blocked" } })).status, 403);
  assert.equal(
    (await req("POST", "/api/devices/register-current", { token: viewerToken, body: { name: "Blocked" } })).status,
    403
  );
  assert.equal(
    (await req("PUT", "/api/settings", { token: viewerToken, body: { deviceRestriction: true } })).status,
    403
  );

  // 3. Enable device restriction with 0 active devices -> warning & ALL 7 voter endpoints blocked
  r = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { deviceRestriction: true },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.deviceRestriction, true);
  assert.equal(r.json.activeDeviceCount, 0);
  assert.equal(r.json.deviceRestrictionWarning, DEVICE_RESTRICTION_EMPTY_WARNING);

  for (const [method, urlPath, body] of [
    ["GET", "/api/voter-access/status"],
    ["POST", "/api/auth/voter", { secretCode: voter.secretCode }],
    ["POST", "/api/auth/revoke-access", { voterId: voter.id, secretCode: voter.secretCode }],
    ["GET", `/api/positions/active?voterId=${voter.id}`],
    ["POST", "/api/ballots/confirm", { voterId: voter.id }],
    ["POST", "/api/ballots/submit", { voterId: voter.id, votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }] }],
    ["POST", "/api/votes", { voterId: voter.id, electionId: election.id, candidateId: candidate.id }],
  ]) {
    const blocked = await req(method, urlPath, { body });
    assert.equal(blocked.status, 403, `Expected 403 on ${method} ${urlPath}`);
    assert.equal(blocked.json.code, "DEVICE_RESTRICTED");
    assert.equal(blocked.json.message, DEVICE_ACCESS_DENIED_MESSAGE);
  }

  // 4. Forged/spoofed headers/body/cookies MUST be blocked
  r = await req("POST", "/api/auth/voter", {
    body: { secretCode: voter.secretCode, deviceId: "admin-booth-1", deviceToken: "fake" },
    headers: {
      "X-Device-Id": "admin-booth-1",
      "X-Device-Token": "fake",
      "User-Agent": "AuthorizedPollingKiosk/1.0",
    },
    cookie: `${DEVICE_COOKIE_NAME}=${generateDeviceToken()}`,
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "DEVICE_RESTRICTED");

  // 5. Register current device -> sets HttpOnly cookie & NEVER exposes raw token or hash
  r = await req("POST", "/api/devices/register-current", {
    token: adminToken,
    body: { name: "Booth Alpha", notes: "Hall A" },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.device.name, "Booth Alpha");
  assert.equal(r.json.device.status, "active");
  assert.equal(r.json.device.tokenHash, undefined);
  assert.equal(r.json.token, undefined, "Raw token must never be returned in JSON");
  const boothAlphaId = r.json.device.id;
  const boothAlphaCookie = extractCookiePair(r);
  assert.ok(boothAlphaCookie.startsWith(`${DEVICE_COOKIE_NAME}=`));
  const rawSetCookie = r.headers.get("set-cookie") || "";
  assert.ok(rawSetCookie.includes("HttpOnly"), "Device cookie must be HttpOnly");

  // Same-IP unregistered phone is STILL blocked; Booth Alpha is ALLOWED
  r = await req("GET", "/api/voter-access/status");
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "DEVICE_RESTRICTED");

  r = await req("GET", "/api/voter-access/status", { cookie: boothAlphaCookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.currentDeviceRegistered, true);
  assert.equal(r.json.currentDeviceName, "Booth Alpha");

  r = await req("POST", "/api/auth/voter", {
    cookie: boothAlphaCookie,
    body: { secretCode: voter.secretCode },
  });
  assert.equal(r.status, 200);

  // 6. Remote enrollment code flow (manual approval)
  r = await req("POST", "/api/devices", {
    token: adminToken,
    body: { name: "Tablet Bravo", notes: "Room 2", autoApproveOnEnroll: false },
  });
  assert.equal(r.status, 201);
  const bravoId = r.json.device.id;
  const bravoCode = r.json.enrollmentCode;
  assert.ok(bravoCode.startsWith("DEV-"));
  assert.equal(r.json.device.enrollmentCodeHash, undefined);

  // Cannot activate an unbound device
  r = await req("PATCH", `/api/devices/${bravoId}`, {
    token: adminToken,
    body: { status: "active" },
  });
  assert.equal(r.status, 400);

  // Redeem code on Tablet Bravo -> pending (blocked until admin approves)
  r = await req("POST", "/api/devices/enroll", {
    body: { code: bravoCode },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.active, false);
  const bravoCookie = extractCookiePair(r);
  assert.ok(bravoCookie.startsWith(`${DEVICE_COOKIE_NAME}=`));

  // Code is single-use: replay MUST fail
  r = await req("POST", "/api/devices/enroll", {
    body: { code: bravoCode },
  });
  assert.equal(r.status, 400);

  // Pending device is blocked
  r = await req("POST", "/api/auth/voter", {
    cookie: bravoCookie,
    body: { secretCode: voter.secretCode },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "DEVICE_RESTRICTED");

  // Admin approves Tablet Bravo -> IMMEDIATELY allowed
  r = await req("PATCH", `/api/devices/${bravoId}`, {
    token: adminToken,
    body: { status: "active", name: "Tablet Bravo Renamed" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.device.status, "active");

  r = await req("GET", "/api/voter-access/status", { cookie: bravoCookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.currentDeviceName, "Tablet Bravo Renamed");

  // 7. Deactivate takes effect IMMEDIATELY (cache invalidated)
  r = await req("PATCH", `/api/devices/${bravoId}`, {
    token: adminToken,
    body: { status: "inactive" },
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/voter-access/status", { cookie: bravoCookie });
  assert.equal(r.status, 403);

  // 8. Revoke multiple devices -> both succeed (partial unique index skips null) & cannot reactivate
  r = await req("PATCH", `/api/devices/${bravoId}`, {
    token: adminToken,
    body: { status: "revoked" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.device.isBound, false);

  const charlieCreate = await req("POST", "/api/devices/register-current", {
    token: adminToken,
    body: { name: "Booth Charlie" },
  });
  assert.equal(charlieCreate.status, 201);
  const charlieCookie = extractCookiePair(charlieCreate);
  r = await req("PATCH", `/api/devices/${charlieCreate.json.device.id}`, {
    token: adminToken,
    body: { status: "revoked" },
  });
  assert.equal(r.status, 200);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: charlieCookie })).status, 403);

  // Revoked device cannot be re-activated without re-enrollment
  r = await req("PATCH", `/api/devices/${bravoId}`, {
    token: adminToken,
    body: { status: "active" },
  });
  assert.equal(r.status, 400);

  // Reissue code on revoked device -> enrolls cleanly again
  r = await req("POST", `/api/devices/${bravoId}/reissue-code`, {
    token: adminToken,
    body: { autoApproveOnEnroll: true },
  });
  assert.equal(r.status, 200);
  const reEnroll = await req("POST", "/api/devices/enroll", { body: { code: r.json.enrollmentCode } });
  assert.equal(reEnroll.status, 200);
  assert.equal(reEnroll.json.active, true);
  const bravoNewCookie = extractCookiePair(reEnroll);
  assert.equal((await req("GET", "/api/voter-access/status", { cookie: bravoNewCookie })).status, 200);

  // 9. COMBINED IP + DEVICE RESTRICTION (both must pass)
  r = await req("PUT", "/api/settings", {
    token: adminToken,
    body: {
      ipRestriction: true,
      allowedIps: [{ value: "203.0.113.0/24", label: "Polling Wi-Fi", enabled: true }],
      deviceRestriction: true,
    },
  });
  assert.equal(r.status, 200);

  // Valid device + unauthorized IP -> 403 IP_RESTRICTED
  r = await req("POST", "/api/auth/voter", {
    cookie: boothAlphaCookie,
    headers: { "X-Forwarded-For": "198.51.100.77" },
    body: { secretCode: voter.secretCode },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "IP_RESTRICTED");

  // Valid IP + unregistered device -> 403 DEVICE_RESTRICTED
  r = await req("POST", "/api/auth/voter", {
    headers: { "X-Forwarded-For": "203.0.113.20" },
    body: { secretCode: voter.secretCode },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "DEVICE_RESTRICTED");

  // Valid IP + active device -> ALLOWED & can submit ballot! (Also triggers IP-change alert from .20 -> .25)
  r = await req("POST", "/api/ballots/submit", {
    cookie: boothAlphaCookie,
    headers: { "X-Forwarded-For": "203.0.113.25" },
    body: {
      voterId: voter.id,
      submissionId: "device-test-sub-1",
      votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
    },
  });
  assert.equal(r.status, 201);

  // Delete device -> blocked immediately
  r = await req("DELETE", `/api/devices/${boothAlphaId}`, { token: adminToken });
  assert.equal(r.status, 204);
  r = await req("GET", "/api/voter-access/status", { cookie: boothAlphaCookie });
  assert.equal(r.status, 403);

  // 10. Verify security audit logs include device blocks, suspicious attempts, registrations, revocations, IP changes
  await new Promise((resolve) => setTimeout(resolve, 650));
  const logsRes = await req("GET", "/api/audit-logs?type=security&limit=100", { token: adminToken });
  assert.equal(logsRes.status, 200);
  const events = new Set(logsRes.json.items.map((l) => l.event));
  for (const expectedEvent of [
    "Security: IP access blocked",
    "Security: Device access blocked",
    "Security: Suspicious device attempt",
    "Security: Device registered",
    "Security: Device enrolled",
    "Security: Device approved",
    "Security: Device deactivated",
    "Security: Device revoked",
    "Security: Device code reissued",
    "Security: Device removed",
    "Security: Suspicious device activity",
  ]) {
    assert.ok(events.has(expectedEvent), `Missing expected audit event: ${expectedEvent} (got: ${[...events].join(", ")})`);
  }

  console.log("PASS: All Registered Device Restriction integration tests passed!");
} finally {
  server.close();
  process.exit(0);
}
