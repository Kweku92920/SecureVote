import assert from "node:assert/strict";
import http from "node:http";
import {
  IP_ACCESS_DENIED_MESSAGE,
  IP_RESTRICTION_EMPTY_WARNING,
  evaluateIpAccess,
  ipMatchesRule,
  parseIpRule,
  resolveTrustProxy,
  validateAllowedIpsInput,
} from "../backend/src/ipRestriction.js";

// ─── 1. Unit Tests: IPv4, IPv6, CIDR, Validation & Normalization ──────────────
console.log("=== 1. Unit Tests: IPv4 / IPv6 / CIDR / Validation ===");

assert.equal(resolveTrustProxy({}), false);
assert.equal(resolveTrustProxy({ K_SERVICE: "svc" }), 1);
assert.equal(resolveTrustProxy({ VERCEL: "1" }), 1);
assert.equal(resolveTrustProxy({ NODE_ENV: "production" }), 1);
assert.equal(resolveTrustProxy({ TRUST_PROXY: "false" }), false);
assert.equal(resolveTrustProxy({ TRUST_PROXY: "true" }), 1);
assert.equal(resolveTrustProxy({ TRUST_PROXY: "2" }), 2);
assert.equal(resolveTrustProxy({ TRUST_PROXY: "99" }), 10);
assert.equal(resolveTrustProxy({ TRUST_PROXY: "loopback, 10.0.0.0/8" }), "loopback, 10.0.0.0/8");

// Valid IPv4 / IPv6 / CIDR
assert.equal(parseIpRule("203.0.113.10").type, "ipv4");
assert.equal(parseIpRule("192.168.1.55/24").canonical, "192.168.1.0/24");
assert.equal(parseIpRule("192.168.1.55/24").type, "ipv4-cidr");
assert.equal(parseIpRule("2001:0DB8:0000:0000::0001").canonical, "2001:db8::1");
assert.equal(parseIpRule("2001:db8::/32").type, "ipv6-cidr");
assert.equal(parseIpRule("::1").canonical, "::1");
assert.equal(parseIpRule("0.0.0.0/0").permitsAll, true);
assert.equal(parseIpRule("::/0").permitsAll, true);

// Invalid entries rejected strictly
for (const bad of [
  "",
  "   ",
  "256.0.0.1",
  "192.168.01.1",
  "192.168.1",
  "192.168.1.1:8080",
  "192.168.1.*",
  "192.168.1.0/33",
  "192.168.1.0/-1",
  "192.168.1.0/abc",
  "192.168.1.0/024",
  "192.168.1.0/24/8",
  "2001:db8::/129",
  "fe80::1%eth0",
  "2001:::1",
  "not-an-ip",
  "1.2.3.4 5.6.7.8",
]) {
  assert.equal(parseIpRule(bad).ok, false, `Expected invalid rule to fail: "${bad}"`);
}

// Duplicate detection (including equivalent IPv6 / CIDR forms)
assert.equal(
  validateAllowedIpsInput(["2001:0db8::1", "2001:db8::1"]).ok,
  false,
  "Should reject duplicate equivalent IPv6"
);
assert.equal(
  validateAllowedIpsInput(["10.0.0.5/24", "10.0.0.0/24"]).ok,
  false,
  "Should reject duplicate normalized IPv4 CIDR"
);
assert.equal(
  validateAllowedIpsInput([{ value: "::ffff:203.0.113.10" }, { value: "203.0.113.10" }]).ok,
  false,
  "Should reject duplicate IPv4 vs IPv4-mapped IPv6"
);

// Matching edge cases including IPv4-mapped IPv6
assert.equal(ipMatchesRule("203.0.113.42", parseIpRule("203.0.113.0/24")), true);
assert.equal(ipMatchesRule("203.0.114.42", parseIpRule("203.0.113.0/24")), false);
assert.equal(ipMatchesRule("::ffff:203.0.113.42", parseIpRule("203.0.113.0/24")), true);
assert.equal(ipMatchesRule("::ffff:203.0.113.10", parseIpRule("203.0.113.10")), true);
assert.equal(ipMatchesRule("203.0.113.10", parseIpRule("::ffff:203.0.113.0/120")), true);
assert.equal(ipMatchesRule("2001:0db8:abcd::1", parseIpRule("2001:db8::/32")), true);
assert.equal(ipMatchesRule("2001:db9::1", parseIpRule("2001:db8::/32")), false);

// Fail-safe evaluator
assert.equal(evaluateIpAccess("198.51.100.7", { ipRestriction: false, allowedIps: [] }).allowed, true);
assert.equal(evaluateIpAccess("198.51.100.7", { ipRestriction: true, allowedIps: [] }).allowed, false);
assert.equal(evaluateIpAccess("198.51.100.7", { ipRestriction: true, allowedIps: [] }).reason, "no_valid_rules");
assert.equal(
  evaluateIpAccess("198.51.100.7", {
    ipRestriction: true,
    allowedIps: [{ value: "198.51.100.7", enabled: false }],
  }).allowed,
  false
);
assert.equal(
  evaluateIpAccess("", { ipRestriction: true, allowedIps: [{ value: "198.51.100.7", enabled: true }] }).allowed,
  false
);
assert.equal(
  evaluateIpAccess("198.51.100.7", { ipRestriction: true, allowedIps: [{ value: "bad-ip", enabled: true }] }).allowed,
  false
);

console.log("PASS: Unit tests passed.");

// ─── 2. Helper to run isolated in-memory Express app (NEVER touches Atlas) ───
const runServerSuite = async ({ label, trustProxyEnv, runTests }) => {
  // Spawn a completely isolated module import? Node caches ESM modules, so run proxy tests in separate call mode.
  const mode = process.env.TEST_MODE || "direct";
  if (mode !== label) return;

  delete process.env.DATABASE_URL;
  delete process.env.MONGODB_URI;
  delete process.env.K_SERVICE;
  delete process.env.VERCEL;
  process.env.NODE_ENV = "test";
  process.env.TRUST_PROXY = trustProxyEnv;

  const { app } = await import("../backend/src/server.js");
  const { prisma } = await import("../backend/src/prisma.js");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const req = async (method, urlPath, { body, headers = {}, token } = {}) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "SecureVote",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
      data: { title: "IP Test Election", status: "active", candidates: [] },
    });
    const position = await prisma.position.create({
      data: { electionId: election.id, title: "President", description: "Lead", order: 0 },
    });
    const candidate = await prisma.candidate.create({
      data: { electionId: election.id, name: "Candidate A", position: "President", party: "Party A" },
    });
    const voter = await prisma.voter.create({
      data: {
        name: "Synthetic Voter",
        phone: "+15550000001",
        secretCode: "VOT-TEST-1234",
        status: "Verified",
      },
    });

    await runTests({ req, adminToken, viewerToken, election, position, candidate, voter, prisma });
    console.log(`PASS: Integration suite "${label}" passed.`);
  } finally {
    server.close();
    process.exit(0);
  }
};

// Direct mode tests (no proxy: TRUST_PROXY=false)
await runServerSuite({
  label: "direct",
  trustProxyEnv: "false",
  runTests: async ({ req, adminToken, viewerToken, election, candidate, voter }) => {
    // 1. Disabled by default: any IP allowed
    let r = await req("GET", "/api/voter-access/status");
    assert.equal(r.status, 200);
    assert.equal(r.json.allowed, true);
    assert.equal(r.json.ipRestrictionEnabled, false);

    r = await req("POST", "/api/auth/voter", { body: { secretCode: voter.secretCode } });
    assert.equal(r.status, 200);

    r = await req("GET", `/api/positions/active?voterId=${voter.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.length, 1);

    // 2. Non-privileged user cannot modify IP settings
    r = await req("PUT", "/api/settings", {
      token: viewerToken,
      body: { ipRestriction: true, allowedIps: [{ value: "127.0.0.1" }] },
    });
    assert.equal(r.status, 403);

    // 3. Invalid config fails cleanly with 400 and does NOT enable restriction
    r = await req("PUT", "/api/settings", {
      token: adminToken,
      body: { ipRestriction: true, allowedIps: [{ value: "999.999.1.1" }] },
    });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "INVALID_IP_CONFIGURATION");

    r = await req("GET", "/api/voter-access/status");
    assert.equal(r.status, 200);

    // 4. Enable with EMPTY allowlist -> warning returned & ALL voter endpoints fail safe (403)
    r = await req("PUT", "/api/settings", {
      token: adminToken,
      body: { ipRestriction: true, allowedIps: [] },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.ipRestriction, true);
    assert.equal(r.json.ipRestrictionWarning, IP_RESTRICTION_EMPTY_WARNING);
    assert.equal(r.json.clientIp, "127.0.0.1");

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
      assert.equal(blocked.json.code, "IP_RESTRICTED");
      assert.equal(blocked.json.message, IP_ACCESS_DENIED_MESSAGE);
      assert.equal(blocked.json.allowedIps, undefined, "Must never expose allowlist to voters");
    }

    // 5. Configure non-matching IP (203.0.113.10) -> direct client 127.0.0.1 STILL blocked, even with spoofed headers/body/query!
    r = await req("PUT", "/api/settings", {
      token: adminToken,
      body: { ipRestriction: true, allowedIps: [{ value: "203.0.113.10", label: "Campus HQ", enabled: true }] },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.ipRestrictionWarning, null);

    r = await req("POST", "/api/auth/voter?ip=203.0.113.10", {
      body: { secretCode: voter.secretCode, ip: "203.0.113.10", clientIp: "203.0.113.10" },
      headers: {
        "X-Forwarded-For": "203.0.113.10",
        "X-Real-IP": "203.0.113.10",
        "CF-Connecting-IP": "203.0.113.10",
        "True-Client-IP": "203.0.113.10",
      },
    });
    assert.equal(r.status, 403, "Spoofed headers/body/query MUST NOT bypass IP restriction in direct mode");
    assert.equal(r.json.code, "IP_RESTRICTED");

    // 6. Admin console endpoints remain accessible while voters are blocked
    r = await req("GET", "/api/auth/admin/me", { token: adminToken });
    assert.equal(r.status, 200);
    r = await req("GET", "/api/settings", { token: adminToken });
    assert.equal(r.status, 200);

    // 7. Add 127.0.0.1 -> IMMEDIATELY allows voting endpoints without restart
    r = await req("PUT", "/api/settings", {
      token: adminToken,
      body: {
        allowedIps: [
          { value: "203.0.113.10", label: "Campus HQ", enabled: true },
          { value: "127.0.0.1", label: "Localhost Test", enabled: true },
        ],
      },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.activeAllowedIpCount, 2);

    r = await req("POST", "/api/auth/voter", { body: { secretCode: voter.secretCode } });
    assert.equal(r.status, 200);

    r = await req("GET", `/api/positions/active?voterId=${voter.id}`);
    assert.equal(r.status, 200);

    // 8. Disable 127.0.0.1 rule -> IMMEDIATELY blocks again
    const localRule = r.status === 200 ? (await req("GET", "/api/settings", { token: adminToken })).json.allowedIps.find((x) => x.value === "127.0.0.1") : null;
    r = await req("PUT", "/api/settings", {
      token: adminToken,
      body: {
        allowedIps: [{ ...localRule, enabled: false }],
      },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.activeAllowedIpCount, 0);
    assert.equal(r.json.ipRestrictionWarning, IP_RESTRICTION_EMPTY_WARNING);

    r = await req("GET", `/api/positions/active?voterId=${voter.id}`);
    assert.equal(r.status, 403);

    // 9. Verify security audit logs recorded IP, timestamp, and endpoint
    await new Promise((resolve) => setTimeout(resolve, 650)); // Wait for batched audit flush
    const logsRes = await req("GET", "/api/audit-logs?type=security&limit=50", { token: adminToken });
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.json.items.length >= 8, `Expected >=8 blocked audit logs, got ${logsRes.json.items.length}`);
    const endpointsLogged = new Set(logsRes.json.items.map((l) => l.endpoint));
    for (const ep of [
      "POST /api/auth/voter",
      "GET /api/positions/active",
      "POST /api/ballots/submit",
      "POST /api/votes",
    ]) {
      assert.ok(endpointsLogged.has(ep), `Audit log missing blocked endpoint ${ep}`);
    }
    const sample = logsRes.json.items[0];
    assert.ok(sample.ipAddress, "Audit log should record ipAddress");
    assert.ok(sample.createdAt, "Audit log should record timestamp");
    assert.ok(sample.details.includes("127.0.0.1"), "Audit log details should include IP address");

    // 10. Disable IP restriction -> voter can submit ballot cleanly again
    r = await req("PUT", "/api/settings", { token: adminToken, body: { ipRestriction: false } });
    assert.equal(r.status, 200);

    r = await req("POST", "/api/ballots/submit", {
      body: {
        voterId: voter.id,
        submissionId: "ip-test-sub-1",
        votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
      },
    });
    assert.equal(r.status, 201);
  },
});

// Proxy mode tests (1 trusted reverse proxy hop: TRUST_PROXY=1)
await runServerSuite({
  label: "proxy",
  trustProxyEnv: "1",
  runTests: async ({ req, adminToken, voter }) => {
    // Allow IPv4 CIDR 203.0.113.0/24 and IPv6 CIDR 2001:db8::/32
    let r = await req("PUT", "/api/settings", {
      token: adminToken,
      body: {
        ipRestriction: true,
        allowedIps: [
          { value: "203.0.113.0/24", label: "Authorized IPv4 Network", enabled: true },
          { value: "2001:db8::/32", label: "Authorized IPv6 Network", enabled: true },
        ],
      },
    });
    assert.equal(r.status, 200);

    // Spoofed left-hand X-Forwarded-For (proxy appends real unauthorized client on the right) -> BLOCKED!
    r = await req("POST", "/api/auth/voter", {
      body: { secretCode: voter.secretCode },
      headers: {
        "X-Forwarded-For": "203.0.113.5, 198.51.100.99",
        "X-Real-IP": "203.0.113.5",
      },
    });
    assert.equal(r.status, 403, "Spoofed left-hand X-Forwarded-For must be ignored by trust proxy = 1");

    // Real authorized IPv4 client appended on the right -> ALLOWED!
    r = await req("POST", "/api/auth/voter", {
      body: { secretCode: voter.secretCode },
      headers: { "X-Forwarded-For": "198.51.100.99, 203.0.113.42" },
    });
    assert.equal(r.status, 200);

    // Real authorized IPv6 client in 2001:db8::/32 -> ALLOWED!
    r = await req("GET", `/api/positions/active?voterId=${voter.id}`, {
      headers: { "X-Forwarded-For": "2001:0db8:0010::abcd" },
    });
    assert.equal(r.status, 200);

    // Unauthorized IPv6 client outside CIDR -> BLOCKED!
    r = await req("GET", `/api/positions/active?voterId=${voter.id}`, {
      headers: { "X-Forwarded-For": "2001:db9::1" },
    });
    assert.equal(r.status, 403);

    // Unauthorized IPv4 outside CIDR -> BLOCKED!
    r = await req("GET", `/api/positions/active?voterId=${voter.id}`, {
      headers: { "X-Forwarded-For": "203.0.114.42" },
    });
    assert.equal(r.status, 403);
  },
});
