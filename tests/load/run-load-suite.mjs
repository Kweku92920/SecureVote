import http from "node:http";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Force isolated mode: never bind port 3000, never connect to external DB or SMS providers.
process.env.VERCEL = "1";
process.env.NODE_ENV = process.env.BENCH_NODE_ENV || "production";
delete process.env.DATABASE_URL;
delete process.env.MONGODB_URI;
delete process.env.ARKESEL_API_KEY;
delete process.env.SMS_WEBHOOK_URL;
delete process.env.ADMIN_USERNAME;
delete process.env.ADMIN_PASSWORD;

const { app } = await import("../../backend/src/server.js");
const { prisma } = await import("../../backend/src/prisma.js");
const { cacheDelByPrefix } = await import("../../backend/src/cacheService.js");
const { getQueueStats } = await import("../../backend/src/jobQueue.js");

const POSITIONS = ["President", "Vice President", "Secretary General", "Treasurer"];
const CANDIDATES_PER_POSITION = 3;
const REQUEST_TIMEOUT_MS = 15_000;

const percentile = (sorted, p) => {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
};

const round2 = (n) => Number((Number.isFinite(n) ? n : 0).toFixed(2));

const resetMemoryStore = async () => {
  const store = globalThis.__securevoteMemoryDb;
  if (store) {
    for (const key of Object.keys(store)) {
      store[key] = [];
    }
  }
  await Promise.all([
    cacheDelByPrefix("candidates:"),
    cacheDelByPrefix("positions:"),
    cacheDelByPrefix("results:"),
    cacheDelByPrefix("elections:"),
    cacheDelByPrefix("settings:"),
  ]);
};

const seedSyntheticElection = async ({ voterCount = 1000 } = {}) => {
  await resetMemoryStore();
  await prisma.setting.upsert({
    where: { singleton: "system" },
    update: { ballotSessionMinutes: 15 },
    create: { singleton: "system", ballotSessionMinutes: 15 },
  });

  const election = await prisma.election.create({
    data: {
      title: "Synthetic Load Test Election 2026",
      description: "Isolated synthetic election strictly for concurrency benchmarking.",
      status: "active",
      startTime: new Date(Date.now() - 60_000),
      endTime: new Date(Date.now() + 24 * 60 * 60_000),
      maxVotes: 1,
      allowWriteIn: false,
      candidates: [],
    },
  });

  const positionRecords = [];
  const candidatesByPosition = new Map();

  for (let i = 0; i < POSITIONS.length; i += 1) {
    const title = POSITIONS[i];
    const pos = await prisma.position.create({
      data: {
        electionId: election.id,
        title,
        description: `Synthetic race for ${title}`,
        order: i,
      },
    });
    positionRecords.push(pos);
    const list = [];
    for (let c = 0; c < CANDIDATES_PER_POSITION; c += 1) {
      const cand = await prisma.candidate.create({
        data: {
          electionId: election.id,
          name: `${title} Candidate ${String.fromCharCode(65 + c)}`,
          position: title,
          party: `Synthetic Party ${c + 1}`,
          photoUrl: "",
        },
      });
      list.push(cand);
    }
    candidatesByPosition.set(title, list);
  }

  // Direct bulk push into isolated synthetic memory store to avoid setup overhead
  const store = globalThis.__securevoteMemoryDb;
  const now = new Date();
  const voters = [];
  for (let i = 0; i < voterCount; i += 1) {
    const code = `SYNTH-${String(i + 1).padStart(5, "0")}`;
    const doc = {
      id: (i + 1).toString(16).padStart(24, "0"),
      name: `Synthetic Voter ${i + 1}`,
      phone: `+1000${String(i + 1).padStart(7, "0")}`,
      secretCode: code,
      status: "Verified",
      hasVoted: false,
      accessRevoked: false,
      votedAt: null,
      signedOffAt: null,
      smsVerificationCode: null,
      smsStatus: "not_sent",
      smsSentAt: null,
      smsError: null,
      smsMessageId: null,
      createdAt: now,
      updatedAt: now,
    };
    store.voter.push(doc);
    voters.push(doc);
  }

  return { election, positionRecords, candidatesByPosition, voters };
};

const httpRequest = (agent, port, { method = "GET", path: reqPath, headers = {}, body = null, timeoutMs = REQUEST_TIMEOUT_MS }) =>
  new Promise((resolve) => {
    const start = performance.now();
    const payload = body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders["Content-Type"]) {
      reqHeaders["Content-Type"] = "application/json";
    }
    if (payload !== null) {
      reqHeaders["Content-Length"] = Buffer.byteLength(payload);
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({ ...result, latencyMs: performance.now() - start });
    };

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        method,
        path: reqPath,
        agent,
        headers: reqHeaders,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          finish({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode || 0,
            timeout: false,
            error: null,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );

    req.on("timeout", () => {
      req.destroy();
      finish({ ok: false, status: 0, timeout: true, error: "ETIMEDOUT", headers: {}, body: "" });
    });

    req.on("error", (err) => {
      finish({ ok: false, status: 0, timeout: false, error: err.code || err.message, headers: {}, body: "" });
    });

    if (payload !== null) req.write(payload);
    req.end();
  });

const summarizeWave = ({ label, concurrency, results, elapsedMs, cpuDelta, memBefore, memAfter, eld }) => {
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const statusCounts = {};
  let ok = 0;
  let failed = 0;
  let status500 = 0;
  let status502_503 = 0;
  let timeouts = 0;
  let networkErrors = 0;

  for (const r of results) {
    const key = r.timeout ? "TIMEOUT" : r.status ? String(r.status) : `ERR:${r.error || "UNKNOWN"}`;
    statusCounts[key] = (statusCounts[key] || 0) + 1;
    if (r.ok) ok += 1;
    else failed += 1;
    if (r.status === 500) status500 += 1;
    if (r.status === 502 || r.status === 503) status502_503 += 1;
    if (r.timeout) timeouts += 1;
    if (!r.timeout && r.status === 0) networkErrors += 1;
  }

  const avgMs = latencies.length ? latencies.reduce((s, v) => s + v, 0) / latencies.length : 0;
  const rps = elapsedMs > 0 ? (results.length / elapsedMs) * 1000 : 0;
  const cpuTotalMs = (cpuDelta.user + cpuDelta.system) / 1000;
  const cpuPctApprox = elapsedMs > 0 ? (cpuTotalMs / elapsedMs) * 100 : 0;

  return {
    label,
    concurrency,
    totalRequests: results.length,
    ok,
    failed,
    status500,
    status502_503,
    timeouts,
    networkErrors,
    errorRatePct: round2(results.length ? (failed / results.length) * 100 : 0),
    elapsedMs: round2(elapsedMs),
    rps: round2(rps),
    latency: {
      minMs: round2(latencies[0] || 0),
      avgMs: round2(avgMs),
      p50Ms: percentile(latencies, 50),
      p90Ms: percentile(latencies, 90),
      p95Ms: percentile(latencies, 95),
      p99Ms: percentile(latencies, 99),
      maxMs: round2(latencies[latencies.length - 1] || 0),
    },
    eventLoopDelayP99Ms: eld ? round2(eld.percentile(99) / 1e6) : 0,
    cpuPctOfSingleCore: round2(cpuPctApprox),
    memoryRssMbBefore: round2(memBefore.rss / 1024 / 1024),
    memoryRssMbAfter: round2(memAfter.rss / 1024 / 1024),
    heapUsedMbAfter: round2(memAfter.heapUsed / 1024 / 1024),
    statusCounts,
  };
};

const runConcurrent = async (label, concurrency, taskFn, port, agent) => {
  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  const memBefore = process.memoryUsage();
  const cpuBefore = process.cpuUsage();
  const start = performance.now();

  const promises = new Array(concurrency);
  for (let i = 0; i < concurrency; i += 1) {
    promises[i] = taskFn(i, port, agent);
  }
  const results = await Promise.all(promises);

  const elapsedMs = performance.now() - start;
  const cpuDelta = process.cpuUsage(cpuBefore);
  const memAfter = process.memoryUsage();
  eld.disable();

  return {
    summary: summarizeWave({ label, concurrency, results, elapsedMs, cpuDelta, memBefore, memAfter, eld }),
    results,
  };
};

const waitForSmsQueueDrain = async (maxWaitMs = 10_000) => {
  const start = performance.now();
  while (performance.now() - start < maxWaitMs) {
    const stats = getQueueStats("sms_verification");
    if (stats.active === 0 && stats.pending === 0) {
      return { drained: true, drainMs: round2(performance.now() - start), stats };
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  return { drained: false, drainMs: round2(performance.now() - start), stats: getQueueStats("sms_verification") };
};

const server = http.createServer(app);
server.maxConnections = 25_000;
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

const agent = new http.Agent({
  keepAlive: true,
  maxSockets: 12_000,
  maxFreeSockets: 2_000,
  timeout: REQUEST_TIMEOUT_MS,
});

const report = {
  executedAt: new Date().toISOString(),
  environment: {
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    mode: "isolated-in-memory-adapter",
    nodeEnv: process.env.NODE_ENV,
    maxSockets: 12_000,
    note: "No external MongoDB URI configured in AI Studio container; results measure full Express 5 + middleware + cache + transaction + audit/SMS queue stack against the in-memory database adapter on loopback HTTP.",
  },
  authVerification: {},
  portalAccess: [],
  voterAuth: [],
  ballotLoad: [],
  ballotIsolationCheck: {},
  voteSubmission: [],
  spikeTest: [],
  burstVote500: {},
  enduranceMini60s: {},
  failureRecovery: {},
};

try {
  // ─── 0. Admin Authentication & Cookie Verification ──────────────────────────
  console.log("=== 0. Admin Auth & Cookie Verification ===");
  await resetMemoryStore();

  const meUnauth = await httpRequest(agent, port, {
    path: "/api/auth/admin/me",
    headers: { "X-Requested-With": "SecureVote" },
  });
  const sessionUnauth = await httpRequest(agent, port, {
    path: "/api/auth/admin/session",
    headers: { "X-Requested-With": "SecureVote" },
  });
  const setupHttp = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/auth/admin/setup",
    headers: { Origin: `http://127.0.0.1:${port}`, "X-Requested-With": "SecureVote" },
    body: { name: "Bench Admin", username: "benchadmin", password: "BenchPassword123!" },
  });
  const setupJson = JSON.parse(setupHttp.body || "{}");
  const rawSetCookie = String((setupHttp.headers["set-cookie"] || [])[0] || "");
  const cookiePair = rawSetCookie.split(";")[0];

  const meCookie = await httpRequest(agent, port, {
    path: "/api/auth/admin/me",
    headers: { Cookie: cookiePair, "X-Requested-With": "SecureVote" },
  });
  const meBearer = await httpRequest(agent, port, {
    path: "/api/auth/admin/me",
    headers: { Authorization: `Bearer ${setupJson.token}`, "X-Requested-With": "SecureVote" },
  });
  const sessionCookie = await httpRequest(agent, port, {
    path: "/api/auth/admin/session",
    headers: { Cookie: cookiePair, "X-Requested-With": "SecureVote" },
  });
  const logoutNoCsrf = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/auth/admin/logout",
    headers: { Cookie: cookiePair },
  });

  // Verify HTTPS proxy cookie attributes (AI Studio iframe compatibility)
  const loginHttpsProxy = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/auth/admin",
    headers: {
      "X-Forwarded-Proto": "https",
      "X-Forwarded-Host": "preview.example.test",
      Origin: "https://preview.example.test",
      "X-Requested-With": "SecureVote",
    },
    body: { username: "benchadmin", password: "BenchPassword123!" },
  });
  const httpsSetCookie = String((loginHttpsProxy.headers["set-cookie"] || [])[0] || "");

  const logoutValid = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/auth/admin/logout",
    headers: { Cookie: cookiePair, "X-Requested-With": "SecureVote" },
  });
  const meAfterLogout = await httpRequest(agent, port, {
    path: "/api/auth/admin/me",
    headers: { Cookie: cookiePair, "X-Requested-With": "SecureVote" },
  });

  report.authVerification = {
    unauthMeStatus: meUnauth.status,
    unauthMeCacheControl: meUnauth.headers["cache-control"] || null,
    unauthSessionStatus: sessionUnauth.status,
    unauthSessionBody: JSON.parse(sessionUnauth.body || "{}"),
    setupStatus: setupHttp.status,
    httpCookieHasSecureFlag: /;\s*Secure/i.test(rawSetCookie),
    httpCookieHasHttpOnly: /;\s*HttpOnly/i.test(rawSetCookie),
    httpsCookieHasSameSiteNone: /SameSite=None/i.test(httpsSetCookie),
    httpsCookieHasSecure: /;\s*Secure/i.test(httpsSetCookie),
    httpsCookieHasPartitioned: /Partitioned/i.test(httpsSetCookie),
    meWithCookieOnlyStatus: meCookie.status,
    meWithBearerOnlyStatus: meBearer.status,
    sessionWithCookieStatus: sessionCookie.status,
    sessionWithCookieAuthenticated: JSON.parse(sessionCookie.body || "{}").authenticated === true,
    logoutCookieWithoutCsrfStatus: logoutNoCsrf.status,
    logoutValidStatus: logoutValid.status,
    meAfterLogoutStatus: meAfterLogout.status,
    adminTokenForResults: JSON.parse(loginHttpsProxy.body || "{}").token || null,
  };
  console.log("Auth Verification:", JSON.stringify({ ...report.authVerification, adminTokenForResults: "[REDACTED]" }, null, 2));

  // Keep a reusable admin bearer token only in memory for verifying /api/results during tests
  const verifyAdminLogin = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/auth/admin",
    body: { username: "benchadmin", password: "BenchPassword123!" },
  });
  const adminToken = JSON.parse(verifyAdminLogin.body || "{}").token;
  delete report.authVerification.adminTokenForResults;

  // ─── 2A. Voter Portal Access (GET /login/voter) ─────────────────────────────
  console.log("=== 2A. Voter Portal Access ===");
  for (const c of [100, 250, 500, 1000, 2000, 5000, 10000]) {
    const { summary } = await runConcurrent(
      `portal_${c}`,
      c,
      (_i, p, a) => httpRequest(a, p, { path: "/login/voter" }),
      port,
      agent
    );
    report.portalAccess.push(summary);
    console.log(`Portal c=${c}: ok=${summary.ok}/${c} fail=${summary.failed} rps=${summary.rps} p50=${summary.latency.p50Ms}ms p95=${summary.latency.p95Ms}ms p99=${summary.latency.p99Ms}ms rss=${summary.memoryRssMbAfter}MB`);
  }

  // ─── 2B. Voter Authentication (POST /api/auth/voter) ────────────────────────
  console.log("=== 2B. Voter Authentication ===");
  const authSeed = await seedSyntheticElection({ voterCount: 5000 });
  for (const c of [100, 250, 500, 1000, 2000, 5000]) {
    const { summary } = await runConcurrent(
      `voter_auth_${c}`,
      c,
      (i, p, a) =>
        httpRequest(a, p, {
          method: "POST",
          path: "/api/auth/voter",
          body: { secretCode: authSeed.voters[i % authSeed.voters.length].secretCode },
        }),
      port,
      agent
    );
    report.voterAuth.push(summary);
    console.log(`VoterAuth c=${c}: ok=${summary.ok}/${c} fail=${summary.failed} rps=${summary.rps} p50=${summary.latency.p50Ms}ms p95=${summary.latency.p95Ms}ms p99=${summary.latency.p99Ms}ms eldP99=${summary.eventLoopDelayP99Ms}ms`);
  }

  // ─── 2C. Ballot Loading (GET /api/positions/active) + Privacy/Isolation Check
  console.log("=== 2C. Ballot Loading & Isolation Check ===");
  const isoSeed = await seedSyntheticElection({ voterCount: 5000 });
  // Mark voter 0 as already voted in President position to confirm zero cross-voter cache leak
  await prisma.vote.create({
    data: {
      voterId: isoSeed.voters[0].id,
      electionId: isoSeed.election.id,
      candidateId: isoSeed.candidatesByPosition.get("President")[0].id,
      candidateName: isoSeed.candidatesByPosition.get("President")[0].name,
      position: "President",
    },
  });
  const voter0Ballot = await httpRequest(agent, port, {
    path: `/api/positions/active?voterId=${isoSeed.voters[0].id}`,
  });
  const voter1Ballot = await httpRequest(agent, port, {
    path: `/api/positions/active?voterId=${isoSeed.voters[1].id}`,
  });
  const v0Pos = JSON.parse(voter0Ballot.body || "[]");
  const v1Pos = JSON.parse(voter1Ballot.body || "[]");
  report.ballotIsolationCheck = {
    voter0Status: voter0Ballot.status,
    voter1Status: voter1Ballot.status,
    positionCount: v0Pos.length,
    allPositionsPresent: v0Pos.length === POSITIONS.length,
    voter0PresidentHasVoted: v0Pos.find((p) => p.title === "President")?.hasVoted === true,
    voter1PresidentHasVoted: v1Pos.find((p) => p.title === "President")?.hasVoted === false,
    cacheLeaksVoterPii: /secretCode|phone|Synthetic Voter/i.test(voter1Ballot.body || ""),
  };
  console.log("Isolation Check:", JSON.stringify(report.ballotIsolationCheck));

  for (const c of [100, 250, 500, 1000, 2000, 5000]) {
    const { summary } = await runConcurrent(
      `ballot_load_${c}`,
      c,
      (i, p, a) =>
        httpRequest(a, p, {
          path: `/api/positions/active?voterId=${isoSeed.voters[(i % 4999) + 1].id}`,
        }),
      port,
      agent
    );
    report.ballotLoad.push(summary);
    console.log(`BallotLoad c=${c}: ok=${summary.ok}/${c} fail=${summary.failed} rps=${summary.rps} p50=${summary.latency.p50Ms}ms p95=${summary.latency.p95Ms}ms p99=${summary.latency.p99Ms}ms`);
  }

  // ─── 2D. Simultaneous Vote Submission (POST /api/ballots/submit) ────────────
  console.log("=== 2D. Simultaneous Vote Submission ===");
  for (const c of [10, 25, 50, 100, 200, 500, 1000]) {
    const seed = await seedSyntheticElection({ voterCount: c });
    // Recreate benchadmin for /api/results tally check
    await httpRequest(agent, port, {
      method: "POST",
      path: "/api/auth/admin/setup",
      body: { name: "Bench Admin", username: "benchadmin", password: "BenchPassword123!" },
    });
    const loginRes = await httpRequest(agent, port, {
      method: "POST",
      path: "/api/auth/admin",
      body: { username: "benchadmin", password: "BenchPassword123!" },
    });
    const tierAdminToken = JSON.parse(loginRes.body || "{}").token;

    // Warm active positions cache (matches real voting window behavior)
    await httpRequest(agent, port, { path: "/api/positions/active" });

    const expectedCandidateTallies = new Map();
    const payloads = seed.voters.map((voter, idx) => {
      const votes = POSITIONS.map((posTitle, pIdx) => {
        const cands = seed.candidatesByPosition.get(posTitle);
        const chosen = cands[(idx + pIdx) % cands.length];
        expectedCandidateTallies.set(chosen.id, (expectedCandidateTallies.get(chosen.id) || 0) + 1);
        return { positionId: `${seed.election.id}:${posTitle}`, candidateId: chosen.id };
      });
      return {
        voterId: voter.id,
        submissionId: `sub-${c}-${idx}-${randomUUID().slice(0, 8)}`,
        revokeAfterSubmit: true,
        votes,
      };
    });

    const { summary } = await runConcurrent(
      `vote_submit_${c}`,
      c,
      (i, p, a) =>
        httpRequest(a, p, {
          method: "POST",
          path: "/api/ballots/submit",
          body: payloads[i],
        }),
      port,
      agent
    );
    const smsDrain = await waitForSmsQueueDrain();

    // Direct DB verification (never trust HTTP 201 alone!)
    const dbVotes = await prisma.vote.findMany({ select: { voterId: true, electionId: true, position: true, candidateId: true } });
    const distinctVoters = new Set(dbVotes.map((v) => v.voterId)).size;
    const expectedVoteRows = summary.ok * POSITIONS.length;
    const actualTallies = new Map();
    for (const v of dbVotes) {
      actualTallies.set(v.candidateId, (actualTallies.get(v.candidateId) || 0) + 1);
    }

    // Check /api/results API accuracy
    const resultsApi = await httpRequest(agent, port, {
      path: "/api/results",
      headers: { Authorization: `Bearer ${tierAdminToken}` },
    });
    const resultsJson = JSON.parse(resultsApi.body || "[]");
    let resultsMatchDb = resultsApi.status === 200 && resultsJson.length === 1;
    if (resultsMatchDb) {
      const apiCands = resultsJson[0].candidates || [];
      for (const cand of apiCands) {
        if ((actualTallies.get(cand.id) || 0) !== cand.votes) {
          resultsMatchDb = false;
        }
      }
      if (resultsJson[0].votersVoted !== distinctVoters) resultsMatchDb = false;
    }

    let expectedMatchDb = dbVotes.length === expectedVoteRows && distinctVoters === summary.ok;
    if (expectedMatchDb && summary.ok === c) {
      for (const [cid, expectedCount] of expectedCandidateTallies.entries()) {
        if ((actualTallies.get(cid) || 0) !== expectedCount) expectedMatchDb = false;
      }
    }

    // Check duplicate rejection on first voter after commit
    const dupAttempt = await httpRequest(agent, port, {
      method: "POST",
      path: "/api/ballots/submit",
      body: { ...payloads[0], submissionId: `dup-retry-${c}` },
    });
    // Check idempotent replay with exact same submissionId
    const idempAttempt = await httpRequest(agent, port, {
      method: "POST",
      path: "/api/ballots/submit",
      body: payloads[0],
    });

    const ballotsPerMinute = summary.elapsedMs > 0 ? round2((summary.ok / summary.elapsedMs) * 60_000) : 0;

    const entry = {
      ...summary,
      ballotsPerMinute,
      smsQueueDrain: smsDrain,
      dbVerification: {
        committedVoteRows: dbVotes.length,
        expectedVoteRows,
        distinctVotersVoted: distinctVoters,
        partialBallots: dbVotes.length % POSITIONS.length !== 0,
        lostVotes: Math.max(expectedVoteRows - dbVotes.length, 0),
        duplicateVotes: Math.max(dbVotes.length - distinctVoters * POSITIONS.length, 0),
        expectedMatchDb,
        resultsApiMatchDb: resultsMatchDb,
        duplicateRejectStatus: dupAttempt.status,
        idempotentReplayStatus: idempAttempt.status,
        idempotentReplayFlag: JSON.parse(idempAttempt.body || "{}").alreadyRecorded === true,
      },
    };
    report.voteSubmission.push(entry);
    console.log(
      `VoteSubmit c=${c}: ok=${summary.ok}/${c} fail=${summary.failed} rows=${dbVotes.length}/${expectedVoteRows} bpm=${ballotsPerMinute} p50=${summary.latency.p50Ms}ms p95=${summary.latency.p95Ms}ms p99=${summary.latency.p99Ms}ms dbMatch=${expectedMatchDb} apiMatch=${resultsMatchDb} dup=${dupAttempt.status} idemp=${idempAttempt.status} smsDrain=${smsDrain.drainMs}ms`
    );
  }

  // ─── 3A. Spike Test (100 -> 500 -> 1000 -> 2000 -> 5000 -> 100 recovery) ────
  console.log("=== 3A. Spike Test ===");
  const spikeSeed = await seedSyntheticElection({ voterCount: 5000 });
  for (const c of [100, 500, 1000, 2000, 5000, 100]) {
    const { summary } = await runConcurrent(
      `spike_${c}`,
      c,
      (i, p, a) => {
        if (i % 5 === 0) {
          return httpRequest(a, p, { path: "/login/voter" });
        }
        return httpRequest(a, p, { path: `/api/positions/active?voterId=${spikeSeed.voters[i % spikeSeed.voters.length].id}` });
      },
      port,
      agent
    );
    report.spikeTest.push(summary);
    console.log(`Spike c=${c}: ok=${summary.ok}/${c} rps=${summary.rps} p50=${summary.latency.p50Ms}ms p95=${summary.latency.p95Ms}ms p99=${summary.latency.p99Ms}ms`);
  }

  // ─── 3B. Burst Voting (500 ballots in tight burst) ──────────────────────────
  console.log("=== 3B. Burst Voting (500 simultaneous) ===");
  const burstSeed = await seedSyntheticElection({ voterCount: 500 });
  await httpRequest(agent, port, { path: "/api/positions/active" });
  const burstPayloads = burstSeed.voters.map((voter, idx) => ({
    voterId: voter.id,
    submissionId: `burst-${idx}`,
    revokeAfterSubmit: true,
    votes: POSITIONS.map((posTitle, pIdx) => {
      const cands = burstSeed.candidatesByPosition.get(posTitle);
      return { positionId: `${burstSeed.election.id}:${posTitle}`, candidateId: cands[(idx + pIdx) % cands.length].id };
    }),
  }));
  const burstRun = await runConcurrent(
    "burst_vote_500",
    500,
    (i, p, a) => httpRequest(a, p, { method: "POST", path: "/api/ballots/submit", body: burstPayloads[i] }),
    port,
    agent
  );
  const burstDrain = await waitForSmsQueueDrain();
  const burstVotesCount = await prisma.vote.count();
  report.burstVote500 = {
    ...burstRun.summary,
    ballotsPerMinute: burstRun.summary.elapsedMs > 0 ? round2((burstRun.summary.ok / burstRun.summary.elapsedMs) * 60_000) : 0,
    committedVoteRows: burstVotesCount,
    expectedVoteRows: burstRun.summary.ok * POSITIONS.length,
    exactMatch: burstVotesCount === burstRun.summary.ok * POSITIONS.length,
    smsQueueDrain: burstDrain,
  };
  console.log(`Burst500: ok=${burstRun.summary.ok}/500 rows=${burstVotesCount} p95=${burstRun.summary.latency.p95Ms}ms elapsed=${burstRun.summary.elapsedMs}ms`);

  // ─── 3C. Mini Endurance Test (sustained mixed load + vote submission) ────────
  const enduranceSeconds = Number(process.env.ENDURANCE_SECONDS ?? 30);
  if (enduranceSeconds > 0) {
  console.log(`=== 3C. Mini Endurance Test (${enduranceSeconds}s sustained) ===`);
  const endSeed = await seedSyntheticElection({ voterCount: 3000 });
  await httpRequest(agent, port, { path: "/api/positions/active" });
  const enduranceSamples = [];
  const endStart = performance.now();
  const DURATION_MS = enduranceSeconds * 1000;
  let voteCursor = 0;
  let totalEndOk = 0;
  let totalEndFail = 0;
  let totalEndVotes = 0;
  let bucketLatencies = [];
  let bucketStart = endStart;

  const endEld = monitorEventLoopDelay({ resolution: 10 });
  endEld.enable();

  const workers = Array.from({ length: 40 }, async (_, wIdx) => {
    while (performance.now() - endStart < DURATION_MS) {
      let res;
      if (wIdx < 8 && voteCursor < endSeed.voters.length) {
        const idx = voteCursor;
        voteCursor += 1;
        const voter = endSeed.voters[idx];
        res = await httpRequest(agent, port, {
          method: "POST",
          path: "/api/ballots/submit",
          body: {
            voterId: voter.id,
            submissionId: `end-${idx}`,
            revokeAfterSubmit: true,
            votes: POSITIONS.map((posTitle, pIdx) => {
              const cands = endSeed.candidatesByPosition.get(posTitle);
              return { positionId: `${endSeed.election.id}:${posTitle}`, candidateId: cands[(idx + pIdx) % cands.length].id };
            }),
          },
        });
        if (res.ok) totalEndVotes += 1;
      } else if (wIdx % 2 === 0) {
        res = await httpRequest(agent, port, {
          path: `/api/positions/active?voterId=${endSeed.voters[(wIdx * 17) % endSeed.voters.length].id}`,
        });
      } else {
        res = await httpRequest(agent, port, {
          method: "POST",
          path: "/api/auth/voter",
          body: { secretCode: endSeed.voters[(voteCursor + wIdx * 13) % endSeed.voters.length].secretCode },
        });
      }
      if (res.ok) totalEndOk += 1;
      else totalEndFail += 1;
      bucketLatencies.push(res.latencyMs);

      const now = performance.now();
      if (now - bucketStart >= 5_000) {
        const sorted = bucketLatencies.sort((a, b) => a - b);
        const mem = process.memoryUsage();
        enduranceSamples.push({
          elapsedSec: round2((now - endStart) / 1000),
          requestsInWindow: sorted.length,
          p50Ms: percentile(sorted, 50),
          p95Ms: percentile(sorted, 95),
          rssMb: round2(mem.rss / 1024 / 1024),
          heapUsedMb: round2(mem.heapUsed / 1024 / 1024),
          votesCommittedSoFar: totalEndVotes,
        });
        bucketLatencies = [];
        bucketStart = now;
      }
    }
  });
  await Promise.all(workers);
  endEld.disable();
  const endDrain = await waitForSmsQueueDrain();
  const endDbVotes = await prisma.vote.count();
  report.enduranceMini60s = {
    durationSec: round2((performance.now() - endStart) / 1000),
    virtualUsers: 40,
    totalRequests: totalEndOk + totalEndFail,
    ok: totalEndOk,
    failed: totalEndFail,
    votesAccepted: totalEndVotes,
    committedVoteRows: endDbVotes,
    expectedVoteRows: totalEndVotes * POSITIONS.length,
    exactMatch: endDbVotes === totalEndVotes * POSITIONS.length,
    sustainedRps: round2((totalEndOk + totalEndFail) / (DURATION_MS / 1000)),
    sustainedBallotsPerMinute: round2(totalEndVotes * (60 / (DURATION_MS / 1000))),
    eventLoopDelayP99Ms: round2(endEld.percentile(99) / 1e6),
    smsQueueDrain: endDrain,
    samples: enduranceSamples,
  };
  console.log(`Endurance ${enduranceSeconds}s: reqs=${totalEndOk + totalEndFail} ok=${totalEndOk} votes=${totalEndVotes} rows=${endDbVotes} match=${report.enduranceMini60s.exactMatch} eldP99=${report.enduranceMini60s.eventLoopDelayP99Ms}ms`);
  }

  // ─── 3D. Failure & Recovery Testing ─────────────────────────────────────────
  console.log("=== 3D. Failure & Recovery Testing ===");
  const failSeed = await seedSyntheticElection({ voterCount: 20 });
  await httpRequest(agent, port, { path: "/api/positions/active" });

  // 1. Concurrent double-click race (same voter, 10 simultaneous submits with DIFFERENT submissionIds)
  const raceVoter = failSeed.voters[0];
  const raceVotes = POSITIONS.map((posTitle) => ({
    positionId: `${failSeed.election.id}:${posTitle}`,
    candidateId: failSeed.candidatesByPosition.get(posTitle)[0].id,
  }));
  const raceResults = await Promise.all(
    Array.from({ length: 10 }, (_, idx) =>
      httpRequest(agent, port, {
        method: "POST",
        path: "/api/ballots/submit",
        body: { voterId: raceVoter.id, submissionId: `race-${idx}`, votes: raceVotes },
      })
    )
  );
  const raceAccepted = raceResults.filter((r) => r.status === 201).length;
  const raceDbRows = await prisma.vote.count({ where: { voterId: raceVoter.id } });

  // 2. Concurrent idempotent retry (same voter, 5 simultaneous submits with SAME submissionId)
  const idempVoter = failSeed.voters[1];
  const idempSubId = "idemp-shared-001";
  const idempResults = await Promise.all(
    Array.from({ length: 5 }, () =>
      httpRequest(agent, port, {
        method: "POST",
        path: "/api/ballots/submit",
        body: { voterId: idempVoter.id, submissionId: idempSubId, votes: raceVotes },
      })
    )
  );
  const idempDbRows = await prisma.vote.count({ where: { voterId: idempVoter.id } });

  // 3. Simulated temporary database failure during vote.createMany -> rollback & safe retry
  const discVoter = failSeed.voters[2];
  const origCreateMany = prisma.vote.createMany;
  const memClient = globalThis.__securevoteMemoryDb;
  const origPush = memClient.vote.push;
  let failOnce = true;
  memClient.vote.push = function (...args) {
    if (failOnce) {
      failOnce = false;
      const err = new Error("Simulated transient database write failure");
      err.name = "MongoNetworkError";
      throw err;
    }
    return origPush.apply(this, args);
  };
  const failedWriteRes = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/ballots/submit",
    body: { voterId: discVoter.id, submissionId: "retry-after-fail", votes: raceVotes },
  });
  memClient.vote.push = origPush;
  void origCreateMany;
  const rowsDuringFailure = await prisma.vote.count({ where: { voterId: discVoter.id } });
  const confirmDuringFailure = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/ballots/confirm",
    body: { voterId: discVoter.id, secretCode: discVoter.secretCode },
  });
  const retryAfterRecover = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/ballots/submit",
    body: { voterId: discVoter.id, submissionId: "retry-after-fail", votes: raceVotes },
  });
  const rowsAfterRecover = await prisma.vote.count({ where: { voterId: discVoter.id } });
  const confirmAfterRecover = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/ballots/confirm",
    body: { voterId: discVoter.id, submissionId: "retry-after-fail" },
  });

  // 4. Partial ballot rejection test (missing 1 position)
  const partialVoter = failSeed.voters[3];
  const partialRes = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/ballots/submit",
    body: { voterId: partialVoter.id, submissionId: "partial-1", votes: raceVotes.slice(0, 2) },
  });
  const partialRows = await prisma.vote.count({ where: { voterId: partialVoter.id } });

  // 5. Audit logging failure does not lose committed vote
  const auditFailVoter = failSeed.voters[4];
  const origAuditPush = memClient.auditLog.push;
  memClient.auditLog.push = function () {
    throw new Error("Simulated audit log write failure");
  };
  const auditFailRes = await httpRequest(agent, port, {
    method: "POST",
    path: "/api/ballots/submit",
    body: { voterId: auditFailVoter.id, submissionId: "audit-fail-1", votes: raceVotes },
  });
  await new Promise((r) => setTimeout(r, 600));
  memClient.auditLog.push = origAuditPush;
  const auditFailVoteRows = await prisma.vote.count({ where: { voterId: auditFailVoter.id } });

  report.failureRecovery = {
    concurrentDoubleClick: {
      attempts: 10,
      accepted201: raceAccepted,
      statuses: raceResults.map((r) => r.status),
      committedRows: raceDbRows,
      passed: raceAccepted === 1 && raceDbRows === POSITIONS.length,
    },
    concurrentIdempotentRetry: {
      attempts: 5,
      statuses: idempResults.map((r) => r.status),
      committedRows: idempDbRows,
      passed: idempDbRows === POSITIONS.length && idempResults.every((r) => r.status === 200 || r.status === 201),
    },
    simulatedDbDisconnectRollback: {
      failureStatus: failedWriteRes.status,
      rowsCommittedDuringFailure: rowsDuringFailure,
      confirmStatusDuringFailure: JSON.parse(confirmDuringFailure.body || "{}").confirmationStatus,
      retryAfterRecoverStatus: retryAfterRecover.status,
      rowsAfterRecover,
      confirmStatusAfterRecover: JSON.parse(confirmAfterRecover.body || "{}").confirmationStatus,
      passed: failedWriteRes.status >= 500 && rowsDuringFailure === 0 && retryAfterRecover.status === 201 && rowsAfterRecover === POSITIONS.length,
    },
    partialBallotRejection: {
      status: partialRes.status,
      committedRows: partialRows,
      passed: partialRes.status === 400 && partialRows === 0,
    },
    auditFailureIsolation: {
      voteSubmitStatus: auditFailRes.status,
      committedRows: auditFailVoteRows,
      passed: auditFailRes.status === 201 && auditFailVoteRows === POSITIONS.length,
    },
  };
  console.log("Failure & Recovery:", JSON.stringify(report.failureRecovery, null, 2));

  // Ignore unused warning
  void adminToken;

  const outDir = path.resolve("tests/load");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "latest-results.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`Saved full results to ${outPath}`);
} finally {
  agent.destroy();
  server.close();
}
