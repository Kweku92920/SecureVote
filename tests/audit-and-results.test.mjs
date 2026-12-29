import assert from "node:assert/strict";
import http from "node:http";

// ─── Isolated In-Memory Integration Tests (NEVER touches MongoDB Atlas) ───────
delete process.env.DATABASE_URL;
delete process.env.MONGODB_URI;
delete process.env.K_SERVICE;
delete process.env.VERCEL;
delete process.env.ARKESEL_API_KEY;
delete process.env.ARKESEL_WEBHOOK_SECRET;
delete process.env.SMS_WEBHOOK_URL;
delete process.env.SMS_WEBHOOK_API_KEY;
process.env.NODE_ENV = "test";
process.env.ADMIN_USERNAME = "superadmin";
process.env.ADMIN_PASSWORD = "TestSuperPassword123!";

const { app, flushAuditLogs, isMandatoryAuditEvent } = await import("../backend/src/server.js");
const { prisma } = await import("../backend/src/prisma.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const extractCookies = (res) => {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  if (list.length) return list.map((h) => h.split(";")[0]).join("; ");
  const single = res.headers.get("set-cookie") || "";
  return single
    .split(/,\s*(?=[^;=\s]+=)/)
    .map((h) => h.split(";")[0])
    .filter((p) => p.includes("="))
    .join("; ");
};

const req = async (method, urlPath, { body, token, cookie, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
};

const clearAuditLogs = async () => {
  await flushAuditLogs();
  await prisma.auditLog.deleteMany({});
};

const getAllAuditLogs = async () => {
  await flushAuditLogs();
  return prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } });
};

try {
  // ─── 1. Unit Tests: mandatory vs optional audit event classification ────────
  console.log("=== 1. Unit Tests: Audit Event Classification ===");
  assert.equal(isMandatoryAuditEvent("Security: Device access blocked"), true);
  assert.equal(isMandatoryAuditEvent("Security: Audit logging disabled"), true);
  assert.equal(isMandatoryAuditEvent("security: custom alert"), true);
  assert.equal(isMandatoryAuditEvent("Initial setup"), true);
  assert.equal(isMandatoryAuditEvent("Reset elections"), true);
  assert.equal(isMandatoryAuditEvent("Purged audit logs"), true);
  assert.equal(isMandatoryAuditEvent("Deleted all voters"), true);
  assert.equal(isMandatoryAuditEvent("Created admin"), true);
  assert.equal(isMandatoryAuditEvent("Updated permissions"), true);
  assert.equal(isMandatoryAuditEvent("Created role"), true);
  assert.equal(isMandatoryAuditEvent("Deleted role"), true);
  assert.equal(isMandatoryAuditEvent("Optional custom", { mandatory: true }), true);

  assert.equal(isMandatoryAuditEvent("Submitted full ballot"), false);
  assert.equal(isMandatoryAuditEvent("Cast vote"), false);
  assert.equal(isMandatoryAuditEvent("Voter login"), false);
  assert.equal(isMandatoryAuditEvent("Revoked voter access"), false);
  assert.equal(isMandatoryAuditEvent("Admin login"), false);
  assert.equal(isMandatoryAuditEvent("SMS verification"), false);
  assert.equal(isMandatoryAuditEvent("Updated settings"), false);
  assert.equal(isMandatoryAuditEvent("Added voter"), false);
  assert.equal(isMandatoryAuditEvent("Updated candidate"), false);
  console.log("PASS: Mandatory vs optional audit classification verified.");

  // Seed Super Admin login
  const setupRes = await req("POST", "/api/auth/admin/setup", {
    body: {
      name: "Root Super Admin",
      username: "superadmin",
      password: "TestSuperPassword123!",
      email: "super@example.test",
    },
  });
  let adminToken = setupRes.body?.token;
  if (!adminToken) {
    const loginRes = await req("POST", "/api/auth/admin", {
      body: { username: "superadmin", password: "TestSuperPassword123!" },
    });
    assert.equal(loginRes.status, 200, "Admin login should succeed");
    adminToken = loginRes.body.token;
  }

  // Create delegated admin with settings:manage (non-Super Admin) for RBAC security audit test
  const delRoleRes = await req("POST", "/api/roles", {
    token: adminToken,
    body: {
      name: "Test Settings Manager",
      description: "Can manage general settings but not devices",
      permissions: ["dashboard:view", "settings:view", "settings:manage"],
    },
  });
  assert.equal(delRoleRes.status, 201);
  const delAdminRes = await req("POST", "/api/admins", {
    token: adminToken,
    body: {
      name: "Settings Manager",
      username: "settingsmgr",
      password: "SettingsMgrPassword123!",
      role: delRoleRes.body.key || delRoleRes.body.name,
    },
  });
  assert.equal(delAdminRes.status, 201);

  const delLoginRes = await req("POST", "/api/auth/admin", {
    body: { username: "settingsmgr", password: "SettingsMgrPassword123!" },
  });
  assert.equal(delLoginRes.status, 200);
  const delegatedToken = delLoginRes.body.token;

  // Clear any pre-seeded demo election data in the isolated in-memory database
  await prisma.vote.deleteMany({});
  await prisma.candidate.deleteMany({});
  await prisma.position.deleteMany({});
  await prisma.election.deleteMany({});

  // Create multi-position election with 4 positions
  const electionRes = await req("POST", "/api/elections", {
    token: adminToken,
    body: {
      title: "General Test Election 2026",
      description: "Multi-position sharePct verification election",
      status: "active",
    },
  });
  assert.equal(electionRes.status, 201);
  const electionId = electionRes.body.id;
  await prisma.election.update({ where: { id: electionId }, data: { status: "active" } });
  const { cacheDelByPrefix } = await import("../backend/src/cacheService.js");
  await cacheDelByPrefix("elections:");
  await cacheDelByPrefix("positions:");

  const createPos = async (title, order) => {
    const r = await req("POST", "/api/positions", {
      token: adminToken,
      body: { electionId, title, description: `${title} race`, maxCandidates: 5, order },
    });
    assert.equal(r.status, 201, `Position ${title} should be created`);
    return r.body;
  };
  const createCand = async (position, name) => {
    const r = await req("POST", "/api/candidates", {
      token: adminToken,
      body: {
        electionId,
        position,
        name,
        party: "Independent",
        photoUrl: "https://example.test/candidate.png",
      },
    });
    assert.equal(r.status, 201, `Candidate ${name} (${position}) should be created`);
    return r.body;
  };

  await createPos("President", 1);
  await createPos("Vice President", 2);
  await createPos("Secretary", 3);
  await createPos("Treasurer", 4); // Zero-vote position!

  const presA = await createCand("President", "Alice President");
  const presB = await createCand("President", "Bob President");
  const presC = await createCand("President", "Carol President");
  const vpA = await createCand("Vice President", "Dan VP");
  const vpB = await createCand("Vice President", "Eve VP");
  const secA = await createCand("Secretary", "Frank Sec");
  const secB = await createCand("Secretary", "Grace Sec");
  const tresA = await createCand("Treasurer", "Heidi Tres");
  const tresB = await createCand("Treasurer", "Ivan Tres");

  // Create 5 verified voters
  const voters = [];
  for (let i = 1; i <= 5; i++) {
    const r = await req("POST", "/api/voters", {
      token: adminToken,
      body: {
        name: `Test Voter ${i}`,
        email: `voter${i}@example.test`,
        phone: `020000000${i}`,
        voterId: `TV-${String(i).padStart(3, "0")}`,
        status: "Verified",
      },
    });
    assert.equal(r.status, 201);
    voters.push(r.body);
  }

  // ─── 2. Audit Logging ENABLED (default: true) ───────────────────────────────
  console.log("=== 2. Audit Logging ENABLED (auditLogging: true) ===");
  const setOnRes = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { auditLogging: true, deviceRestrictionEnabled: false },
  });
  assert.equal(setOnRes.status, 200);
  assert.equal(setOnRes.body.auditLogging, true);
  await clearAuditLogs();

  // Trigger optional events while auditLogging is TRUE
  const prefOnRes = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { darkMode: true },
  });
  assert.equal(prefOnRes.status, 200);

  const reLoginOn = await req("POST", "/api/auth/admin", {
    body: { username: "superadmin", password: "TestSuperPassword123!" },
  });
  assert.equal(reLoginOn.status, 200);

  const voter0Login = await req("POST", "/api/auth/voter", {
    body: { secretCode: voters[0].secretCode },
  });
  assert.equal(voter0Login.status, 200);
  const voter0Token = voter0Login.body.sessionToken;
  const voter0Cookie = extractCookies(voter0Login);

  const submit0 = await req("POST", "/api/ballots/submit", {
    token: voter0Token,
    cookie: voter0Cookie,
    body: {
      voterId: voters[0].id,
      submissionId: "audit-on-sub-1",
      revokeAfterSubmit: true,
      votes: [
        { positionId: `${electionId}:President`, candidateId: presA.id },
        { positionId: `${electionId}:Vice President`, candidateId: vpA.id },
        { positionId: `${electionId}:Secretary`, candidateId: secA.id },
        { positionId: `${electionId}:Treasurer`, candidateId: tresA.id },
      ],
    },
  });
  assert.equal(submit0.status, 201, JSON.stringify(submit0.body));
  // Wait briefly for fire-and-forget post-vote SMS verification attempt to enqueue if any
  await new Promise((r) => setTimeout(r, 80));

  const logsWhenOn = await getAllAuditLogs();
  const eventsWhenOn = new Set(logsWhenOn.map((l) => l.event));
  assert.ok(eventsWhenOn.has("Updated settings"), "Optional 'Updated settings' MUST be logged when enabled");
  assert.ok(eventsWhenOn.has("Admin login"), "Optional 'Admin login' MUST be logged when enabled");
  assert.ok(eventsWhenOn.has("Voter login"), "Optional 'Voter login' MUST be logged when enabled");
  assert.ok(eventsWhenOn.has("Submitted full ballot"), "Optional 'Submitted full ballot' MUST be logged when enabled");
  console.log(`PASS: auditLogging=true logged ${logsWhenOn.length} records including optional events.`);

  // Reset votes for voter0 so our multi-position sharePct dataset is clean & exact
  await prisma.vote.deleteMany({});
  await prisma.voter.update({
    where: { id: voters[0].id },
    data: { hasVoted: false, accessRevoked: false, votedAt: null, signedOffAt: null },
  });

  // ─── 3. Audit Logging DISABLED (auditLogging: false) ────────────────────────
  console.log("=== 3. Audit Logging DISABLED (auditLogging: false) ===");
  await clearAuditLogs();
  const setOffRes = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { auditLogging: false },
  });
  assert.equal(setOffRes.status, 200);
  assert.equal(setOffRes.body.auditLogging, false);

  const toggleOffLogs = await getAllAuditLogs();
  assert.ok(
    toggleOffLogs.some((l) => l.event === "Security: Audit logging disabled"),
    "Disabling audit logging MUST record a mandatory security event"
  );

  // Clear logs now and perform both optional AND mandatory actions while disabled
  await clearAuditLogs();

  // Optional actions (MUST NOT be written)
  assert.equal((await req("PUT", "/api/settings", { token: adminToken, body: { darkMode: false } })).status, 200);
  assert.equal(
    (await req("POST", "/api/auth/admin", { body: { username: "superadmin", password: "TestSuperPassword123!" } })).status,
    200
  );
  const voter6Res = await req("POST", "/api/voters", {
    token: adminToken,
    body: {
      name: "Optional Audit Test Voter",
      email: "opt6@example.test",
      phone: "0200000099",
      voterId: "TV-OPT",
      status: "Verified",
    },
  });
  assert.equal(voter6Res.status, 201);
  const voter6Login = await req("POST", "/api/auth/voter", {
    body: { secretCode: voter6Res.body.secretCode },
  });
  assert.equal(voter6Login.status, 200);
  assert.equal(
    (
      await req("POST", "/api/ballots/submit", {
        token: voter6Login.body.sessionToken,
        cookie: extractCookies(voter6Login),
        body: {
          voterId: voter6Res.body.id,
          submissionId: "audit-off-sub-1",
          revokeAfterSubmit: true,
          votes: [
            { positionId: `${electionId}:President`, candidateId: presA.id },
            { positionId: `${electionId}:Vice President`, candidateId: vpA.id },
            { positionId: `${electionId}:Secretary`, candidateId: secA.id },
            { positionId: `${electionId}:Treasurer`, candidateId: tresA.id },
          ],
        },
      })
    ).status,
    201
  );
  await new Promise((r) => setTimeout(r, 80));

  const optionalOnlyLogs = await getAllAuditLogs();
  assert.equal(
    optionalOnlyLogs.length,
    0,
    `Expected 0 audit logs for optional events while auditLogging=false, got: ${JSON.stringify(optionalOnlyLogs.map((l) => l.event))}`
  );
  console.log("PASS: 0 optional audit records written while auditLogging=false.");

  // Mandatory security & RBAC actions (MUST still be written even while auditLogging=false)
  const devToggleOn = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { deviceRestrictionEnabled: true },
  });
  assert.equal(devToggleOn.status, 200);

  const blockedRes = await req("GET", "/api/voter-access/status");
  assert.equal(blockedRes.status, 403);

  const unauthToggle = await req("PUT", "/api/settings", {
    token: delegatedToken,
    body: { deviceRestrictionEnabled: false },
  });
  assert.equal(unauthToggle.status, 403);

  const newRoleRes = await req("POST", "/api/roles", {
    token: adminToken,
    body: { name: "Audit Mandatory Role", permissions: ["dashboard:view"] },
  });
  assert.equal(newRoleRes.status, 201);
  assert.equal((await req("DELETE", `/api/roles/${newRoleRes.body.id}`, { token: adminToken })).status, 204);

  const devToggleOff = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { deviceRestrictionEnabled: false },
  });
  assert.equal(devToggleOff.status, 200);

  const mandatoryLogs = await getAllAuditLogs();
  const mandatoryEvents = new Set(mandatoryLogs.map((l) => l.event));
  assert.ok(mandatoryEvents.has("Security: Device restriction enabled"), "Mandatory device enable event missing");
  assert.ok(mandatoryEvents.has("Security: Device restriction disabled"), "Mandatory device disable event missing");
  assert.ok(mandatoryEvents.has("Security: Device access blocked"), "Mandatory blocked device event missing");
  assert.ok(
    mandatoryEvents.has("Security: Unauthorized device management attempt"),
    "Mandatory unauthorized device toggle event missing"
  );
  assert.ok(mandatoryEvents.has("Created role"), "Mandatory RBAC role creation event missing");
  assert.ok(mandatoryEvents.has("Deleted role"), "Mandatory RBAC role deletion event missing");
  console.log(`PASS: ${mandatoryLogs.length} mandatory security/RBAC records preserved while auditLogging=false.`);

  // Re-enable audit logging and confirm optional logging resumes immediately
  await clearAuditLogs();
  const reEnableRes = await req("PUT", "/api/settings", {
    token: adminToken,
    body: { auditLogging: true },
  });
  assert.equal(reEnableRes.status, 200);
  await req("PUT", "/api/settings", { token: adminToken, body: { darkMode: true } });
  const resumedLogs = await getAllAuditLogs();
  assert.ok(resumedLogs.some((l) => l.event === "Security: Audit logging enabled"));
  assert.ok(resumedLogs.some((l) => l.event === "Updated settings"));
  console.log("PASS: Re-enabling auditLogging resumed optional logging immediately.");

  // ─── 4. Multi-Position Election Results sharePct Verification (Issue 3) ─────
  console.log("=== 4. GET /api/results Per-Position sharePct Verification ===");
  // Clear votes so we construct exact asymmetric counts across positions directly via DB
  // (simulating real elections with different valid vote totals per position & a 0-vote position):
  //   President:       Alice=3, Bob=1, Carol=0     (total = 4) -> 75.0%, 25.0%, 0%
  //   Vice President:  Dan=2,   Eve=0              (total = 2) -> 100.0%, 0%
  //   Secretary:       Frank=2, Grace=1            (total = 3) -> 66.7%, 33.3%
  //   Treasurer:       Heidi=0, Ivan=0             (total = 0) -> 0%, 0%
  //   Grand total positionVotesCast = 4 + 2 + 3 + 0 = 9
  await prisma.vote.deleteMany({});
  const seedVote = async (voter, position, candidate) => {
    await prisma.vote.create({
      data: {
        electionId,
        voterId: voter.id,
        position,
        candidateId: candidate.id,
        candidateName: candidate.name,
        submissionId: `res-${voter.id}-${position}`,
      },
    });
  };

  // President (4 votes: 3 Alice, 1 Bob, 0 Carol)
  await seedVote(voters[0], "President", presA);
  await seedVote(voters[1], "President", presA);
  await seedVote(voters[2], "President", presA);
  await seedVote(voters[3], "President", presB);
  // Vice President (2 votes: 2 Dan, 0 Eve)
  await seedVote(voters[0], "Vice President", vpA);
  await seedVote(voters[1], "Vice President", vpA);
  // Secretary (3 votes: 2 Frank, 1 Grace)
  await seedVote(voters[0], "Secretary", secA);
  await seedVote(voters[1], "Secretary", secA);
  await seedVote(voters[2], "Secretary", secB);
  // Treasurer (0 votes!)

  // Query underlying DB records independently
  const dbVotes = await prisma.vote.findMany({ where: { electionId } });
  assert.equal(dbVotes.length, 9);
  const dbCountByCandidate = new Map();
  const dbTotalByPosition = new Map();
  for (const v of dbVotes) {
    dbCountByCandidate.set(v.candidateId, (dbCountByCandidate.get(v.candidateId) || 0) + 1);
    const pk = String(v.position).trim().toLowerCase();
    dbTotalByPosition.set(pk, (dbTotalByPosition.get(pk) || 0) + 1);
  }

  const resultsRes = await req("GET", "/api/results", { token: adminToken });
  assert.equal(resultsRes.status, 200);
  const el = resultsRes.body.find((item) => item.id === electionId);
  assert.ok(el, "Target election must appear in GET /api/results");
  assert.equal(el.positionVotesCast, 9, "positionVotesCast should equal grand total across positions");
  assert.equal(el.electionBallotsCast, 4, "4 distinct voters cast at least one vote");

  const expectedShares = {
    [presA.id]: { votes: 3, sharePct: 75 },
    [presB.id]: { votes: 1, sharePct: 25 },
    [presC.id]: { votes: 0, sharePct: 0 },
    [vpA.id]: { votes: 2, sharePct: 100 },
    [vpB.id]: { votes: 0, sharePct: 0 },
    [secA.id]: { votes: 2, sharePct: 66.7 },
    [secB.id]: { votes: 1, sharePct: 33.3 },
    [tresA.id]: { votes: 0, sharePct: 0 },
    [tresB.id]: { votes: 0, sharePct: 0 },
  };

  for (const candidate of el.candidates) {
    const exp = expectedShares[candidate.id];
    assert.ok(exp, `Unexpected candidate ${candidate.id}`);
    const dbVotesForCand = dbCountByCandidate.get(candidate.id) || 0;
    const dbPosTotal = dbTotalByPosition.get(String(candidate.position).trim().toLowerCase()) || 0;
    const dbPct = dbPosTotal > 0 ? Number(((dbVotesForCand / dbPosTotal) * 100).toFixed(1)) : 0;

    assert.equal(candidate.votes, exp.votes, `Votes mismatch for ${candidate.name}`);
    assert.equal(candidate.votes, dbVotesForCand, `DB vote mismatch for ${candidate.name}`);
    assert.equal(Number.isFinite(candidate.sharePct), true, `sharePct must be finite for ${candidate.name}`);
    assert.equal(candidate.sharePct, exp.sharePct, `sharePct mismatch for ${candidate.name}`);
    assert.equal(candidate.sharePct, dbPct, `DB-reconciled sharePct mismatch for ${candidate.name}`);
  }

  // Verify GET /api/results/podium agrees with GET /api/results on every candidate's sharePct
  const podiumRes = await req("GET", "/api/results/podium", { token: adminToken });
  assert.equal(podiumRes.status, 200);
  for (const pos of podiumRes.body.filter((p) => p.electionId === electionId)) {
    for (const ranked of pos.rankings) {
      const apiCand = el.candidates.find((c) => c.id === ranked.id);
      assert.ok(apiCand, `Candidate ${ranked.id} missing in /api/results`);
      assert.equal(
        apiCand.sharePct,
        ranked.sharePct,
        `/api/results sharePct (${apiCand.sharePct}) should match /api/results/podium (${ranked.sharePct}) for ${ranked.name}`
      );
    }
  }

  // Also verify zero-vote position shares sum to 0 and non-zero position shares sum to ~100%
  const sumShare = (posTitle) =>
    Number(
      el.candidates
        .filter((c) => c.position === posTitle)
        .reduce((acc, c) => acc + c.sharePct, 0)
        .toFixed(1)
    );
  assert.equal(sumShare("President"), 100);
  assert.equal(sumShare("Vice President"), 100);
  assert.equal(sumShare("Secretary"), 100);
  assert.equal(sumShare("Treasurer"), 0);

  console.log("PASS: Multi-position & zero-vote sharePct reconciled 100% against DB and /api/results/podium.");
  console.log("ALL AUDIT LOGGING & RESULTS SHARE TESTS PASSED!");
} finally {
  server.close();
}
