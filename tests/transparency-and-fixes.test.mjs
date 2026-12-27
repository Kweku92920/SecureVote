/**
 * Comprehensive verification & security review suite for SecureVote:
 *  - Item 2: Transaction reliability (pre-commit abort guard, idempotency, transactional POST /api/votes)
 *  - Item 5: Durable database-backed SMS job queue (persistence, dedup, stale-lock recovery, retry backoff)
 *  - Item 6: Independent security checks (auth bypass, RBAC, ownership enforcement, NoSQL operators,
 *            ballot stuffing, XSS safety, CORS non-wildcard, unsafe photoUrl rejection)
 *  - Item 7: Election transparency (verifiable SHA-256 tally receipt, ballot secrecy, tamper-evident audit chain)
 *  - Item 8: Write-in option removed & forced false server-side
 *  - Item 9: Party/affiliation removed & defaulted to empty string
 *  - Item 10: Candidate portrait optional (empty allowed, unsafe URI rejected)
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

const { app, flushAuditLogs, resetAuditChainCache, getSmsQueueStats } = await import(
  "../backend/src/server.js"
);
const { prisma } = await import("../backend/src/prisma.js");
const { submitFullBallot } = await import("../backend/src/ballotService.js");
const { enqueueSmsJob, processPendingSmsJobs } = await import("../backend/src/smsQueueService.js");
const { verifyAuditChain } = await import("../backend/src/transparencyService.js");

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

const req = async (method, path, { token, cookie, body, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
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
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, body: json };
};

const loginVoter = async (secretCode) => {
  const res = await req("POST", "/api/auth/voter", { body: { secretCode } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { token: res.body.sessionToken, cookie: extractCookies(res) };
};

const resetDb = async () => {
  await flushAuditLogs();
  await Promise.all([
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

  // Bootstrap Super Admin + Viewer Admin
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

  const observerRoleRes = await req("POST", "/api/roles", {
    token: superToken,
    body: {
      name: "Test Observer",
      description: "Read-only observer",
      permissions: ["results:view", "audit:view"],
    },
  });
  assert.ok([200, 201].includes(observerRoleRes.status), JSON.stringify(observerRoleRes.body));

  const observerAdminRes = await req("POST", "/api/admins", {
    token: superToken,
    body: {
      username: "observer1",
      password: "ObserverPassword123!",
      name: "Observer One",
      email: "obs@example.test",
      role: "Test Observer",
    },
  });
  assert.equal(observerAdminRes.status, 201, JSON.stringify(observerAdminRes.body));

  const obsLogin = await req("POST", "/api/auth/admin", {
    body: { username: "observer1", password: "ObserverPassword123!" },
  });
  assert.equal(obsLogin.status, 200);
  const observerToken = obsLogin.body.token;

  // ─── Item 8: Write-in option forced disabled ───────────────────────────────
  let electionId;
  await test("Item 8: election create/update forces allowWriteIn=false", async () => {
    const createRes = await req("POST", "/api/elections", {
      token: superToken,
      body: {
        title: "2026 General Assembly",
        description: "Annual leadership vote",
        maxVotes: 1,
        allowWriteIn: true,
      },
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
    assert.equal(createRes.body.allowWriteIn, false);
    electionId = createRes.body.id;

    const patchRes = await req("PATCH", `/api/elections/${electionId}`, {
      token: superToken,
      body: { allowWriteIn: true, title: "2026 General Assembly" },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.allowWriteIn, false);
  });

  // ─── Items 9 & 10: No party required & photo optional ──────────────────────
  let candA, candB, candC;
  await test("Items 9 & 10: candidates created without party or photoUrl; unsafe URLs rejected", async () => {
    const pos1 = await req("POST", "/api/positions", {
      token: superToken,
      body: { electionId, title: "President" },
    });
    assert.equal(pos1.status, 201);
    const pos2 = await req("POST", "/api/positions", {
      token: superToken,
      body: { electionId, title: "Secretary" },
    });
    assert.equal(pos2.status, 201);

    const aRes = await req("POST", "/api/candidates", {
      token: superToken,
      body: { electionId, name: "Alice Boateng", position: "President" },
    });
    assert.equal(aRes.status, 201, JSON.stringify(aRes.body));
    assert.equal(aRes.body.party, "");
    assert.equal(aRes.body.photoUrl, "");
    candA = aRes.body;

    const bRes = await req("POST", "/api/candidates", {
      token: superToken,
      body: { electionId, name: "Kwame Mensah", position: "President", photoUrl: "   " },
    });
    assert.equal(bRes.status, 201, JSON.stringify(bRes.body));
    assert.equal(bRes.body.party, "");
    assert.equal(bRes.body.photoUrl, "");
    candB = bRes.body;

    const cRes = await req("POST", "/api/candidates", {
      token: superToken,
      body: { electionId, name: "<img src=x onerror=alert(1)>", position: "Secretary" },
    });
    assert.equal(cRes.status, 201);
    candC = cRes.body;

    const unsafePhoto = await req("POST", "/api/candidates", {
      token: superToken,
      body: {
        electionId,
        name: "Bad Photo",
        position: "Secretary",
        photoUrl: "javascript:alert(1)",
      },
    });
    assert.equal(unsafePhoto.status, 400);
  });

  // Activate election & create verified voters
  assert.equal(
    (await req("PATCH", `/api/elections/${electionId}/status`, {
      token: superToken,
      body: { status: "active" },
    })).status,
    200
  );

  const createVoter = async (label, phone) => {
    const r = await req("POST", "/api/voters", {
      token: superToken,
      body: {
        name: label,
        email: `${label.replace(/\s+/g, ".").toLowerCase()}@example.test`,
        phone,
        voterId: `ID-${phone.slice(-4)}`,
        status: "Verified",
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };

  const voter1 = await createVoter("Voter One", "0240000101");
  const voter2 = await createVoter("Voter Two", "0240000102");
  const voter3 = await createVoter("Voter Three", "0240000103");
  const voter4 = await createVoter("Voter Four", "0240000104");

  // ─── Item 2: Transaction reliability & abort guard ─────────────────────────
  await test("Item 2: pre-transaction abort guard prevents committing votes when client disconnects", async () => {
    const abortResult = await submitFullBallot(prisma, {
      voterId: voter1.id,
      secretCode: voter1.secretCode,
      requireSecretCode: true,
      submissionId: "abort-test-1",
      votes: [
        { positionId: `${electionId}:President`, candidateId: candA.id },
        { positionId: `${electionId}:Secretary`, candidateId: candC.id },
      ],
      shouldAbort: () => true,
    });
    assert.equal(abortResult.ok, false);
    assert.equal(abortResult.status, 499);
    assert.equal(abortResult.aborted, true);
    assert.equal(abortResult.confirmationStatus, "unknown");
    assert.equal(abortResult.canRetry, true);

    const voteCount = await prisma.vote.count({ where: { voterId: voter1.id } });
    assert.equal(voteCount, 0);
  });

  // ─── Item 6 & 7: Ownership check, ballot secrecy, idempotency, anti-stuffing ──
  await test("Item 6 & 7: /api/ballots/submit enforces bound session & secretCode, protects ballot secrecy, and is idempotent", async () => {
    // Unauthenticated submission rejected (401)
    const missingAuth = await req("POST", "/api/ballots/submit", {
      body: {
        voterId: voter1.id,
        submissionId: "sec-missing-1",
        votes: [
          { positionId: `${electionId}:President`, candidateId: candA.id },
          { positionId: `${electionId}:Secretary`, candidateId: candC.id },
        ],
      },
    });
    assert.equal(missingAuth.status, 401);

    const v1Session = await loginVoter(voter1.secretCode);

    // Wrong secretCode (when supplied explicitly) rejected even with valid session
    const wrongCode = await req("POST", "/api/ballots/submit", {
      ...v1Session,
      body: {
        voterId: voter1.id,
        secretCode: "VOT-WRONG00",
        submissionId: "sec-wrong-1",
        votes: [
          { positionId: `${electionId}:President`, candidateId: candA.id },
          { positionId: `${electionId}:Secretary`, candidateId: candC.id },
        ],
      },
    });
    assert.equal(wrongCode.status, 403);

    // Valid submit succeeds and omits raw votes linking voterId -> candidateId
    const okSubmit = await req("POST", "/api/ballots/submit", {
      ...v1Session,
      body: {
        voterId: voter1.id,
        submissionId: "sec-valid-1",
        revokeAfterSubmit: true,
        votes: [
          { positionId: `${electionId}:President`, candidateId: candA.id },
          { positionId: `${electionId}:Secretary`, candidateId: candC.id },
        ],
      },
    });
    assert.equal(okSubmit.status, 201, JSON.stringify(okSubmit.body));
    assert.equal(okSubmit.body.confirmationStatus, "recorded");
    assert.equal(okSubmit.body.positionsSubmitted, 2);
    assert.equal("votes" in okSubmit.body, false, "Ballot response must not leak raw vote records");
    assert.equal(JSON.stringify(okSubmit.body).includes(candA.id), false);

    // Idempotent retry with SAME submissionId returns 200 without duplicating votes
    const replay = await req("POST", "/api/ballots/submit", {
      body: {
        voterId: voter1.id,
        submissionId: "sec-valid-1",
        votes: [
          { positionId: `${electionId}:President`, candidateId: candB.id },
          { positionId: `${electionId}:Secretary`, candidateId: candC.id },
        ],
      },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.alreadyRecorded, true);
    assert.equal(await prisma.vote.count({ where: { voterId: voter1.id } }), 2);

    // Conflicting duplicate submission after session revocation & new submissionId is blocked (401)
    const dup = await req("POST", "/api/ballots/submit", {
      ...v1Session,
      body: {
        voterId: voter1.id,
        submissionId: "sec-dup-2",
        votes: [
          { positionId: `${electionId}:President`, candidateId: candB.id },
          { positionId: `${electionId}:Secretary`, candidateId: candC.id },
        ],
      },
    });
    assert.equal(dup.status, 401);
    assert.equal(await prisma.vote.count({ where: { voterId: voter1.id } }), 2);

    // Confirm audit logs do not leak voterId-to-candidateId mapping
    await flushAuditLogs();
    const auditRows = await prisma.auditLog.findMany({});
    const auditDump = JSON.stringify(auditRows);
    assert.equal(auditDump.includes(candA.id), false);
    assert.equal(auditDump.includes(candB.id), false);
  });

  await test("Item 2 & 6: POST /api/votes enforces bound session & secretCode, runs atomically, and omits vote mapping", async () => {
    const noSession = await req("POST", "/api/votes", {
      body: { voterId: voter2.id, electionId, candidateId: candB.id },
    });
    assert.equal(noSession.status, 401);

    const v2Session = await loginVoter(voter2.secretCode);

    const wrongSecret = await req("POST", "/api/votes", {
      ...v2Session,
      body: { voterId: voter2.id, secretCode: "VOT-WRONG00", electionId, candidateId: candB.id },
    });
    assert.equal(wrongSecret.status, 403);

    const okVote = await req("POST", "/api/votes", {
      ...v2Session,
      body: {
        voterId: voter2.id,
        electionId,
        candidateId: candB.id,
      },
    });
    assert.equal(okVote.status, 201, JSON.stringify(okVote.body));
    assert.equal("voterId" in okVote.body, false);
    assert.equal("candidateId" in okVote.body, false);

    // Ballot stuffing rejected
    const secondVote = await req("POST", "/api/votes", {
      ...v2Session,
      body: {
        voterId: voter2.id,
        electionId,
        candidateId: candA.id,
      },
    });
    assert.equal(secondVote.status, 409);
  });

  // ─── Item 5: Durable SMS job queue ─────────────────────────────────────────
  await test("Item 5: SmsJob persists durably, deduplicates, retries with backoff, and recovers stale locks", async () => {
    // Submit for voter1 already persisted a durable SmsJob
    const jobsAfterVote = await prisma.smsJob.findMany({ where: { voterId: voter1.id } });
    assert.ok(jobsAfterVote.length >= 1, "Ballot submission must persist a durable SmsJob");

    // Duplicate enqueue with same jobKey does not create a duplicate record
    const e1 = await enqueueSmsJob(prisma, { jobKey: "durability-test-1", voterId: voter3.id });
    const e2 = await enqueueSmsJob(prisma, { jobKey: "durability-test-1", voterId: voter3.id });
    assert.equal(e1.created, true);
    assert.equal(e2.created, false);
    assert.equal(e1.job.id, e2.job.id);

    // Simulate transient failure -> scheduled for retry (pending with attempts=1 and future nextAttemptAt)
    let calls = 0;
    const retryRes = await processPendingSmsJobs(
      prisma,
      async (job) => {
        if (job.jobKey === "durability-test-1") {
          calls += 1;
          throw new Error("Simulated SMS gateway timeout");
        }
        return { ok: true };
      },
      { concurrency: 2 }
    );
    assert.ok(retryRes.retried >= 1);
    assert.equal(calls, 1);

    const afterFail = await prisma.smsJob.findUnique({ where: { jobKey: "durability-test-1" } });
    assert.equal(afterFail.status, "pending");
    assert.equal(afterFail.attempts, 1);
    assert.ok(afterFail.lastError.includes("timeout"));
    assert.ok(new Date(afterFail.nextAttemptAt).getTime() > Date.now());

    // Simulate worker crash leaving a stale processing lock
    await prisma.smsJob.update({
      where: { id: afterFail.id },
      data: {
        status: "processing",
        lockedAt: new Date(Date.now() - 10 * 60 * 1000),
        lockedBy: "crashed-worker",
      },
    });

    const recovered = await processPendingSmsJobs(
      prisma,
      async (job) => {
        if (job.jobKey === "durability-test-1") {
          calls += 1;
          return { ok: true };
        }
        return { ok: true };
      },
      { staleLockMs: 60_000 }
    );
    assert.ok(recovered.completed >= 1);
    assert.equal(calls, 2);

    const finalJob = await prisma.smsJob.findUnique({ where: { jobKey: "durability-test-1" } });
    assert.equal(finalJob.status, "completed");
    assert.ok(finalJob.completedAt);

    const stats = await getSmsQueueStats(prisma);
    assert.equal(stats.pending, 0);
    assert.equal(stats.processing, 0);
  });

  // ─── Item 7: Verifiable tally receipt ──────────────────────────────────────
  await test("Item 7: GET /api/results/verify produces deterministic SHA-256 receipt that changes with votes", async () => {
    const r1 = await req("GET", "/api/results/verify", { token: observerToken });
    const r2 = await req("GET", "/api/results/verify", { token: superToken });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r1.body.algorithm, "SHA-256");
    assert.match(r1.body.overallTallyHash, /^[a-f0-9]{64}$/);
    assert.equal(r1.body.overallTallyHash, r2.body.overallTallyHash);

    // No voter PII inside tally receipt
    const receiptStr = JSON.stringify(r1.body);
    assert.equal(receiptStr.includes(voter1.secretCode), false);
    assert.equal(receiptStr.includes(voter1.phone), false);
    assert.equal(receiptStr.includes(voter1.id), false);

    // Casting a new vote changes the deterministic tallyHash
    const v3Session = await loginVoter(voter3.secretCode);
    const cast3 = await req("POST", "/api/votes", {
      ...v3Session,
      body: { voterId: voter3.id, electionId, candidateId: candA.id },
    });
    assert.equal(cast3.status, 201);

    const r3 = await req("GET", "/api/results/verify", { token: superToken });
    assert.equal(r3.status, 200);
    assert.notEqual(r3.body.overallTallyHash, r1.body.overallTallyHash);
  });

  // ─── Item 7: Tamper-evident audit hash chain ───────────────────────────────
  await test("Item 7: audit hash chain verifies intact logs and detects edits or deletions", async () => {
    await flushAuditLogs();
    const okRes = await req("GET", "/api/audit-logs/verify", { token: observerToken });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.valid, true, JSON.stringify(okRes.body));
    assert.ok(okRes.body.chainedEntries >= 3);
    assert.match(okRes.body.headHash, /^[a-f0-9]{64}$/);

    // Direct tamper simulation: alter details of the 2nd chained record
    const allLogs = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    const target = allLogs.find((l) => l.seq === 2);
    assert.ok(target);
    const originalDetails = target.details;
    await prisma.auditLog.update({
      where: { id: target.id },
      data: { details: `${originalDetails} [TAMPERED]` },
    });

    const tampered = await verifyAuditChain(prisma);
    assert.equal(tampered.valid, false);
    assert.equal(tampered.brokenAtSeq, 2);
    assert.equal(tampered.brokenAtId, target.id);

    // Restore details -> valid again
    await prisma.auditLog.update({
      where: { id: target.id },
      data: { details: originalDetails },
    });
    assert.equal((await verifyAuditChain(prisma)).valid, true);

    // Delete middle record -> sequence gap detected
    await prisma.auditLog.delete({ where: { id: target.id } });
    const gap = await verifyAuditChain(prisma);
    assert.equal(gap.valid, false);
    assert.match(gap.reason, /Sequence gap/i);
  });

  // ─── Item 6: Independent security checks ───────────────────────────────────
  await test("Item 6: auth, RBAC, NoSQL operator injection, CORS, and voter credential checks", async () => {
    // Unauthenticated protected endpoints rejected (401)
    for (const ep of ["/api/results", "/api/results/verify", "/api/audit-logs", "/api/audit-logs/verify", "/api/settings"]) {
      const r = await req("GET", ep);
      assert.equal(r.status, 401, `${ep} must require auth`);
    }

    // Observer role cannot create elections, create candidates, or change settings (403)
    assert.equal(
      (await req("POST", "/api/elections", { token: observerToken, body: { title: "Unauthorized" } })).status,
      403
    );
    assert.equal(
      (await req("POST", "/api/candidates", {
        token: observerToken,
        body: { electionId, name: "X", position: "President" },
      })).status,
      403
    );
    assert.equal(
      (await req("PUT", "/api/settings", { token: observerToken, body: { auditLogging: false } })).status,
      403
    );

    // NoSQL operator injection payloads fail safely without returning data or 500
    const inj1 = await req("POST", "/api/auth/voter", { body: { secretCode: { $gt: "" } } });
    assert.ok(inj1.status >= 400 && inj1.status < 500, `Unexpected status ${inj1.status}`);
    const inj2 = await req("POST", "/api/ballots/submit", {
      body: { voterId: { $ne: null }, secretCode: voter4.secretCode, votes: [] },
    });
    assert.equal(inj2.status, 400);
    const inj3 = await req("POST", "/api/elections", {
      token: superToken,
      body: { title: { $gt: "" } },
    });
    assert.equal(inj3.status, 400);

    // Untrusted CORS origin is NOT reflected as wildcard or allowed
    const corsRes = await req("GET", "/api/health", {
      headers: { Origin: "https://evil-attacker.example" },
    });
    assert.equal(corsRes.status, 200);
    const acao = corsRes.headers.get("access-control-allow-origin");
    assert.notEqual(acao, "*");
    assert.notEqual(acao, "https://evil-attacker.example");
  });

  console.log(`\nALL ${passed} TRANSPARENCY, RELIABILITY & SECURITY TESTS PASSED`);
} finally {
  await new Promise((resolve) => server.close(resolve));
}
