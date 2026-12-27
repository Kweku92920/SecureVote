import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";

// ─── Config & Strict Safety Guardrails (NEVER prints DATABASE_URL or creds) ──
const STAGING_DB = "securevote_fullscale_staging";
const PHASE = process.argv.find((a) => a.startsWith("--phase="))?.split("=")[1] || "setup";
const WAVE_CONCURRENCY = Math.max(10, Number(process.env.WAVE_CONCURRENCY) || 125);
const WAVE_LIMIT = Math.max(0, Number(process.env.WAVE_LIMIT) || 0); // 0 = all remaining
const REQUEST_TIMEOUT_MS = Math.max(10_000, Number(process.env.REQUEST_TIMEOUT_MS) || 35_000);
const ABORT_RSS_MB = Math.max(1024, Number(process.env.ABORT_RSS_MB) || 2800);
const POSITIONS = ["President", "Vice President", "Secretary General"];
const CANDIDATES_PER_POSITION = 3; // Mirrors 3-position ballot write size; 3 choices/pos for tally reconciliation

const STATE_PATH = "/tmp/fullscale-state.json";
const METRICS_PATH = "/tmp/fullscale-metrics.json";

const round2 = (n) => Number((Number.isFinite(n) ? n : 0).toFixed(2));
const percentile = (sorted, p) => {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round2(sorted[idx]);
};
const statsOf = (arr) => {
  if (!arr.length) return { count: 0, min: 0, avg: 0, p50: 0, p90: 0, p95: 0, p99: 0, max: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const sum = s.reduce((acc, v) => acc + v, 0);
  return {
    count: s.length,
    min: round2(s[0]),
    avg: round2(sum / s.length),
    p50: percentile(s, 50),
    p90: percentile(s, 90),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: round2(s[s.length - 1]),
  };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const loadJson = (p, fallback) => {
  try {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    // ignore corrupt/missing
  }
  return fallback;
};
const saveJson = (p, data) => fs.writeFileSync(p, JSON.stringify(data));

const loadDatabaseUrlSafely = () => {
  if (process.env.DATABASE_URL?.trim()) {
    return { dbUrl: process.env.DATABASE_URL.trim(), prodDbEnv: process.env.MONGODB_DB?.trim() || "" };
  }
  const pids = execSync('pgrep -f "backend/src/server.js"').toString().trim().split(/\s+/).filter(Boolean);
  for (const pid of pids) {
    try {
      const raw = fs.readFileSync(`/proc/${pid}/environ`, "utf8");
      let dbUrl = "";
      let prodDbEnv = "";
      for (const entry of raw.split("\0")) {
        if (entry.startsWith("DATABASE_URL=")) dbUrl = entry.slice("DATABASE_URL=".length).trim();
        if (entry.startsWith("MONGODB_DB=")) prodDbEnv = entry.slice("MONGODB_DB=".length).trim();
      }
      if (dbUrl) return { dbUrl, prodDbEnv };
    } catch {
      // skip unreadable pid
    }
  }
  throw new Error("DATABASE_URL not found in environment or live server process.");
};

const { dbUrl, prodDbEnv } = loadDatabaseUrlSafely();
const uriDbMatch = dbUrl.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
const prodDbName = prodDbEnv || (uriDbMatch?.[1] ? decodeURIComponent(uriDbMatch[1]).trim() : "securevote");

if (!prodDbName || prodDbName.toLowerCase() === STAGING_DB.toLowerCase()) {
  throw new Error("SAFETY ABORT: Staging DB name matches production DB name!");
}

// Configure isolated staging runtime — NEVER touch production DB, port 3000, or real SMS.
process.env.VERCEL = "1";
process.env.NODE_ENV = "production";
process.env.DATABASE_URL = dbUrl;
process.env.MONGODB_DB = STAGING_DB;
delete process.env.ARKESEL_API_KEY;
delete process.env.ARKESEL_WEBHOOK_SECRET;
delete process.env.SMS_WEBHOOK_URL;
delete process.env.SMS_WEBHOOK_API_KEY;
delete process.env.ADMIN_USERNAME;
delete process.env.ADMIN_PASSWORD;

// Use exact backend pool settings (or override for small-pool saturation test)
const maxPoolSize = Math.max(2, Number(process.env.MONGO_MAX_POOL_SIZE) || 50);
const minPoolSize = Math.min(maxPoolSize, Math.max(0, Number(process.env.MONGO_MIN_POOL_SIZE) || 5));
const waitQueueTimeoutMS = Math.max(500, Number(process.env.MONGO_WAIT_QUEUE_TIMEOUT_MS) || 10_000);

const mongoStats = {
  commandsStarted: 0,
  commandsSucceeded: 0,
  commandsFailed: 0,
  commandLatenciesMs: [],
  failedCommands: {},
  poolCheckOuts: 0,
  poolCheckOutFailures: 0,
  poolCheckOutWaitMs: [],
  poolActive: 0,
  poolPeakActive: 0,
  poolCreatedConnections: 0,
  poolClosedConnections: 0,
  poolWaitQueuePeak: 0,
  poolWaiting: 0,
  commandByName: {},
  txCommitLatenciesMs: [],
  transientErrors: 0,
};

const checkoutStarts = new Map();
let checkoutSeq = 0;

const resetMongoStats = () => {
  mongoStats.commandsStarted = 0;
  mongoStats.commandsSucceeded = 0;
  mongoStats.commandsFailed = 0;
  mongoStats.commandLatenciesMs = [];
  mongoStats.failedCommands = {};
  mongoStats.poolCheckOuts = 0;
  mongoStats.poolCheckOutFailures = 0;
  mongoStats.poolCheckOutWaitMs = [];
  mongoStats.poolPeakActive = mongoStats.poolActive;
  mongoStats.poolWaitQueuePeak = mongoStats.poolWaiting;
  mongoStats.commandByName = {};
  mongoStats.txCommitLatenciesMs = [];
  mongoStats.transientErrors = 0;
};

const instrumentedClient = new MongoClient(dbUrl, {
  maxPoolSize,
  minPoolSize,
  maxIdleTimeMS: 60_000,
  waitQueueTimeoutMS,
  serverSelectionTimeoutMS: 8_000,
  connectTimeoutMS: 8_000,
  retryWrites: true,
  retryReads: true,
  monitorCommands: true,
});

instrumentedClient.on("connectionCreated", () => { mongoStats.poolCreatedConnections += 1; });
instrumentedClient.on("connectionClosed", () => { mongoStats.poolClosedConnections += 1; });
instrumentedClient.on("connectionCheckOutStarted", () => {
  mongoStats.poolWaiting += 1;
  if (mongoStats.poolWaiting > mongoStats.poolWaitQueuePeak) mongoStats.poolWaitQueuePeak = mongoStats.poolWaiting;
  checkoutStarts.set(++checkoutSeq, performance.now());
  if (checkoutStarts.size > 10_000) {
    const oldest = checkoutStarts.keys().next().value;
    checkoutStarts.delete(oldest);
  }
});
instrumentedClient.on("connectionCheckedOut", () => {
  mongoStats.poolWaiting = Math.max(0, mongoStats.poolWaiting - 1);
  mongoStats.poolCheckOuts += 1;
  mongoStats.poolActive += 1;
  if (mongoStats.poolActive > mongoStats.poolPeakActive) mongoStats.poolPeakActive = mongoStats.poolActive;
  const oldest = checkoutStarts.keys().next().value;
  if (oldest !== undefined) {
    const wait = performance.now() - checkoutStarts.get(oldest);
    checkoutStarts.delete(oldest);
    if (mongoStats.poolCheckOutWaitMs.length < 20_000) mongoStats.poolCheckOutWaitMs.push(wait);
  }
});
instrumentedClient.on("connectionCheckOutFailed", () => {
  mongoStats.poolWaiting = Math.max(0, mongoStats.poolWaiting - 1);
  mongoStats.poolCheckOutFailures += 1;
  const oldest = checkoutStarts.keys().next().value;
  if (oldest !== undefined) checkoutStarts.delete(oldest);
});
instrumentedClient.on("connectionCheckedIn", () => {
  mongoStats.poolActive = Math.max(0, mongoStats.poolActive - 1);
});
instrumentedClient.on("commandStarted", (ev) => {
  mongoStats.commandsStarted += 1;
  mongoStats.commandByName[ev.commandName] = (mongoStats.commandByName[ev.commandName] || 0) + 1;
});
instrumentedClient.on("commandSucceeded", (ev) => {
  mongoStats.commandsSucceeded += 1;
  if (mongoStats.commandLatenciesMs.length < 60_000) mongoStats.commandLatenciesMs.push(ev.duration);
  if (ev.commandName === "commitTransaction" && mongoStats.txCommitLatenciesMs.length < 30_000) {
    mongoStats.txCommitLatenciesMs.push(ev.duration);
  }
});
instrumentedClient.on("commandFailed", (ev) => {
  mongoStats.commandsFailed += 1;
  const code = ev.failure?.code || ev.failure?.codeName || ev.failure?.name || "ERR";
  const k = `${ev.commandName}:${code}`;
  mongoStats.failedCommands[k] = (mongoStats.failedCommands[k] || 0) + 1;
  if (/WriteConflict|TransientTransactionError|UnknownTransactionCommitResult/i.test(String(ev.failure?.message || code))) {
    mongoStats.transientErrors += 1;
  }
});

const getProdCounts = async () => {
  const prodDb = instrumentedClient.db(prodDbName);
  const count = (c, f = {}) => prodDb.collection(c).countDocuments(f);
  const [
    votersTotal, votersVerified, votersPending, votersHasVoted, votersAccessRevoked,
    elections, positions, candidates, votes, admins, roles, authorizedDevices, auditLogs, smsDeliveryLogs,
  ] = await Promise.all([
    count("Voter"),
    count("Voter", { status: "Verified" }),
    count("Voter", { status: "Pending" }),
    count("Voter", { hasVoted: true }),
    count("Voter", { accessRevoked: true }),
    count("Election"),
    count("Position"),
    count("Candidate"),
    count("Vote"),
    count("Admin"),
    count("Role"),
    count("AuthorizedDevice"),
    count("AuditLog"),
    count("SmsDeliveryLog"),
  ]);
  const settings = await prodDb.collection("Setting").findOne({ singleton: "system" });
  return {
    votersTotal,
    votersVerified,
    votersPending,
    votersHasVoted,
    votersAccessRevoked,
    elections,
    positions,
    candidates,
    votes,
    admins,
    roles,
    authorizedDevices,
    auditLogs,
    smsDeliveryLogs,
    settingsSnapshot: settings ? {
      auditLogging: Boolean(settings.auditLogging),
      voteConfirmation: Boolean(settings.voteConfirmation),
      ballotSessionMinutes: settings.ballotSessionMinutes || 15,
      deviceRestrictionEnabled: Boolean(settings.deviceRestrictionEnabled),
    } : { auditLogging: true, voteConfirmation: true, ballotSessionMinutes: 15, deviceRestrictionEnabled: false },
  };
};

const dropAllStagingCollections = async (db) => {
  if (db.databaseName !== STAGING_DB) throw new Error("SAFETY ABORT: refusing to drop non-staging DB");
  const cols = await db.listCollections().toArray();
  let dropped = 0;
  for (const col of cols) {
    if (col.name.startsWith("system.")) continue;
    await db.collection(col.name).drop().catch(() => {});
    dropped += 1;
  }
  const remaining = (await db.listCollections().toArray()).filter((c) => !c.name.startsWith("system."));
  let remainingDocs = 0;
  for (const col of remaining) remainingDocs += await db.collection(col.name).countDocuments();
  return { dropped, remainingCols: remaining.length, remainingDocs };
};

// Connect & isolate
await instrumentedClient.connect();
const stagingDb = instrumentedClient.db(STAGING_DB);
if (stagingDb.databaseName !== STAGING_DB || prodDbName === STAGING_DB) {
  await instrumentedClient.close();
  throw new Error("SAFETY ABORT: Database isolation check failed!");
}

globalThis.__securevoteMongo = {
  clientPromise: Promise.resolve(instrumentedClient),
  dbName: STAGING_DB,
  indexesReady: false,
  transactionsSupported: null,
  uri: dbUrl,
};

const { app } = await import("../../backend/src/server.js");
const { prisma, hasExternalDatabaseUrl } = await import("../../backend/src/prisma.js");
const { cacheDelByPrefix } = await import("../../backend/src/cacheService.js");
const { getQueueStats } = await import("../../backend/src/jobQueue.js");

if (!hasExternalDatabaseUrl()) throw new Error("SAFETY ABORT: External MongoDB URL not active!");

const agent = new http.Agent({ keepAlive: true, keepAliveMsecs: 15_000, maxSockets: 6000, maxFreeSockets: 512 });

const httpReq = (baseUrl, method, urlPath, { body, headers = {}, token, cookie, timeoutMs = REQUEST_TIMEOUT_MS, abortAfterMs = 0 } = {}) =>
  new Promise((resolve) => {
    const start = performance.now();
    const u = new URL(urlPath, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : null;
    let settled = false;
    let timer = null;
    let abortTimer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (abortTimer) clearTimeout(abortTimer);
      resolve({ ...result, latencyMs: performance.now() - start });
    };

    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        agent,
        headers: {
          "X-Requested-With": "SecureVote",
          ...(payload !== null ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch {}
          finish({ status: res.statusCode || 0, headers: res.headers, json, text, error: null });
        });
        res.on("error", (err) => finish({ status: 0, headers: {}, json: null, text: "", error: err.code || err.message || "RES_ERR" }));
      }
    );

    timer = setTimeout(() => {
      req.destroy(new Error("CLIENT_TIMEOUT"));
      finish({ status: 0, headers: {}, json: null, text: "", error: "CLIENT_TIMEOUT" });
    }, timeoutMs);

    if (abortAfterMs > 0) {
      abortTimer = setTimeout(() => {
        req.destroy(new Error("SIMULATED_ABORT"));
        finish({ status: 0, headers: {}, json: null, text: "", error: "SIMULATED_ABORT" });
      }, abortAfterMs);
    }

    req.on("error", (err) => finish({ status: 0, headers: {}, json: null, text: "", error: err.code || err.message || "NET_ERR" }));
    if (payload !== null) req.write(payload);
    req.end();
  });

const startServer = async () => {
  const srv = http.createServer(app);
  srv.maxConnections = 15_000;
  srv.keepAliveTimeout = 65_000;
  srv.headersTimeout = 66_000;
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  return { server: srv, baseUrl: `http://127.0.0.1:${port}` };
};

const snapshotMetrics = (name, runFn) =>
  (async () => {
    resetMongoStats();
    const eld = monitorEventLoopDelay({ resolution: 20 });
    eld.enable();
    const cpuStart = process.cpuUsage();
    const wallStart = performance.now();
    const memStart = process.memoryUsage();
    const qStart = getQueueStats ? getQueueStats() : null;

    const result = await runFn();

    const wallMs = performance.now() - wallStart;
    const cpuDiff = process.cpuUsage(cpuStart);
    const cpuPct = round2(((cpuDiff.user + cpuDiff.system) / 1000 / Math.max(1, wallMs)) * 100);
    eld.disable();
    const memEnd = process.memoryUsage();
    const qEnd = getQueueStats ? getQueueStats() : null;

    if (memEnd.rss / 1024 / 1024 > ABORT_RSS_MB) {
      throw new Error(`ABORT THRESHOLD EXCEEDED: RSS ${round2(memEnd.rss / 1024 / 1024)} MB > ${ABORT_RSS_MB} MB`);
    }

    return {
      name,
      durationMs: round2(wallMs),
      durationSec: round2(wallMs / 1000),
      ...result,
      server: {
        cpuPctSingleCoreEquiv: cpuPct,
        cpuPctOf4Cores: round2(cpuPct / Math.max(1, os.cpus().length)),
        rssStartMB: round2(memStart.rss / 1024 / 1024),
        rssEndMB: round2(memEnd.rss / 1024 / 1024),
        heapUsedEndMB: round2(memEnd.heapUsed / 1024 / 1024),
        eldP50Ms: round2(eld.percentile(50) / 1e6),
        eldP99Ms: round2(eld.percentile(99) / 1e6),
        eldMaxMs: round2(eld.max / 1e6),
        queueStart: qStart,
        queueEnd: qEnd,
      },
      mongo: {
        poolConfig: { maxPoolSize, minPoolSize, waitQueueTimeoutMS },
        commandsStarted: mongoStats.commandsStarted,
        commandsSucceeded: mongoStats.commandsSucceeded,
        commandsFailed: mongoStats.commandsFailed,
        failedCommands: { ...mongoStats.failedCommands },
        transientErrors: mongoStats.transientErrors,
        cmdLatency: statsOf(mongoStats.commandLatenciesMs),
        txCommitLatency: statsOf(mongoStats.txCommitLatenciesMs),
        poolCheckOuts: mongoStats.poolCheckOuts,
        poolCheckOutFailures: mongoStats.poolCheckOutFailures,
        poolCheckOutWait: statsOf(mongoStats.poolCheckOutWaitMs),
        poolPeakActive: mongoStats.poolPeakActive,
        poolWaitQueuePeak: mongoStats.poolWaitQueuePeak,
        poolCreatedConnections: mongoStats.poolCreatedConnections,
        poolClosedConnections: mongoStats.poolClosedConnections,
        commandByName: { ...mongoStats.commandByName },
      },
    };
  })();

// Run a full multi-step voter workflow against the HTTP server
const runFullVoterWorkflow = async (baseUrl, voter, positionIds, candidatesByPos, { syncSubmitBarrier = null, thinkMs = 0 } = {}) => {
  const stepLatencies = {};
  const statusCodes = {};
  const errors = [];
  let totalReqs = 0;
  let okReqs = 0;
  let failReqs = 0;
  let http4xx = 0;
  let http5xx = 0;
  let timeouts = 0;
  const reqLatencies = [];

  const record = (step, res) => {
    totalReqs += 1;
    stepLatencies[step] = round2(res.latencyMs);
    reqLatencies.push(res.latencyMs);
    const code = res.status || res.error || "ERR";
    statusCodes[code] = (statusCodes[code] || 0) + 1;
    if (res.status >= 200 && res.status < 300) {
      okReqs += 1;
      return true;
    }
    failReqs += 1;
    if (res.status >= 400 && res.status < 500) http4xx += 1;
    else if (res.status >= 500) http5xx += 1;
    else timeouts += 1;
    errors.push(`${step}:${code}`);
    return false;
  };

  // 1. Access voter portal
  const portalRes = await httpReq(baseUrl, "GET", "/login/voter");
  record("portal", portalRes);
  if (thinkMs) await sleep(Math.random() * thinkMs);

  // 2. Check device access status
  const statusRes = await httpReq(baseUrl, "GET", "/api/voter-access/status");
  record("accessStatus", statusRes);

  // 3. Authenticate with unique secret code
  const authRes = await httpReq(baseUrl, "POST", "/api/auth/voter", {
    body: { secretCode: voter.secretCode },
  });
  const authOk = record("auth", authRes);
  if (!authOk) {
    return { voterId: voter.id, committed: false, totalReqs, okReqs, failReqs, http4xx, http5xx, timeouts, reqLatencies, stepLatencies, statusCodes, errors, failedStep: "auth", failedStatus: authRes.status || authRes.error };
  }
  if (thinkMs) await sleep(Math.random() * thinkMs);

  // 4. Load active election, positions, and candidates
  const posRes = await httpReq(baseUrl, "GET", `/api/positions/active?voterId=${encodeURIComponent(voter.id)}`);
  const posOk = record("positions", posRes);
  if (!posOk || !Array.isArray(posRes.json) || posRes.json.length !== positionIds.length) {
    return { voterId: voter.id, committed: false, totalReqs, okReqs, failReqs, http4xx, http5xx, timeouts, reqLatencies, stepLatencies, statusCodes, errors, failedStep: "positions", failedStatus: posRes.status || posRes.error };
  }

  // 5. Randomized candidate selection across every required ballot position
  const votes = positionIds.map((pid) => {
    const cands = candidatesByPos[pid];
    const picked = cands[Math.floor(Math.random() * cands.length)];
    return { positionId: pid, candidateId: picked.id };
  });

  if (thinkMs) await sleep(Math.random() * thinkMs);

  // Synchronized barrier so high-concurrency tiers truly hammer ballot submission simultaneously!
  if (syncSubmitBarrier) await syncSubmitBarrier();

  // 6 & 7. Submit complete ballot atomically
  const submissionId = voter.submissionId || `fs_${voter.idx}_${randomUUID().slice(0, 8)}`;
  const submitRes = await httpReq(baseUrl, "POST", "/api/ballots/submit", {
    body: {
      voterId: voter.id,
      submissionId,
      votes,
      revokeAfterSubmit: true,
    },
  });
  const submitOk = record("submit", submitRes);
  const recorded = submitOk && submitRes.json?.confirmationStatus === "recorded";

  return {
    voterId: voter.id,
    idx: voter.idx,
    submissionId,
    committed: Boolean(recorded),
    idempotent: Boolean(submitRes.json?.alreadyRecorded),
    votes: recorded ? votes : null,
    totalReqs,
    okReqs,
    failReqs,
    http4xx,
    http5xx,
    timeouts,
    reqLatencies,
    stepLatencies,
    statusCodes,
    errors,
    failedStep: recorded ? null : "submit",
    failedStatus: recorded ? null : (submitRes.status || submitRes.error),
    submitLatencyMs: stepLatencies.submit || 0,
  };
};

const runCohort = async (baseUrl, cohortName, voters, state, { concurrency = voters.length, syncSubmit = false, thinkMs = 0 } = {}) =>
  snapshotMetrics(cohortName, async () => {
    const t0 = performance.now();
    let totalReqs = 0;
    let okReqs = 0;
    let failReqs = 0;
    let http4xx = 0;
    let http5xx = 0;
    let timeouts = 0;
    let committedBallots = 0;
    let failedBallots = 0;
    const allReqLatencies = [];
    const submitLatencies = [];
    const authLatencies = [];
    const posLatencies = [];
    const statusCodes = {};
    const failedVoterIdx = [];
    const failedReasons = {};

    // Barrier helper for true simultaneous submit bursts
    let barrierArrived = 0;
    let barrierRelease;
    const barrierPromise = syncSubmit
      ? new Promise((resolve) => { barrierRelease = resolve; })
      : null;
    const makeBarrier = (expected) =>
      syncSubmit
        ? async () => {
            barrierArrived += 1;
            if (barrierArrived >= expected) barrierRelease();
            else {
              // Release anyway after 15s if any earlier step failed/timed out
              await Promise.race([barrierPromise, sleep(15_000)]);
            }
          }
        : null;

    // Track expected count for barrier
    const expectedBurst = Math.min(concurrency, voters.length);
    const barrierFn = makeBarrier(expectedBurst);

    let cursor = 0;
    const runWorker = async () => {
      while (cursor < voters.length) {
        const idx = cursor++;
        const v = voters[idx];
        const res = await runFullVoterWorkflow(
          baseUrl,
          v,
          state.positionIds,
          state.candidatesByPos,
          { syncSubmitBarrier: syncSubmit && voters.length <= concurrency ? barrierFn : null, thinkMs }
        );
        totalReqs += res.totalReqs;
        okReqs += res.okReqs;
        failReqs += res.failReqs;
        http4xx += res.http4xx;
        http5xx += res.http5xx;
        timeouts += res.timeouts;
        for (const l of res.reqLatencies) allReqLatencies.push(l);
        if (res.stepLatencies.submit !== undefined) submitLatencies.push(res.stepLatencies.submit);
        if (res.stepLatencies.auth !== undefined) authLatencies.push(res.stepLatencies.auth);
        if (res.stepLatencies.positions !== undefined) posLatencies.push(res.stepLatencies.positions);
        for (const [k, c] of Object.entries(res.statusCodes)) statusCodes[k] = (statusCodes[k] || 0) + c;

        if (res.committed) {
          committedBallots += 1;
          v.committed = true;
          v.submissionId = res.submissionId;
          v.choices = res.votes;
        } else {
          failedBallots += 1;
          failedVoterIdx.push(v.idx);
          const reason = `${res.failedStep}:${res.failedStatus}`;
          failedReasons[reason] = (failedReasons[reason] || 0) + 1;
        }
      }
    };

    const workerCount = Math.min(concurrency, voters.length);
    const workers = Array.from({ length: workerCount }, () => runWorker());
    await Promise.all(workers);

    const elapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
    return {
      concurrency: workerCount,
      votersAttempted: voters.length,
      committedBallots,
      failedBallots,
      ballotSuccessPct: round2((committedBallots / Math.max(1, voters.length)) * 100),
      ballotFailPct: round2((failedBallots / Math.max(1, voters.length)) * 100),
      totalReqs,
      okReqs,
      failReqs,
      http4xx,
      http5xx,
      timeouts,
      reqSuccessPct: round2((okReqs / Math.max(1, totalReqs)) * 100),
      rps: round2(totalReqs / elapsedSec),
      ballotsPerMin: round2((committedBallots / elapsedSec) * 60),
      statusCodes,
      failedReasons,
      failedCount: failedVoterIdx.length,
      reqLatency: statsOf(allReqLatencies),
      authLatency: statsOf(authLatencies),
      posLatency: statsOf(posLatencies),
      submitLatency: statsOf(submitLatencies),
    };
  });

const warmupCache = async (baseUrl, sampleVoter) => {
  await httpReq(baseUrl, "GET", "/api/health");
  await httpReq(baseUrl, "GET", "/login/voter");
  await httpReq(baseUrl, "GET", "/api/voter-access/status");
  if (sampleVoter) {
    await httpReq(baseUrl, "GET", `/api/positions/active?voterId=${encodeURIComponent(sampleVoter.id)}`);
  }
};

const { server, baseUrl } = await startServer();

try {
  // ─── PHASE: SETUP ──────────────────────────────────────────────────────────
  if (PHASE === "setup") {
    const prodBaseline = await getProdCounts();
    console.log("Production baseline (read-only):", JSON.stringify(prodBaseline));

    const targetVoterCount = prodBaseline.votersTotal;
    if (targetVoterCount <= 0) throw new Error("No registered voters found in production DB!");

    // Drop any previous staging collections completely and verify isolation
    await dropAllStagingCollections(stagingDb);
    globalThis.__securevoteMongo.indexesReady = false;

    const pingStart = performance.now();
    await stagingDb.command({ ping: 1 });
    const pingRttMs = round2(performance.now() - pingStart);
    const build = await instrumentedClient.db().admin().buildInfo().catch(() => null);
    const hello = await instrumentedClient.db().admin().command({ hello: 1 }).catch(() => null);

    // Ensure backend indexes exist on staging DB
    await prisma.setting.upsert({
      where: { singleton: "system" },
      update: {
        auditLogging: prodBaseline.settingsSnapshot.auditLogging,
        voteConfirmation: prodBaseline.settingsSnapshot.voteConfirmation,
        ballotSessionMinutes: prodBaseline.settingsSnapshot.ballotSessionMinutes,
        deviceRestrictionEnabled: false, // baseline full-scale voting (security phase tests true/false separately)
      },
      create: {
        singleton: "system",
        auditLogging: prodBaseline.settingsSnapshot.auditLogging,
        voteConfirmation: prodBaseline.settingsSnapshot.voteConfirmation,
        ballotSessionMinutes: prodBaseline.settingsSnapshot.ballotSessionMinutes,
        deviceRestrictionEnabled: false,
      },
    });

    // Seed Staging Super Admin + Delegated Admin
    await prisma.admin.create({
      data: {
        name: "Staging Super Admin",
        username: "fs_superadmin",
        password: "$2b$10$syntheticplaceholderhashforloadtestonly1234567890", // unused directly; we setup via API below
        role: "Super Admin",
      },
    }).catch(() => {});
    // Actually create properly via setup endpoint after clearing Admin
    await stagingDb.collection("Admin").deleteMany({});
    const setupRes = await httpReq(baseUrl, "POST", "/api/auth/admin/setup", {
      body: { name: "Staging Super Admin", username: "fs_superadmin", password: "StagingPassword!2026" },
    });
    if (setupRes.status !== 201) throw new Error(`Admin setup failed: ${setupRes.status}`);
    const adminToken = setupRes.json.token;

    // Seed 1 synthetic active election, 3 positions, 3 candidates per position (9 total)
    const election = await prisma.election.create({
      data: {
        title: "Full-Scale Load Test Election",
        description: "Synthetic isolated staging election matching exact production voter count.",
        status: "active",
        candidates: [],
      },
    });

    const positionIds = [];
    const candidatesByPos = {};
    for (let i = 0; i < POSITIONS.length; i += 1) {
      const title = POSITIONS[i];
      await prisma.position.create({
        data: { electionId: election.id, title, description: `Synthetic ${title}`, order: i },
      });
      const pid = `${election.id}:${title}`;
      positionIds.push(pid);
      candidatesByPos[pid] = [];
      for (let c = 0; c < CANDIDATES_PER_POSITION; c += 1) {
        const cand = await prisma.candidate.create({
          data: {
            electionId: election.id,
            name: `Synth ${title} Cand ${c + 1}`,
            position: title,
            party: `Party ${String.fromCharCode(65 + c)}`,
            photoUrl: "",
          },
        });
        candidatesByPos[pid].push({ id: cand.id, name: cand.name });
      }
    }

    // Bulk-insert EXACT production registered voter count
    const voterCol = stagingDb.collection("Voter");
    const voters = [];
    const batchSize = 2000;
    const now = new Date();
    const insertStart = performance.now();

    for (let start = 0; start < targetVoterCount; start += batchSize) {
      const end = Math.min(targetVoterCount, start + batchSize);
      const docs = [];
      for (let i = start; i < end; i += 1) {
        const _id = new ObjectId();
        const code = `VOT-FS-${String(i + 1).padStart(5, "0")}`;
        const phone = `+1555${String(i + 1).padStart(7, "0")}`;
        docs.push({
          _id,
          name: `Synthetic Voter ${i + 1}`,
          phone,
          secretCode: code,
          status: "Verified",
          hasVoted: false,
          accessRevoked: false,
          createdAt: now,
          updatedAt: now,
        });
        voters.push({ idx: i, id: _id.toHexString(), secretCode: code, committed: false, submissionId: null, choices: null });
      }
      await voterCol.insertMany(docs, { ordered: false });
    }
    const seedMs = round2(performance.now() - insertStart);

    // Ensure unique indexes built cleanly
    const stagedCount = await voterCol.countDocuments();
    if (stagedCount !== targetVoterCount) throw new Error(`Seeded ${stagedCount} !== ${targetVoterCount}`);

    const state = {
      createdAt: new Date().toISOString(),
      stagingDb: STAGING_DB,
      prodDbLength: prodDbName.length,
      prodBaseline,
      targetVoterCount,
      electionId: election.id,
      positionIds,
      candidatesByPos,
      adminToken,
      mongoInfo: {
        version: build?.version || "unknown",
        isReplicaSet: Boolean(hello?.setName),
        pingRttMs,
        maxPoolSize,
        minPoolSize,
        waitQueueTimeoutMS,
      },
      hostInfo: {
        nodeVersion: process.version,
        cpus: os.cpus().length,
        totalRamMB: Math.round(os.totalmem() / 1024 / 1024),
        freeRamMB: Math.round(os.freemem() / 1024 / 1024),
      },
      seedMs,
      voters,
    };

    saveJson(STATE_PATH, state);
    saveJson(METRICS_PATH, {
      setup: {
        createdAt: state.createdAt,
        targetVoterCount,
        prodBaseline,
        mongoInfo: state.mongoInfo,
        hostInfo: state.hostInfo,
        seedMs,
        positions: POSITIONS.length,
        candidatesPerPosition: CANDIDATES_PER_POSITION,
        expectedTotalVotes: targetVoterCount * POSITIONS.length,
      },
      progressive: [],
      spikes: [],
      waves: [],
      recovery: null,
      security: null,
      reconcile: null,
    });

    console.log(JSON.stringify({
      ok: true,
      phase: "setup",
      stagingDb: STAGING_DB,
      targetVoterCount,
      seededVoters: stagedCount,
      seedMs,
      pingRttMs,
      expectedTotalVotes: targetVoterCount * POSITIONS.length,
      mongoVersion: state.mongoInfo.version,
    }, null, 2));
  }

  // ─── PHASE: PROGRESSIVE (c = 10, 25, 50, 100, 200, 500, 1000) ─────────────
  else if (PHASE === "progressive") {
    const state = loadJson(STATE_PATH, null);
    const metrics = loadJson(METRICS_PATH, null);
    if (!state || !metrics) throw new Error("Run --phase=setup first.");

    await warmupCache(baseUrl, state.voters[0]);

    const tiers = [10, 25, 50, 100, 200, 500, 1000];
    let offset = 0;

    for (const c of tiers) {
      const slice = state.voters.slice(offset, offset + c);
      offset += c;
      if (!slice.length) break;

      const tierResult = await runCohort(baseUrl, `progressive_c${c}`, slice, state, {
        concurrency: c,
        syncSubmit: c >= 25,
        thinkMs: c <= 50 ? 25 : 0,
      });
      metrics.progressive.push(tierResult);
      console.log(JSON.stringify({
        tier: tierResult.name,
        c: tierResult.concurrency,
        committed: `${tierResult.committedBallots}/${tierResult.votersAttempted}`,
        failPct: tierResult.ballotFailPct,
        http5xx: tierResult.http5xx,
        timeouts: tierResult.timeouts,
        rps: tierResult.rps,
        bpm: tierResult.ballotsPerMin,
        reqAvgMs: tierResult.reqLatency.avg,
        reqP95Ms: tierResult.reqLatency.p95,
        reqP99Ms: tierResult.reqLatency.p99,
        submitP95Ms: tierResult.submitLatency.p95,
        txCommitP95Ms: tierResult.mongo.txCommitLatency.p95,
        poolPeak: `${tierResult.mongo.poolPeakActive}/${maxPoolSize}`,
        waitPeak: tierResult.mongo.poolWaitQueuePeak,
        poolFails: tierResult.mongo.poolCheckOutFailures,
        rssMB: tierResult.server.rssEndMB,
        eldP99Ms: tierResult.server.eldP99Ms,
      }));
      saveJson(STATE_PATH, state);
      saveJson(METRICS_PATH, metrics);
      // Brief pause between tiers so queues settle
      await sleep(c >= 200 ? 2000 : 800);
    }
  }

  // ─── PHASE: SPIKES (c = 2000 and c = 5000 + recovery probes) ───────────────
  else if (PHASE === "spikes") {
    const state = loadJson(STATE_PATH, null);
    const metrics = loadJson(METRICS_PATH, null);
    if (!state || !metrics) throw new Error("Run --phase=setup first.");

    await warmupCache(baseUrl, state.voters[0]);
    const spikeTierArg = process.argv.find((a) => a.startsWith("--tier="))?.split("=")[1];
    const tiers = spikeTierArg ? [Number(spikeTierArg)] : [2000, 5000];

    for (const c of tiers) {
      // Pick fresh uncommitted voters starting after 1885
      const available = state.voters.filter((v) => !v.committed && v.idx >= 1885);
      const slice = available.slice(0, c);
      if (slice.length < c) {
        console.log(`Skipping c=${c}: only ${slice.length} uncommitted voters available.`);
        continue;
      }

      const spikeResult = await runCohort(baseUrl, `spike_c${c}`, slice, state, {
        concurrency: c,
        syncSubmit: false, // Full simultaneous end-to-end portal->auth->pos->submit spike!
        thinkMs: 0,
      });

      // Measure immediate recovery time using 10 healthy fresh voters
      const recStart = performance.now();
      const recSlice = state.voters.filter((v) => !v.committed && v.idx >= 9000).slice(0, 10);
      let recoveryResult = null;
      if (recSlice.length === 10) {
        recoveryResult = await runCohort(baseUrl, `recovery_after_c${c}`, recSlice, state, {
          concurrency: 10,
          syncSubmit: false,
        });
      }
      spikeResult.recoveryProbe = recoveryResult
        ? {
            committed: recoveryResult.committedBallots,
            voters: recoveryResult.votersAttempted,
            durationMs: round2(performance.now() - recStart),
            http5xx: recoveryResult.http5xx,
            reqP95Ms: recoveryResult.reqLatency.p95,
          }
        : null;

      metrics.spikes.push(spikeResult);
      console.log(JSON.stringify({
        tier: spikeResult.name,
        c: spikeResult.concurrency,
        committed: `${spikeResult.committedBallots}/${spikeResult.votersAttempted}`,
        failPct: spikeResult.ballotFailPct,
        http5xx: spikeResult.http5xx,
        timeouts: spikeResult.timeouts,
        rps: spikeResult.rps,
        bpm: spikeResult.ballotsPerMin,
        reqP95Ms: spikeResult.reqLatency.p95,
        reqP99Ms: spikeResult.reqLatency.p99,
        submitP95Ms: spikeResult.submitLatency.p95,
        poolPeak: `${spikeResult.mongo.poolPeakActive}/${maxPoolSize}`,
        waitPeak: spikeResult.mongo.poolWaitQueuePeak,
        poolFails: spikeResult.mongo.poolCheckOutFailures,
        rssMB: spikeResult.server.rssEndMB,
        eldP99Ms: spikeResult.server.eldP99Ms,
        recoveryProbe: spikeResult.recoveryProbe,
      }));
      saveJson(STATE_PATH, state);
      saveJson(METRICS_PATH, metrics);
      await sleep(2500);
    }
  }

  // ─── PHASE: WAVES (process ALL remaining + retry any failed voters) ────────
  else if (PHASE === "waves") {
    const state = loadJson(STATE_PATH, null);
    const metrics = loadJson(METRICS_PATH, null);
    if (!state || !metrics) throw new Error("Run --phase=setup first.");

    await warmupCache(baseUrl, state.voters[0]);

    // First verify which voters are already committed in MongoDB (truth source!)
    const votedRows = await stagingDb.collection("Voter").find({ hasVoted: true }, { projection: { _id: 1 } }).toArray();
    const votedSet = new Set(votedRows.map((r) => r._id.toHexString()));
    for (const v of state.voters) {
      if (votedSet.has(v.id)) v.committed = true;
    }

    const pending = state.voters.filter((v) => !v.committed);
    const toProcess = WAVE_LIMIT > 0 ? pending.slice(0, WAVE_LIMIT) : pending;
    console.log(`Waves phase: ${votedSet.size}/${state.targetVoterCount} already committed, ${pending.length} pending, processing ${toProcess.length} now at c=${WAVE_CONCURRENCY}.`);

    const chunkSize = 1000;
    let waveIdx = metrics.waves.length + 1;
    for (let i = 0; i < toProcess.length; i += chunkSize) {
      const chunk = toProcess.slice(i, i + chunkSize);
      const waveRes = await runCohort(baseUrl, `wave_${waveIdx}_c${WAVE_CONCURRENCY}`, chunk, state, {
        concurrency: WAVE_CONCURRENCY,
        syncSubmit: false,
        thinkMs: 0,
      });
      metrics.waves.push(waveRes);
      console.log(JSON.stringify({
        wave: waveRes.name,
        committed: `${waveRes.committedBallots}/${waveRes.votersAttempted}`,
        fail: waveRes.failedBallots,
        http5xx: waveRes.http5xx,
        timeouts: waveRes.timeouts,
        durationSec: waveRes.durationSec,
        bpm: waveRes.ballotsPerMin,
        rps: waveRes.rps,
        reqP95Ms: waveRes.reqLatency.p95,
        submitP95Ms: waveRes.submitLatency.p95,
        txCommitP95Ms: waveRes.mongo.txCommitLatency.p95,
        poolPeak: `${waveRes.mongo.poolPeakActive}/${maxPoolSize}`,
        poolFails: waveRes.mongo.poolCheckOutFailures,
        rssMB: waveRes.server.rssEndMB,
        eldP99Ms: waveRes.server.eldP99Ms,
      }));
      saveJson(STATE_PATH, state);
      saveJson(METRICS_PATH, metrics);
      waveIdx += 1;
    }
    const doneNow = state.voters.filter((v) => v.committed).length;
    console.log(`Waves checkpoint: ${doneNow}/${state.targetVoterCount} committed.`);
  }

  // ─── PHASE: RECOVERY (isolated mini-election for failure & retry tests) ───
  else if (PHASE === "recovery") {
    const metrics = loadJson(METRICS_PATH, {});
    const results = {};

    // Isolated draft->active mini-election? Wait: getActivePositions returns ALL active elections!
    // So we use our OWN dedicated small election while temporarily setting main election to "paused" ONLY in staging, OR simpler: run recovery AFTER reconcile inside staging using a fresh mini-election!
    const state = loadJson(STATE_PATH, null);
    if (!state) throw new Error("Run --phase=setup first.");
    const mainPosIds = state.positionIds;
    const candsByPos = state.candidatesByPos;

    // Create 6 extra synthetic voters strictly for recovery testing, tracked by recoveryVoterIds so reconcile separates them cleanly
    const recVoters = [];
    for (let i = 0; i < 6; i += 1) {
      const code = `VOT-REC-${String(i + 1).padStart(4, "0")}`;
      const v = await prisma.voter.create({
        data: { name: `Recovery Voter ${i + 1}`, phone: `+1555999000${i}`, secretCode: code, status: "Verified" },
      });
      recVoters.push(v);
    }

    const pickVotes = () => mainPosIds.map((pid) => ({ positionId: pid, candidateId: candsByPos[pid][0].id }));

    // 1. Double-click concurrent submit (5x identical voterId + submissionId)
    const v1 = recVoters[0];
    const sub1 = `rec_dbl_${randomUUID().slice(0, 8)}`;
    const votes1 = pickVotes();
    const dblRes = await Promise.all(
      Array.from({ length: 5 }, () =>
        httpReq(baseUrl, "POST", "/api/ballots/submit", { body: { voterId: v1.id, submissionId: sub1, votes: votes1 } })
      )
    );
    const v1VoteCount = await stagingDb.collection("Vote").countDocuments({ voterId: String(v1.id) });
    results.doubleClickSameSubmissionId = {
      statuses: dblRes.map((x) => x.status),
      voteRowsInDb: v1VoteCount,
      passed: v1VoteCount === POSITIONS.length && dblRes.filter((x) => x.status === 201 || x.status === 200).length >= 1 && dblRes.every((x) => [200, 201, 409].includes(x.status)),
    };

    // 2. Conflicting concurrent submit (5x same voterId, DIFFERENT submissionIds)
    const v2 = recVoters[1];
    const votes2 = pickVotes();
    const conflictRes = await Promise.all(
      Array.from({ length: 5 }, (_, k) =>
        httpReq(baseUrl, "POST", "/api/ballots/submit", { body: { voterId: v2.id, submissionId: `rec_conf_${k}_${randomUUID().slice(0, 6)}`, votes: votes2 } })
      )
    );
    const v2VoteCount = await stagingDb.collection("Vote").countDocuments({ voterId: String(v2.id) });
    results.conflictingSubmissionIds = {
      statuses: conflictRes.map((x) => x.status),
      committed201: conflictRes.filter((x) => x.status === 201).length,
      rejected409: conflictRes.filter((x) => x.status === 409).length,
      voteRowsInDb: v2VoteCount,
      passed: v2VoteCount === POSITIONS.length && conflictRes.filter((x) => x.status === 201).length === 1,
    };

    // 3. Timeout / retry simulation with POST /api/ballots/confirm
    const v3 = recVoters[2];
    const sub3 = `rec_retry_${randomUUID().slice(0, 8)}`;
    const votes3 = pickVotes();
    const beforeConfirm = await httpReq(baseUrl, "POST", "/api/ballots/confirm", { body: { voterId: v3.id, submissionId: sub3, secretCode: v3.secretCode } });
    const firstSubmit = await httpReq(baseUrl, "POST", "/api/ballots/submit", { body: { voterId: v3.id, submissionId: sub3, votes: votes3 } });
    const retrySubmit = await httpReq(baseUrl, "POST", "/api/ballots/submit", { body: { voterId: v3.id, submissionId: sub3, votes: votes3 } });
    const afterConfirm = await httpReq(baseUrl, "POST", "/api/ballots/confirm", { body: { voterId: v3.id, submissionId: sub3 } });
    const v3VoteCount = await stagingDb.collection("Vote").countDocuments({ voterId: String(v3.id) });
    results.retryAfterTimeout = {
      confirmBefore: beforeConfirm.json?.confirmationStatus,
      firstStatus: firstSubmit.status,
      retryStatus: retrySubmit.status,
      retryAlreadyRecorded: Boolean(retrySubmit.json?.alreadyRecorded),
      confirmAfter: afterConfirm.json?.confirmationStatus,
      voteRowsInDb: v3VoteCount,
      passed: beforeConfirm.json?.confirmationStatus === "not_recorded" && firstSubmit.status === 201 && retrySubmit.status === 200 && Boolean(retrySubmit.json?.alreadyRecorded) && afterConfirm.json?.confirmationStatus === "recorded" && v3VoteCount === POSITIONS.length,
    };

    // 4. Aborted socket mid-submit + confirm check
    const v4 = recVoters[3];
    const sub4 = `rec_abort_${randomUUID().slice(0, 8)}`;
    const aborted = await httpReq(baseUrl, "POST", "/api/ballots/submit", {
      body: { voterId: v4.id, submissionId: sub4, votes: pickVotes() },
      abortAfterMs: 30,
    });
    await sleep(1500);
    const confirmAborted = await httpReq(baseUrl, "POST", "/api/ballots/confirm", { body: { voterId: v4.id, submissionId: sub4, secretCode: v4.secretCode } });
    let retryAfterAbortStatus = null;
    if (confirmAborted.json?.confirmationStatus === "not_recorded") {
      const r = await httpReq(baseUrl, "POST", "/api/ballots/submit", { body: { voterId: v4.id, submissionId: sub4, votes: pickVotes() } });
      retryAfterAbortStatus = r.status;
    }
    const v4VoteCount = await stagingDb.collection("Vote").countDocuments({ voterId: String(v4.id) });
    results.networkAbortAndRecover = {
      abortedClientError: aborted.error,
      confirmStatusAfterAbort: confirmAborted.json?.confirmationStatus,
      retryStatusIfNotRecorded: retryAfterAbortStatus,
      voteRowsInDb: v4VoteCount,
      passed: v4VoteCount === POSITIONS.length,
    };

    // 5. Partial ballot rejection check (only 2 of 3 positions)
    const v5 = recVoters[4];
    const partialRes = await httpReq(baseUrl, "POST", "/api/ballots/submit", {
      body: { voterId: v5.id, submissionId: `rec_part_${randomUUID().slice(0, 6)}`, votes: pickVotes().slice(0, 2) },
    });
    const v5VoteCount = await stagingDb.collection("Vote").countDocuments({ voterId: String(v5.id) });
    results.partialBallotRejected = {
      status: partialRes.status,
      voteRowsInDb: v5VoteCount,
      passed: partialRes.status === 400 && v5VoteCount === 0,
    };

    // 6. Queue stats & SMS disabled verification
    const queueSnapshot = getQueueStats ? getQueueStats() : null;
    const smsLogsCount = await stagingDb.collection("SmsDeliveryLog").countDocuments({ status: "sent" });
    results.queuesAndSmsDisabled = {
      queueSnapshot,
      realSmsSentCount: smsLogsCount,
      passed: smsLogsCount === 0,
    };

    // Clean up ONLY the 6 recovery voters & their votes (Vote.voterId is stored as String!)
    const recIds = recVoters.map((v) => new ObjectId(v.id));
    const recIdStrs = recVoters.map((v) => String(v.id));
    await stagingDb.collection("Vote").deleteMany({ voterId: { $in: recIdStrs } });
    await stagingDb.collection("Voter").deleteMany({ _id: { $in: recIds } });
    await cacheDelByPrefix("elections:");
    await cacheDelByPrefix("results:");

    // 7. Note small-pool saturation test is run separately via --phase=poolsat
    metrics.recovery = results;
    saveJson(METRICS_PATH, metrics);
    console.log(JSON.stringify(results, null, 2));
  }

  // ─── PHASE: POOLSAT (small pool maxPoolSize=5 saturation + recovery) ───────
  else if (PHASE === "poolsat") {
    const state = loadJson(STATE_PATH, null);
    const metrics = loadJson(METRICS_PATH, {});
    const satVoters = [];
    for (let i = 0; i < 35; i += 1) {
      const code = `VOT-SAT-${String(i + 1).padStart(4, "0")}`;
      const v = await prisma.voter.create({
        data: { name: `PoolSat Voter ${i + 1}`, phone: `+1555888${String(i + 1).padStart(4, "0")}`, secretCode: code, status: "Verified" },
      });
      satVoters.push({ idx: 99000 + i, id: v.id, secretCode: code });
    }
    const pickVotes = () => state.positionIds.map((pid) => ({ positionId: pid, candidateId: state.candidatesByPos[pid][0].id }));

    resetMongoStats();
    const satStart = performance.now();
    const burst = await Promise.all(
      satVoters.slice(0, 30).map((v) =>
        httpReq(baseUrl, "POST", "/api/ballots/submit", {
          body: { voterId: v.id, submissionId: `sat_${v.idx}`, votes: pickVotes() },
        })
      )
    );
    const satDurationMs = round2(performance.now() - satStart);
    const satPoolFails = mongoStats.poolCheckOutFailures;
    const sat500s = burst.filter((r) => r.status >= 500).length;
    const sat201s = burst.filter((r) => r.status === 201).length;
    const satPeakActive = mongoStats.poolPeakActive;
    const satWaitPeak = mongoStats.poolWaitQueuePeak;

    // Immediate recovery probe with 5 healthy voters
    const recStart = performance.now();
    const rec = await Promise.all(
      satVoters.slice(30, 35).map((v) =>
        httpReq(baseUrl, "POST", "/api/ballots/submit", {
          body: { voterId: v.id, submissionId: `sat_rec_${v.idx}`, votes: pickVotes() },
        })
      )
    );
    const recDurationMs = round2(performance.now() - recStart);

    // Clean up ONLY the 35 saturation voters & their votes (Vote.voterId is String!)
    const satIds = satVoters.map((v) => new ObjectId(v.id));
    const satIdStrs = satVoters.map((v) => String(v.id));
    await stagingDb.collection("Vote").deleteMany({ voterId: { $in: satIdStrs } });
    await stagingDb.collection("Voter").deleteMany({ _id: { $in: satIds } });
    await cacheDelByPrefix("elections:");
    await cacheDelByPrefix("results:");

    const summary = {
      poolConfig: { maxPoolSize, minPoolSize, waitQueueTimeoutMS },
      burstSize: 30,
      committed201: sat201s,
      http500s: sat500s,
      otherErrors: 30 - sat201s - sat500s,
      poolPeakActive: satPeakActive,
      poolWaitQueuePeak: satWaitPeak,
      poolCheckOutFailures: satPoolFails,
      burstDurationMs: satDurationMs,
      recoveryProbeOk: rec.filter((r) => r.status === 201).length,
      recoveryProbeTotal: 5,
      recoveryDurationMs: recDurationMs,
    };
    metrics.poolSaturation = summary;
    saveJson(METRICS_PATH, metrics);
    console.log(JSON.stringify(summary, null, 2));
  }

  // ─── PHASE: SECURITY (access control, device restriction, ballot secrecy) ──
  else if (PHASE === "security") {
    const state = loadJson(STATE_PATH, null);
    const metrics = loadJson(METRICS_PATH, {});
    const superToken = state.adminToken;

    // Create delegated Admin WITH settings:manage (non-Super Admin)
    await httpReq(baseUrl, "POST", "/api/admins", {
      token: superToken,
      body: { name: "Delegated Admin", username: "fs_delegated", password: "StagingPassword!2026", role: "Admin", customPermissions: ["settings:view", "settings:manage"] },
    });
    const delLogin = await httpReq(baseUrl, "POST", "/api/auth/admin", {
      body: { username: "fs_delegated", password: "StagingPassword!2026" },
    });
    const delegatedToken = delLogin.json?.token;

    // Create 2 temporary security test voters
    const secVoterA = await prisma.voter.create({
      data: { name: "Sec Voter A", phone: "+15557770001", secretCode: "VOT-SEC-A001", status: "Verified" },
    });
    const secVoterB = await prisma.voter.create({
      data: { name: "Sec Voter B", phone: "+15557770002", secretCode: "VOT-SEC-B002", status: "Pending" },
    });

    const checks = {};

    // 1. Device restriction OFF: unregistered allowed, invalid voter code blocked, unverified voter blocked
    const offStatus = await httpReq(baseUrl, "GET", "/api/voter-access/status");
    const offBadCode = await httpReq(baseUrl, "POST", "/api/auth/voter", { body: { secretCode: "VOT-FAKE-9999" } });
    const offPending = await httpReq(baseUrl, "POST", "/api/auth/voter", { body: { secretCode: secVoterB.secretCode } });
    const offValid = await httpReq(baseUrl, "POST", "/api/auth/voter", { body: { secretCode: secVoterA.secretCode } });
    checks.deviceRestrictionOff = {
      statusAllowed: offStatus.status === 200,
      badCodeRejected401: offBadCode.status === 401,
      pendingVoterRejected403: offPending.status === 403,
      validVoterAllowed200: offValid.status === 200,
    };

    // 2. Mismatched credentials on revoke-access
    const mismatchRevoke = await httpReq(baseUrl, "POST", "/api/auth/revoke-access", {
      body: { voterId: secVoterA.id, secretCode: "VOT-WRONG-CODE" },
    });
    checks.credentialMismatchBlocked = { status: mismatchRevoke.status, passed: mismatchRevoke.status === 403 };

    // 3. Ballot secrecy: unauthenticated results returns 401
    const unauthResults = await httpReq(baseUrl, "GET", "/api/results");
    checks.ballotSecrecyResultsProtected = { status: unauthResults.status, passed: unauthResults.status === 401 };

    // 4. Non-Super Admin cannot toggle device restriction or list devices
    const delToggle = await httpReq(baseUrl, "PUT", "/api/settings", { token: delegatedToken, body: { deviceRestrictionEnabled: true } });
    const delDevices = await httpReq(baseUrl, "GET", "/api/devices", { token: delegatedToken });
    checks.superAdminOnlyControl = {
      delegatedToggleStatus: delToggle.status,
      delegatedToggleCode: delToggle.json?.code,
      delegatedDevicesStatus: delDevices.status,
      passed: delToggle.status === 403 && delToggle.json?.code === "SUPER_ADMIN_REQUIRED" && delDevices.status === 403,
    };

    // 5. Device restriction ON: unregistered, forged, spoofed headers blocked; enrolled active allowed; revoked blocked
    await httpReq(baseUrl, "PUT", "/api/settings", { token: superToken, body: { deviceRestrictionEnabled: true } });
    const onUnreg = await httpReq(baseUrl, "POST", "/api/auth/voter", { body: { secretCode: secVoterA.secretCode } });
    const onSpoof = await httpReq(baseUrl, "POST", "/api/auth/voter", {
      body: { secretCode: secVoterA.secretCode, deviceId: "fake" },
      headers: { "X-Device-Id": "fake", "User-Agent": "AuthorizedKiosk/1.0" },
      cookie: "sv_device_token=" + randomUUID() + randomUUID(),
    });
    const devCreate = await httpReq(baseUrl, "POST", "/api/devices", {
      token: superToken,
      body: { name: "Sec Test Kiosk", autoApproveOnEnroll: true },
    });
    const enrollRes = await httpReq(baseUrl, "POST", "/api/devices/enroll", {
      body: { code: devCreate.json?.enrollmentCode },
    });
    const setCookieHeader = enrollRes.headers["set-cookie"] || [];
    const cookieLine = (Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader])
      .find((h) => h.startsWith("sv_device_token="))?.split(";")[0] || "";
    const onEnrolled = await httpReq(baseUrl, "POST", "/api/auth/voter", {
      cookie: cookieLine,
      body: { secretCode: secVoterA.secretCode },
    });
    await httpReq(baseUrl, "PATCH", `/api/devices/${devCreate.json.device.id}`, {
      token: superToken,
      body: { status: "revoked" },
    });
    const onRevoked = await httpReq(baseUrl, "POST", "/api/auth/voter", {
      cookie: cookieLine,
      body: { secretCode: secVoterA.secretCode },
    });
    // Restore deviceRestrictionEnabled=false
    await httpReq(baseUrl, "PUT", "/api/settings", { token: superToken, body: { deviceRestrictionEnabled: false } });

    checks.deviceRestrictionOn = {
      unregisteredBlocked403: onUnreg.status === 403 && onUnreg.json?.code === "DEVICE_NOT_AUTHORIZED",
      spoofedBlocked403: onSpoof.status === 403 && onSpoof.json?.code === "DEVICE_NOT_AUTHORIZED",
      enrolledAllowed200: onEnrolled.status === 200,
      revokedBlockedImmediately403: onRevoked.status === 403 && onRevoked.json?.code === "DEVICE_NOT_AUTHORIZED",
    };

    // Clean up temporary security test records
    await stagingDb.collection("Voter").deleteMany({ _id: { $in: [new ObjectId(secVoterA.id), new ObjectId(secVoterB.id)] } });
    await stagingDb.collection("AuthorizedDevice").deleteMany({ _id: new ObjectId(devCreate.json.device.id) });
    await stagingDb.collection("Admin").deleteOne({ username: "fs_delegated" });

    metrics.security = checks;
    saveJson(METRICS_PATH, metrics);
    console.log(JSON.stringify(checks, null, 2));
  }

  // ─── PHASE: RECONCILE (full 16,080-voter election integrity audit) ─────────
  else if (PHASE === "reconcile") {
    const state = loadJson(STATE_PATH, null);
    const metrics = loadJson(METRICS_PATH, {});
    if (!state) throw new Error("Run --phase=setup first.");

    const electionIdStr = String(state.electionId);
    const voteCol = stagingDb.collection("Vote");
    const voterCol = stagingDb.collection("Voter");

    const expectedBallots = state.targetVoterCount;
    const expectedVoteRecords = expectedBallots * POSITIONS.length;

    const [
      totalVoters,
      votersHasVoted,
      votersRevoked,
      actualVoteRecords,
      dupAgg,
      perVoterAgg,
      candAgg,
      auditLogCount,
      smsSentCount,
      smsDeliveryTotal,
      prodAfter,
    ] = await Promise.all([
      voterCol.countDocuments(),
      voterCol.countDocuments({ hasVoted: true }),
      voterCol.countDocuments({ accessRevoked: true }),
      voteCol.countDocuments({ electionId: electionIdStr }),
      voteCol.aggregate([
        { $match: { electionId: electionIdStr } },
        { $group: { _id: { voterId: "$voterId", electionId: "$electionId", position: "$position" }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $count: "duplicates" },
      ]).toArray(),
      voteCol.aggregate([
        { $match: { electionId: electionIdStr } },
        { $group: { _id: "$voterId", posCount: { $sum: 1 } } },
        { $group: { _id: "$posCount", voters: { $sum: 1 } } },
      ]).toArray(),
      voteCol.aggregate([
        { $match: { electionId: electionIdStr } },
        { $group: { _id: { position: "$position", candidateId: "$candidateId" }, count: { $sum: 1 } } },
      ]).toArray(),
      stagingDb.collection("AuditLog").countDocuments(),
      stagingDb.collection("SmsDeliveryLog").countDocuments({ status: "sent" }),
      stagingDb.collection("SmsDeliveryLog").countDocuments(),
      getProdCounts(),
    ]);

    const duplicateVotes = dupAgg[0]?.duplicates || 0;
    const partialBallotVoters = perVoterAgg
      .filter((x) => x._id !== POSITIONS.length)
      .reduce((acc, x) => acc + x.voters, 0);
    const fullBallotVoters = perVoterAgg.find((x) => x._id === POSITIONS.length)?.voters || 0;

    // Reconcile against GET /api/results API response
    const resultsRes = await httpReq(baseUrl, "GET", "/api/results", { token: state.adminToken });
    const apiCandidates = [];
    if (resultsRes.status === 200 && Array.isArray(resultsRes.json)) {
      for (const el of resultsRes.json) {
        if (el.id === state.electionId && Array.isArray(el.results)) {
          for (const row of el.results) apiCandidates.push(row);
        }
      }
    }
    const dbCountMap = new Map(candAgg.map((r) => [`${r._id.position}:${r._id.candidateId}`, r.count]));
    let apiTallyTotal = 0;
    let apiTallyMismatches = 0;
    for (const row of apiCandidates) {
      const apiCount = Number(row.votes || 0);
      apiTallyTotal += apiCount;
      const dbCount = dbCountMap.get(`${row.position}:${row.id}`) || 0;
      if (apiCount !== dbCount) apiTallyMismatches += 1;
    }

    // Compare production baseline vs after
    const prodUnchanged =
      prodAfter.votersTotal === state.prodBaseline.votersTotal &&
      prodAfter.votes === state.prodBaseline.votes &&
      prodAfter.admins === state.prodBaseline.admins &&
      prodAfter.elections === state.prodBaseline.elections &&
      prodAfter.positions === state.prodBaseline.positions &&
      prodAfter.candidates === state.prodBaseline.candidates &&
      prodAfter.auditLogs === state.prodBaseline.auditLogs &&
      prodAfter.smsDeliveryLogs === state.prodBaseline.smsDeliveryLogs;

    const reconcile = {
      expectedBallots,
      totalVoters,
      votersHasVoted,
      votersRevoked,
      fullBallotVoters,
      partialBallotVoters,
      expectedVoteRecords,
      actualVoteRecords,
      missingVotes: Math.max(0, expectedVoteRecords - actualVoteRecords),
      extraVotes: Math.max(0, actualVoteRecords - expectedVoteRecords),
      duplicateVotes,
      voterCompletionDiscrepancies: Math.abs(votersHasVoted - fullBallotVoters),
      apiResultsStatus: resultsRes.status,
      apiTallyTotal,
      apiTallyMismatches,
      perVoterDistribution: perVoterAgg,
      auditLogCount,
      smsSentCount,
      smsDeliveryTotal,
      productionUnchanged: prodUnchanged,
      productionAfterCounts: {
        votersTotal: prodAfter.votersTotal,
        votes: prodAfter.votes,
        admins: prodAfter.admins,
        elections: prodAfter.elections,
        positions: prodAfter.positions,
        candidates: prodAfter.candidates,
        auditLogs: prodAfter.auditLogs,
        smsDeliveryLogs: prodAfter.smsDeliveryLogs,
      },
    };

    metrics.reconcile = reconcile;
    saveJson(METRICS_PATH, metrics);
    saveJson("tests/load/fullscale-results.json", metrics);
    console.log(JSON.stringify(reconcile, null, 2));
  }

  // ─── PHASE: CLEANUP ────────────────────────────────────────────────────────
  else if (PHASE === "cleanup") {
    const cleanResult = await dropAllStagingCollections(stagingDb);
    const prodAfter = await getProdCounts();

    for (const p of [STATE_PATH, METRICS_PATH]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }

    console.log(JSON.stringify({
      ok: cleanResult.remainingCols === 0 && cleanResult.remainingDocs === 0,
      ...cleanResult,
      productionCountsAfterCleanup: {
        votersTotal: prodAfter.votersTotal,
        votes: prodAfter.votes,
        admins: prodAfter.admins,
        elections: prodAfter.elections,
        positions: prodAfter.positions,
        candidates: prodAfter.candidates,
        auditLogs: prodAfter.auditLogs,
        smsDeliveryLogs: prodAfter.smsDeliveryLogs,
      },
    }, null, 2));
  } else {
    throw new Error(`Unknown --phase=${PHASE}`);
  }
} catch (err) {
  console.error("PHASE ERROR:", err?.message || err);
  process.exitCode = 1;
} finally {
  agent.destroy();
  server.close();
  await instrumentedClient.close();
  process.exit(process.exitCode || 0);
}
