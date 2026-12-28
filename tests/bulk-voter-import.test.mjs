import assert from "node:assert/strict";
import http from "node:http";

// ─── Isolated In-Memory Integration Tests & Benchmarks (NEVER touches MongoDB Atlas) ───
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
process.env.VOTER_IMPORT_BATCH_DELAY_MS = "8";

const {
  app,
  processNextQueuedVoterImport,
  recoverInterruptedVoterImports,
} = await import("../backend/src/server.js");
const { stopVoterImportWorker } = await import("../backend/src/voterImportService.js");
const { prisma } = await import("../backend/src/prisma.js");
const { generateVoterCodesBatch } = await import("../backend/src/utils.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const req = async (method, urlPath, { body, token, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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

const waitForJobTerminal = async (jobId, token, timeoutMs = 120_000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await req("GET", `/api/voters/import/jobs/${jobId}`, { token });
    assert.equal(res.status, 200);
    const job = res.body;
    if (["completed", "failed", "cancelled"].includes(job.status)) {
      return job;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for import job ${jobId}`);
};

const makePhone = (index, prefix = "2335") => {
  // Valid 12-digit Ghana-style numeric phone
  return `${prefix}${String(index).padStart(8, "0")}`;
};

const generateDataset = (totalCount, { duplicateRate = 0.02, invalidRate = 0.005 } = {}) => {
  const rows = new Array(totalCount);
  let expectedValidUnique = 0;
  let expectedDuplicates = 0;
  let expectedInvalid = 0;
  const dupEvery = duplicateRate > 0 ? Math.max(1, Math.round(1 / duplicateRate)) : 0;
  const invEvery = invalidRate > 0 ? Math.max(1, Math.round(1 / invalidRate)) : 0;

  let seq = 1;
  for (let i = 0; i < totalCount; i += 1) {
    if (invEvery > 0 && i > 0 && i % invEvery === 0) {
      expectedInvalid += 1;
      rows[i] = {
        rowNumber: i + 1,
        name: i % 2 === 0 ? "" : `Invalid Phone ${i}`,
        phone: i % 2 === 0 ? makePhone(90000000 + i) : "abc-123",
        status: "Verified",
      };
      continue;
    }
    if (dupEvery > 0 && i > 10 && i % dupEvery === 0) {
      expectedDuplicates += 1;
      rows[i] = {
        rowNumber: i + 1,
        name: `Duplicate Voter ${i}`,
        phone: makePhone(1), // guaranteed already seen at i=0
        status: "Verified",
      };
      continue;
    }
    expectedValidUnique += 1;
    rows[i] = {
      rowNumber: i + 1,
      name: `Benchmark Voter ${seq}`,
      phone: makePhone(seq),
      status: seq % 5 === 0 ? "Pending" : "Verified",
    };
    seq += 1;
  }

  return { rows, expectedValidUnique, expectedDuplicates, expectedInvalid };
};

const resetVotersAndJobs = async () => {
  await prisma.voter.deleteMany({});
  await prisma.voterImportChunk.deleteMany({});
  await prisma.voterImportJob.deleteMany({});
  if (prisma.smsJob?.deleteMany) {
    await prisma.smsJob.deleteMany({});
  }
};

const uploadAndRunJob = async (token, fileName, rows, { duplicateStrategy = "skip", chunkSize = 2_000, onProgress = null } = {}) => {
  const memBefore = process.memoryUsage();
  const startedAt = Date.now();

  const createRes = await req("POST", "/api/voters/import/jobs", {
    token,
    body: {
      fileName,
      totalRows: rows.length,
      defaultStatus: "Verified",
      duplicateStrategy,
    },
  });
  assert.equal(createRes.status, 201, `Create job failed: ${JSON.stringify(createRes.body)}`);
  const jobId = createRes.body.id;

  // Upload in controlled chunks (default 2,000 rows per HTTP request)
  let chunkIndex = 0;
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const slice = rows.slice(offset, offset + chunkSize);
    const chunkRes = await req("POST", `/api/voters/import/jobs/${jobId}/chunks`, {
      token,
      body: { chunkIndex, rows: slice },
    });
    assert.equal(chunkRes.status, 200, `Chunk ${chunkIndex} upload failed: ${JSON.stringify(chunkRes.body)}`);
    chunkIndex += 1;
  }

  const startRes = await req("POST", `/api/voters/import/jobs/${jobId}/start`, { token, body: {} });
  assert.equal(startRes.status, 202);

  // Sample concurrent API latency while the real background worker processes the job
  let concurrentSamples = null;
  if (typeof onProgress === "function") {
    concurrentSamples = await onProgress(jobId);
  }
  const job = await waitForJobTerminal(jobId, token);
  const endToEndMs = Date.now() - startedAt;
  const memAfter = process.memoryUsage();

  return {
    job,
    endToEndMs,
    deltaRssMb: Number(((memAfter.rss - memBefore.rss) / (1024 * 1024)).toFixed(1)),
    peakHeapMb: job.peakHeapMb,
    concurrentSamples,
  };
};

// Wait for crash-recovery startup hook & let real background worker run tests

try {
  // ─── 1. CSPRNG Bulk Secret-Code Generation ──────────────────────────────────
  console.log("=== 1. CSPRNG Secret-Code Batch Generation ===");
  const codeStart = performance.now();
  const codes50k = generateVoterCodesBatch(50_000);
  const codeDurationMs = Number((performance.now() - codeStart).toFixed(1));
  assert.equal(codes50k.length, 50_000);
  const codeSet = new Set(codes50k);
  assert.equal(codeSet.size, 50_000, "All 50,000 generated codes must be unique");
  const codePattern = /^VOT-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/;
  for (const c of codes50k.slice(0, 1_000)) {
    assert.match(c, codePattern);
  }
  console.log(`PASS: 50,000 unique CSPRNG secret codes generated in ${codeDurationMs}ms.`);

  // ─── Setup Super Admin + Restricted Viewer Role ─────────────────────────────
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
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.body.token;
  }

  const viewerRoleRes = await req("POST", "/api/roles", {
    token: adminToken,
    body: {
      name: "Import Read Only Test",
      description: "Can only view dashboard",
      permissions: ["dashboard:view"],
    },
  });
  assert.equal(viewerRoleRes.status, 201);
  const viewerAdminRes = await req("POST", "/api/admins", {
    token: adminToken,
    body: {
      name: "Restricted Tester",
      username: "restricted_imp",
      password: "RestrictedPassword123!",
      role: viewerRoleRes.body.key || viewerRoleRes.body.name,
    },
  });
  assert.equal(viewerAdminRes.status, 201);
  const viewerLoginRes = await req("POST", "/api/auth/admin", {
    body: { username: "restricted_imp", password: "RestrictedPassword123!" },
  });
  assert.equal(viewerLoginRes.status, 200);
  const restrictedToken = viewerLoginRes.body.token;

  // ─── 2. RBAC Protection ─────────────────────────────────────────────────────
  console.log("=== 2. RBAC & Auth Checks ===");
  assert.equal((await req("POST", "/api/voters/import/jobs", { body: { fileName: "a.csv", totalRows: 5 } })).status, 401);
  assert.equal((await req("GET", "/api/voters/import/jobs")).status, 401);
  assert.equal((await req("POST", "/api/voters/import/jobs", { token: restrictedToken, body: { fileName: "a.csv", totalRows: 5 } })).status, 403);
  assert.equal((await req("GET", "/api/voters/import/jobs", { token: restrictedToken })).status, 403);
  console.log("PASS: Unauthenticated (401) and unauthorized (403) requests rejected.");

  // ─── 3. Functional Correctness: skip vs update, duplicates, errors.csv, zero SMS ───
  console.log("=== 3. Functional Correctness (skip, update, errors.csv, zero SMS) ===");
  await resetVotersAndJobs();

  // Pre-seed one existing voter who has already voted
  const existingVoter = await prisma.voter.create({
    data: {
      name: "Existing Voter Original",
      phone: "233500000001",
      status: "Pending",
      secretCode: "VOT-KEEP-2345",
      accessRevoked: false,
      hasVoted: true,
      smsStatus: "not_sent",
    },
  });

  // Skip strategy test
  const mixedRows = [
    { rowNumber: 1, name: "Existing Voter Changed", phone: "233500000001", status: "Verified" }, // DB dup
    { rowNumber: 2, name: "Alice Valid", phone: "233500000002", status: "Verified" },
    { rowNumber: 3, name: "Alice Dup In File", phone: "233500000002", status: "Verified" }, // in-file dup
    { rowNumber: 4, name: "=CMD|' /C calc'!A0", phone: "badphone", status: "Verified" }, // invalid + formula injection
    { rowNumber: 5, name: "", phone: "233500000005", status: "Verified" }, // blank name
  ];

  const { job: skipJob } = await uploadAndRunJob(adminToken, "mixed_skip.csv", mixedRows, {
    duplicateStrategy: "skip",
  });
  assert.equal(skipJob.status, "completed");
  assert.equal(skipJob.processedRows, 5);
  assert.equal(skipJob.successfulRows, 1);
  assert.equal(skipJob.updatedRows, 0);
  assert.equal(skipJob.duplicateRows, 2);
  assert.equal(skipJob.failedRows, 2);
  assert.equal(skipJob.smsNotificationsTriggered, false);

  const afterSkipExisting = await prisma.voter.findUnique({ where: { id: existingVoter.id } });
  assert.equal(afterSkipExisting.name, "Existing Voter Original");
  assert.equal(afterSkipExisting.status, "Pending");
  assert.equal(afterSkipExisting.secretCode, "VOT-KEEP-2345");
  assert.equal(afterSkipExisting.hasVoted, true);

  // Verify zero SMS jobs created
  const smsCount = await prisma.smsJob.count();
  assert.equal(smsCount, 0, "Bulk import must never enqueue SMS jobs");

  // Verify errors.csv escapes formula injection, masks phones, omits secret codes
  const errCsvRes = await req("GET", `/api/voters/import/jobs/${skipJob.id}/errors.csv`, { token: adminToken });
  assert.equal(errCsvRes.status, 200);
  assert.match(errCsvRes.headers.get("content-type") || "", /text\/csv/i);
  assert.ok(errCsvRes.body.includes("'=CMD"), "Formula injection cell must be prefixed with apostrophe");
  assert.ok(!errCsvRes.body.includes("VOT-KEEP-2345"), "Error CSV must never contain secret codes");
  assert.ok(!errCsvRes.body.includes("233500000005"), "Error CSV must mask phone numbers");

  // Update strategy test
  const updateRows = [
    { rowNumber: 1, name: "Existing Voter Updated", phone: "233500000001", status: "Verified" },
    { rowNumber: 2, name: "Bob New", phone: "233500000003", status: "Verified" },
  ];
  const { job: updJob } = await uploadAndRunJob(adminToken, "mixed_update.csv", updateRows, {
    duplicateStrategy: "update",
  });
  assert.equal(updJob.status, "completed");
  assert.equal(updJob.successfulRows, 1);
  assert.equal(updJob.updatedRows, 1);

  const afterUpdateExisting = await prisma.voter.findUnique({ where: { id: existingVoter.id } });
  assert.equal(afterUpdateExisting.name, "Existing Voter Updated");
  assert.equal(afterUpdateExisting.status, "Verified");
  assert.equal(afterUpdateExisting.secretCode, "VOT-KEEP-2345", "update strategy MUST preserve secretCode");
  assert.equal(afterUpdateExisting.hasVoted, true, "update strategy MUST preserve hasVoted");
  assert.equal(await prisma.smsJob.count(), 0);
  console.log("PASS: Skip/update strategies, error CSV escaping, masked phones, and zero SMS verified.");

  // ─── 4. Crash Recovery & Chunk Resumption ───────────────────────────────────
  console.log("=== 4. Crash Recovery & Chunk Resumption ===");
  await resetVotersAndJobs();
  const crashJobRes = await req("POST", "/api/voters/import/jobs", {
    token: adminToken,
    body: { fileName: "crash_test.csv", totalRows: 4, defaultStatus: "Verified", duplicateStrategy: "skip" },
  });
  const crashJobId = crashJobRes.body.id;
  await req("POST", `/api/voters/import/jobs/${crashJobId}/chunks`, {
    token: adminToken,
    body: {
      chunkIndex: 0,
      rows: [
        { rowNumber: 1, name: "Chunk0 A", phone: "233510000001", status: "Verified" },
        { rowNumber: 2, name: "Chunk0 B", phone: "233510000002", status: "Verified" },
      ],
    },
  });
  await req("POST", `/api/voters/import/jobs/${crashJobId}/chunks`, {
    token: adminToken,
    body: {
      chunkIndex: 1,
      rows: [
        { rowNumber: 3, name: "Chunk1 A", phone: "233510000003", status: "Verified" },
        { rowNumber: 4, name: "Chunk1 B", phone: "233510000001", status: "Verified" }, // dup of chunk 0!
      ],
    },
  });

  // Simulate chunk 0 already inserted & completed, chunk 1 interrupted mid-processing
  await prisma.voter.create({
    data: { name: "Chunk0 A", phone: "233510000001", status: "Verified", secretCode: "VOT-AAA2-BBB3", hasVoted: false, accessRevoked: false, smsStatus: "not_sent" },
  });
  await prisma.voter.create({
    data: { name: "Chunk0 B", phone: "233510000002", status: "Verified", secretCode: "VOT-CCC4-DDD5", hasVoted: false, accessRevoked: false, smsStatus: "not_sent" },
  });
  const c0 = await prisma.voterImportChunk.findMany({ where: { jobId: crashJobId, chunkIndex: 0 } });
  const c1 = await prisma.voterImportChunk.findMany({ where: { jobId: crashJobId, chunkIndex: 1 } });
  await prisma.voterImportChunk.update({ where: { id: c0[0].id }, data: { status: "completed", rows: [] } });
  await prisma.voterImportChunk.update({ where: { id: c1[0].id }, data: { status: "processing", attempts: 1 } });
  await prisma.voterImportJob.update({
    where: { id: crashJobId },
    data: { status: "processing", processedRows: 2, successfulRows: 2 },
  });

  const recoveredCount = await recoverInterruptedVoterImports(prisma);
  assert.equal(recoveredCount, 1);
  await processNextQueuedVoterImport(prisma);
  const recoveredJob = await waitForJobTerminal(crashJobId, adminToken);
  assert.equal(recoveredJob.status, "completed");
  assert.equal(recoveredJob.successfulRows, 3);
  assert.equal(recoveredJob.duplicateRows, 1);
  assert.equal(await prisma.voter.count(), 3);
  assert.equal(await prisma.voterImportChunk.count({ where: { jobId: crashJobId } }), 0, "Staged chunks must be cleaned up after completion");
  console.log("PASS: Interrupted import recovered, resumed chunk 1, caught cross-chunk duplicate, cleaned chunks.");

  // ─── 5. Cancellation & Staged Chunk Cleanup ─────────────────────────────────
  console.log("=== 5. Cancellation ===");
  const cancelCreate = await req("POST", "/api/voters/import/jobs", {
    token: adminToken,
    body: { fileName: "cancel_me.csv", totalRows: 2, defaultStatus: "Verified", duplicateStrategy: "skip" },
  });
  const cancelJobId = cancelCreate.body.id;
  await req("POST", `/api/voters/import/jobs/${cancelJobId}/chunks`, {
    token: adminToken,
    body: {
      chunkIndex: 0,
      rows: [{ rowNumber: 1, name: "Never Insert", phone: "233520000001", status: "Verified" }],
    },
  });
  const cancelRes = await req("POST", `/api/voters/import/jobs/${cancelJobId}/cancel`, { token: adminToken, body: {} });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.status, "cancelled");
  assert.equal(await prisma.voterImportChunk.count({ where: { jobId: cancelJobId } }), 0);
  console.log("PASS: Cancellation stops import and removes staged chunks.");

  // ─── 6. Legacy POST /api/voters/import Backward Compatibility ───────────────
  console.log("=== 6. Legacy Route Compatibility (inline <=1000, background >1000) ===");
  await resetVotersAndJobs();
  const smallRes = await req("POST", "/api/voters/import", {
    token: adminToken,
    body: {
      voters: [
        { name: "Inline 1", phone: "233530000001", status: "Verified" },
        { name: "Inline 2", phone: "233530000002", status: "Pending" },
      ],
    },
  });
  assert.equal(smallRes.status, 201);
  assert.ok(Array.isArray(smallRes.body), "Small imports must still return voter array for backward compatibility");
  assert.equal(smallRes.body.length, 2);

  const largeRows = Array.from({ length: 1_200 }, (_, i) => ({
    name: `Async Auto ${i + 1}`,
    phone: makePhone(i + 1, "2336"),
    status: "Verified",
  }));
  const largeRes = await req("POST", "/api/voters/import", {
    token: adminToken,
    body: { voters: largeRows, duplicateStrategy: "skip" },
  });
  assert.equal(largeRes.status, 202, ">1,000 rows should automatically switch to background job");
  assert.equal(largeRes.body.mode, "background");
  const autoJob = await waitForJobTerminal(largeRes.body.job.id, adminToken);
  assert.equal(autoJob.status, "completed");
  assert.equal(autoJob.successfulRows, 1_200);
  console.log("PASS: Small inline import (201 array) and auto-background >1,000 import (202 job) verified.");

  // ─── 7. Full-Scale Benchmarks: 10,000 / 20,000 / 50,000 Voters ──────────────
  console.log("\n=== 7. Performance Benchmarks (10k, 20k, 50k Voters) ===");
  const benchmarkResults = [];
  for (const size of [10_000, 20_000, 50_000]) {
    await resetVotersAndJobs();
    const { rows, expectedValidUnique, expectedDuplicates, expectedInvalid } = generateDataset(size, {
      duplicateRate: 0.02,
      invalidRate: 0.005,
    });

    const isConcurrencySampleRun = size === 20_000;
    const { job, endToEndMs, deltaRssMb, peakHeapMb, concurrentSamples } = await uploadAndRunJob(
      adminToken,
      `benchmark_${size}.csv`,
      rows,
      {
        duplicateStrategy: "skip",
        chunkSize: 2_000,
        onProgress: isConcurrencySampleRun
          ? async () => {
              const latencies = [];
              let failures = 0;
              for (let i = 0; i < 8; i += 1) {
                const t0 = performance.now();
                const res = await req("GET", "/api/health");
                const dt = Number((performance.now() - t0).toFixed(1));
                if (res.status !== 200) failures += 1;
                latencies.push(dt);
                await new Promise((r) => setTimeout(r, 15));
              }
              const maxMs = Math.max(...latencies);
              const avgMs = Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1));
              return { requests: latencies.length, failures, avgMs, maxMs };
            }
          : null,
      }
    );

    assert.equal(job.status, "completed");
    assert.equal(job.processedRows, size);
    assert.equal(job.successfulRows, expectedValidUnique);
    assert.equal(job.duplicateRows, expectedDuplicates);
    assert.equal(job.failedRows, expectedInvalid);
    assert.equal(job.smsNotificationsTriggered, false);
    assert.equal(await prisma.smsJob.count(), 0);

    // Verify zero duplicate secret codes & exact DB voter count
    const dbCount = await prisma.voter.count();
    assert.equal(dbCount, expectedValidUnique);
    const dbCodes = await prisma.voter.findMany({ select: { secretCode: true } });
    const uniqueDbCodes = new Set(dbCodes.map((d) => d.secretCode));
    assert.equal(uniqueDbCodes.size, expectedValidUnique, `Duplicate secret code found in ${size} benchmark!`);

    const oldDbOpsEstimate = size * 2; // 1 findOne + 1 insert/update per voter
    const dbOpsReductionFactor = Number((oldDbOpsEstimate / Math.max(1, job.dbBatchOps)).toFixed(1));

    const summary = {
      records: size,
      workerDurationMs: job.durationMs,
      endToEndWithUploadMs: endToEndMs,
      workerRowsPerSec: job.rowsPerSec,
      peakHeapMb,
      deltaRssMb,
      batchCount: job.batchCount,
      dbBatchOps: job.dbBatchOps,
      oldDbOpsEstimate,
      dbOpsReductionFactor: `${dbOpsReductionFactor}x fewer`,
      successfulRows: job.successfulRows,
      duplicateRows: job.duplicateRows,
      failedRows: job.failedRows,
      errorRatePct: job.errorRatePct,
      uniqueCodesVerified: uniqueDbCodes.size === expectedValidUnique,
      smsTriggered: 0,
      ...(concurrentSamples ? { concurrentHealth: concurrentSamples } : {}),
    };
    benchmarkResults.push(summary);
    console.log(`BENCHMARK ${size.toLocaleString()}:`, JSON.stringify(summary));
  }

  console.log("\n=== BENCHMARK SUMMARY TABLE ===");
  console.table(
    benchmarkResults.map((r) => ({
      Records: r.records,
      "Worker (ms)": r.workerDurationMs,
      "End-to-End (ms)": r.endToEndWithUploadMs,
      "Throughput (rows/s)": r.workerRowsPerSec,
      "Peak Heap (MB)": r.peakHeapMb,
      "DB Batch Ops": r.dbBatchOps,
      "vs Legacy DB Ops": r.dbOpsReductionFactor,
      Successful: r.successfulRows,
      Duplicates: r.duplicateRows,
      Failed: r.failedRows,
      "Error %": r.errorRatePct,
    }))
  );
  console.log("ALL BULK VOTER IMPORT TESTS & BENCHMARKS PASSED.");
} finally {
  await stopVoterImportWorker();
  await new Promise((resolve) => server.close(resolve));
}
process.exit(0);
