/**
 * Automated verification suite for the Post-Election Reconciliation Report:
 *  - Automatically generated and persisted when an election transitions to "ended"
 *  - Includes all 11 required metrics with exact accuracy against underlying DB records
 *  - Tracks anonymous rejected submissions without storing voter PII
 *  - Tally fingerprint matches GET /api/results/verify (SHA-256)
 *  - Detects incomplete/invalid ballot records and audit-chain tampering
 *  - Enforces RBAC (401 unauthenticated, 403 unauthorized role) and cleans up on delete
 *
 * Uses strictly isolated in-memory storage (never touches MongoDB Atlas or sends real SMS).
 */

import assert from "node:assert/strict";
import http from "node:http";

process.env.VERCEL = "1";
process.env.NODE_ENV = "test";
delete process.env.DATABASE_URL;
delete process.env.MONGODB_URI;
delete process.env.ARKESEL_API_KEY;
delete process.env.SMS_WEBHOOK_URL;

const { app, flushAuditLogs, resetAuditChainCache } = await import("../backend/src/server.js");
const { prisma } = await import("../backend/src/prisma.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const req = async (method, path, { token, body } = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json };
};

const resetDb = async () => {
  await flushAuditLogs();
  await Promise.all([
    prisma.electionReport.deleteMany({}),
    prisma.submissionEvent.deleteMany({}),
    prisma.vote.deleteMany({}),
    prisma.candidate.deleteMany({}),
    prisma.position.deleteMany({}),
    prisma.election.deleteMany({}),
    prisma.voter.deleteMany({}),
    prisma.adminSession.deleteMany({}),
    prisma.admin.deleteMany({}),
    prisma.auditLog.deleteMany({}),
    prisma.smsJob.deleteMany({}),
    prisma.authorizedDevice.deleteMany({}),
  ]);
  resetAuditChainCache();
};

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
};

try {
  await resetDb();

  // Bootstrap Super Admin + limited role (no report permissions) + observer role
  const setupRes = await req("POST", "/api/auth/admin/setup", {
    body: {
      username: "superadmin",
      password: "SuperStrongPassword123!",
      name: "Super Tester",
      email: "super@example.test",
    },
  });
  assert.equal(setupRes.status, 201, JSON.stringify(setupRes.body));
  const superToken = setupRes.body.token;

  const observerRole = await req("POST", "/api/roles", {
    token: superToken,
    body: {
      name: "Report Observer",
      description: "Can view reports and verify results",
      permissions: ["results:view", "audit:view"],
    },
  });
  assert.ok([200, 201].includes(observerRole.status));

  const limitedRole = await req("POST", "/api/roles", {
    token: superToken,
    body: {
      name: "Voter Registrar",
      description: "Only manages voters",
      permissions: ["voters:view"],
    },
  });
  assert.ok([200, 201].includes(limitedRole.status));

  await req("POST", "/api/admins", {
    token: superToken,
    body: {
      username: "observer",
      password: "ObserverPassword123!",
      name: "Observer User",
      email: "observer@example.test",
      role: "Report Observer",
    },
  });
  await req("POST", "/api/admins", {
    token: superToken,
    body: {
      username: "registrar",
      password: "RegistrarPassword123!",
      name: "Registrar User",
      email: "registrar@example.test",
      role: "Voter Registrar",
    },
  });

  const observerToken = (
    await req("POST", "/api/auth/admin", {
      body: { username: "observer", password: "ObserverPassword123!" },
    })
  ).body.token;

  const registrarToken = (
    await req("POST", "/api/auth/admin", {
      body: { username: "registrar", password: "RegistrarPassword123!" },
    })
  ).body.token;

  // Create election with 2 positions and 3 candidates
  const electionRes = await req("POST", "/api/elections", {
    token: superToken,
    body: { title: "2026 Annual Reconciliation Vote", description: "Audit check" },
  });
  assert.equal(electionRes.status, 201);
  const electionId = electionRes.body.id;

  await req("POST", "/api/positions", {
    token: superToken,
    body: { electionId, title: "President" },
  });
  await req("POST", "/api/positions", {
    token: superToken,
    body: { electionId, title: "Treasurer" },
  });

  const candPresA = (
    await req("POST", "/api/candidates", {
      token: superToken,
      body: { electionId, name: "Ama Osei", position: "President" },
    })
  ).body;
  const candPresB = (
    await req("POST", "/api/candidates", {
      token: superToken,
      body: { electionId, name: "Kojo Boateng", position: "President" },
    })
  ).body;
  const candTreas = (
    await req("POST", "/api/candidates", {
      token: superToken,
      body: { electionId, name: "Esi Mensah", position: "Treasurer" },
    })
  ).body;

  // Verify no report exists before election ends
  await test("GET /api/elections/:id/report returns 404 before election ends", async () => {
    const r = await req("GET", `/api/elections/${electionId}/report`, { token: superToken });
    assert.equal(r.status, 404);
  });

  // Activate election
  assert.equal(
    (
      await req("PATCH", `/api/elections/${electionId}/status`, {
        token: superToken,
        body: { status: "active" },
      })
    ).status,
    200
  );

  // Create 5 voters: 4 Verified (1 later revoked before voting => 3 eligible), 1 Pending
  const createVoter = async (name, phone, status = "Verified") => {
    const r = await req("POST", "/api/voters", {
      token: superToken,
      body: {
        name,
        email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.test`,
        phone,
        voterId: `REC-${phone.slice(-4)}`,
        status,
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };

  const v1 = await createVoter("Voter One", "0241111101", "Verified");
  const v2 = await createVoter("Voter Two", "0241111102", "Verified");
  const v3 = await createVoter("Voter Three", "0241111103", "Verified");
  const vRevoked = await createVoter("Voter Revoked", "0241111104", "Verified");
  await createVoter("Voter Pending", "0241111105", "Pending");

  // Revoke vRevoked before voting so verified=4, eligible=3
  await prisma.voter.update({
    where: { id: vRevoked.id },
    data: { accessRevoked: true },
  });

  // Submit 2 complete accepted ballots (v1, v2)
  const b1 = await req("POST", "/api/ballots/submit", {
    body: {
      voterId: v1.id,
      secretCode: v1.secretCode,
      submissionId: "rec-sub-1",
      revokeAfterSubmit: true,
      votes: [
        { positionId: `${electionId}:President`, candidateId: candPresA.id },
        { positionId: `${electionId}:Treasurer`, candidateId: candTreas.id },
      ],
    },
  });
  assert.equal(b1.status, 201, JSON.stringify(b1.body));

  const b2 = await req("POST", "/api/ballots/submit", {
    body: {
      voterId: v2.id,
      secretCode: v2.secretCode,
      submissionId: "rec-sub-2",
      revokeAfterSubmit: true,
      votes: [
        { positionId: `${electionId}:President`, candidateId: candPresB.id },
        { positionId: `${electionId}:Treasurer`, candidateId: candTreas.id },
      ],
    },
  });
  assert.equal(b2.status, 201, JSON.stringify(b2.body));

  // Trigger 3 rejected submissions (missing secretCode, wrong secretCode, bad candidate)
  const rej1 = await req("POST", "/api/ballots/submit", {
    body: {
      voterId: v3.id,
      submissionId: "rec-rej-1",
      votes: [
        { positionId: `${electionId}:President`, candidateId: candPresA.id },
        { positionId: `${electionId}:Treasurer`, candidateId: candTreas.id },
      ],
    },
  });
  assert.equal(rej1.status, 403);

  const rej2 = await req("POST", "/api/ballots/submit", {
    body: {
      voterId: v3.id,
      secretCode: "VOT-BAD99",
      submissionId: "rec-rej-2",
      votes: [
        { positionId: `${electionId}:President`, candidateId: candPresA.id },
        { positionId: `${electionId}:Treasurer`, candidateId: candTreas.id },
      ],
    },
  });
  assert.equal(rej2.status, 403);

  const rej3 = await req("POST", "/api/ballots/submit", {
    body: {
      voterId: v3.id,
      secretCode: v3.secretCode,
      submissionId: "rec-rej-3",
      votes: [
        { positionId: `${electionId}:President`, candidateId: "non-existent-candidate" },
        { positionId: `${electionId}:Treasurer`, candidateId: candTreas.id },
      ],
    },
  });
  assert.ok(rej3.status >= 400 && rej3.status < 500);

  // Trigger 1 rejected duplicate vote on POST /api/votes for v1 (revoked after full ballot)
  const rej4 = await req("POST", "/api/votes", {
    body: {
      voterId: v1.id,
      secretCode: v1.secretCode,
      electionId,
      candidateId: candPresA.id,
    },
  });
  assert.equal(rej4.status, 403);

  // Confirm SubmissionEvent rows contain NO voterId, candidateId, or secretCode
  await test("Rejected submission events contain no voter PII", async () => {
    const events = await prisma.submissionEvent.findMany({ where: { electionId } });
    assert.ok(events.length >= 3, `Expected rejected events, got ${events.length}`);
    const dump = JSON.stringify(events);
    assert.equal(dump.includes(v1.id), false);
    assert.equal(dump.includes(v3.id), false);
    assert.equal(dump.includes(v3.secretCode), false);
    assert.equal(dump.includes(candPresA.id), false);
  });

  // Pause then end election — report must be automatically generated & persisted
  let autoReport;
  await test("Ending election auto-generates and persists a reconciled report with all 11 metrics", async () => {
    const endRes = await req("PATCH", `/api/elections/${electionId}/status`, {
      token: superToken,
      body: { status: "ended" },
    });
    assert.equal(endRes.status, 200, JSON.stringify(endRes.body));
    assert.equal(endRes.body.hasReport, true);
    assert.equal(endRes.body.reconciliationStatus, "reconciled");
    assert.match(endRes.body.tallyHash, /^[a-f0-9]{64}$/);
    assert.ok(endRes.body.report);
    autoReport = endRes.body.report;

    // Exact metrics check
    assert.equal(autoReport.totalRegisteredVoters, 5);
    assert.equal(autoReport.totalVerifiedVoters, 4);
    assert.equal(autoReport.totalEligibleVoters, 3);
    assert.equal(autoReport.totalVotersParticipated, 2);
    assert.equal(autoReport.totalAcceptedBallots, 2);
    assert.ok(autoReport.totalRejectedSubmissions >= 3);
    assert.equal(autoReport.sumOfPositionVotes, 4);
    assert.equal(autoReport.totalVoteRowsInDb, 4);
    assert.equal(autoReport.invalidOrIncompleteRecords.total, 0);
    assert.equal(autoReport.reconciliationStatus, "reconciled");
    assert.deepEqual(autoReport.reconciliationIssues, []);
    assert.equal(autoReport.trigger, "auto_on_end");

    // Per-position counts check
    const pres = autoReport.votesByPosition.find((p) => p.position === "President");
    const treas = autoReport.votesByPosition.find((p) => p.position === "Treasurer");
    assert.ok(pres && treas);
    assert.equal(pres.totalVotes, 2);
    assert.equal(treas.totalVotes, 2);
    assert.equal(pres.candidates.find((c) => c.candidateId === candPresA.id).sharePct, 50);
    assert.equal(treas.candidates.find((c) => c.candidateId === candTreas.id).sharePct, 100);

    // Tally fingerprint matches GET /api/results/verify
    const verifyRes = await req("GET", "/api/results/verify", { token: observerToken });
    assert.equal(verifyRes.status, 200);
    const receiptElection = verifyRes.body.elections.find((e) => e.electionId === electionId);
    assert.equal(autoReport.tallyFingerprint.tallyHash, receiptElection.tallyHash);

    // Audit-chain verification status
    assert.equal(autoReport.auditChainVerification.valid, true);
    assert.equal(autoReport.auditChainVerification.status, "verified");
    assert.match(autoReport.auditChainVerification.headHash, /^[a-f0-9]{64}$/);

    // No voter PII inside persisted report
    const reportDump = JSON.stringify(autoReport);
    assert.equal(reportDump.includes(v1.id), false);
    assert.equal(reportDump.includes(v1.secretCode), false);
    assert.equal(reportDump.includes(v1.phone), false);
    assert.equal(reportDump.includes(v2.email), false);

    // GET /api/elections/:id/report returns identical persisted report
    const fetchRes = await req("GET", `/api/elections/${electionId}/report`, {
      token: observerToken,
    });
    assert.equal(fetchRes.status, 200);
    assert.equal(fetchRes.body.tallyFingerprint.tallyHash, autoReport.tallyFingerprint.tallyHash);
    assert.equal(fetchRes.body.generatedAt, autoReport.generatedAt);

    // GET /api/elections attaches summary metadata
    const listRes = await req("GET", "/api/elections", { token: superToken });
    assert.equal(listRes.status, 200);
    const row = listRes.body.find((e) => e.id === electionId);
    assert.equal(row.hasReport, true);
    assert.equal(row.reconciliationStatus, "reconciled");
    assert.equal(row.tallyHash, autoReport.tallyFingerprint.tallyHash);
  });

  // Discrepancy detection: partial/incomplete ballot
  await test("Regenerating detects incomplete ballot records and marks discrepancy", async () => {
    const partialVote = await prisma.vote.create({
      data: {
        voterId: v3.id,
        electionId,
        candidateId: candPresA.id,
        position: "President",
      },
    });

    const regen = await req("POST", `/api/elections/${electionId}/report`, {
      token: superToken,
    });
    assert.equal(regen.status, 200);
    assert.equal(regen.body.reconciliationStatus, "discrepancy");
    assert.equal(regen.body.invalidOrIncompleteRecords.incompleteBallots, 1);
    assert.ok(regen.body.reconciliationIssues.length >= 1);

    // Clean up synthetic partial vote & re-verify clean state
    await prisma.vote.delete({ where: { id: partialVote.id } });
    const clean = await req("POST", `/api/elections/${electionId}/report`, {
      token: superToken,
    });
    assert.equal(clean.status, 200);
    assert.equal(clean.body.reconciliationStatus, "reconciled");
    assert.equal(clean.body.invalidOrIncompleteRecords.total, 0);
  });

  // Discrepancy detection: audit-chain tampering
  await test("Regenerating detects tampered audit log chain and marks discrepancy", async () => {
    await flushAuditLogs();
    const allLogs = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    const target = allLogs.find((l) => l.seq === 2);
    assert.ok(target);
    const origDetails = target.details;
    await prisma.auditLog.update({
      where: { id: target.id },
      data: { details: `${origDetails} [TAMPER]` },
    });

    const regen = await req("POST", `/api/elections/${electionId}/report`, {
      token: observerToken,
    });
    assert.equal(regen.status, 200);
    assert.equal(regen.body.auditChainVerification.valid, false);
    assert.equal(regen.body.auditChainVerification.status, "broken");
    assert.equal(regen.body.reconciliationStatus, "discrepancy");

    // Restore original log
    await prisma.auditLog.update({
      where: { id: target.id },
      data: { details: origDetails },
    });
  });

  // RBAC enforcement
  await test("Report endpoints enforce authentication (401) and RBAC permissions (403)", async () => {
    assert.equal((await req("GET", `/api/elections/${electionId}/report`)).status, 401);
    assert.equal((await req("POST", `/api/elections/${electionId}/report`)).status, 401);
    assert.equal(
      (await req("GET", `/api/elections/${electionId}/report`, { token: registrarToken })).status,
      403
    );
    assert.equal(
      (await req("POST", `/api/elections/${electionId}/report`, { token: registrarToken })).status,
      403
    );
  });

  // Deletion cleanup
  await test("Deleting an election cleans up its reconciliation report and rejection events", async () => {
    const del = await req("DELETE", `/api/elections/${electionId}`, { token: superToken });
    assert.equal(del.status, 204);
    const reportRow = await prisma.electionReport.findUnique({ where: { electionId } });
    const eventCount = await prisma.submissionEvent.count({ where: { electionId } });
    assert.equal(reportRow, null);
    assert.equal(eventCount, 0);
  });

  console.log(`\nALL ${passed} RECONCILIATION REPORT TESTS PASSED`);
} finally {
  await new Promise((resolve) => server.close(resolve));
}
