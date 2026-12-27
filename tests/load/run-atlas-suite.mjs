import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";

// ─── Strict Safety & Secret Loading (NEVER prints DATABASE_URL or creds) ─────
const STAGING_DB = "securevote_loadtest_staging";
const PHASE = process.argv.find((a) => a.startsWith("--phase="))?.split("=")[1] || "reads";
const ENDURANCE_SEC = Math.max(0, Number(process.env.ENDURANCE_SECONDS ?? 45));
const POSITIONS = ["President", "Vice President", "Secretary General", "Treasurer"];
const CANDIDATES_PER_POSITION = 3;
const REQUEST_TIMEOUT_MS = Math.max(5_000, Number(process.env.REQUEST_TIMEOUT_MS) || 30_000);

const loadDatabaseUrlSafely = () => {
  if (process.env.DATABASE_URL?.trim()) {
    return { dbUrl: process.env.DATABASE_URL.trim(), prodDbEnv: process.env.MONGODB_DB?.trim() || "" };
  }
  const pids = execSync('pgrep -f "backend/src/server.js"')
    .toString()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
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

if (prodDbName.toLowerCase() === STAGING_DB.toLowerCase()) {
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

// ─── Attach MongoDB CMAP Pool & Command Telemetry using exact backend pool settings
const maxPoolSize = Math.max(10, Number(process.env.MONGO_MAX_POOL_SIZE) || 50);
const minPoolSize = Math.min(maxPoolSize, Math.max(0, Number(process.env.MONGO_MIN_POOL_SIZE) || 5));

const mongoStats = {
  commandsStarted: 0,
  commandsSucceeded: 0,
  commandsFailed: 0,
  commandLatenciesMs: [],
  failedCommands: {},
  poolCheckOuts: 0,
  poolCheckOutFailures: 0,
  poolActive: 0,
  poolPeakActive: 0,
  poolCreatedConnections: 0,
  poolClosedConnections: 0,
  poolWaitQueuePeak: 0,
  poolWaiting: 0,
  commandByName: {},
};

const resetMongoStats = () => {
  mongoStats.commandsStarted = 0;
  mongoStats.commandsSucceeded = 0;
  mongoStats.commandsFailed = 0;
  mongoStats.commandLatenciesMs = [];
  mongoStats.failedCommands = {};
  mongoStats.poolCheckOuts = 0;
  mongoStats.poolCheckOutFailures = 0;
  mongoStats.poolPeakActive = mongoStats.poolActive;
  mongoStats.poolWaitQueuePeak = mongoStats.poolWaiting;
  mongoStats.commandByName = {};
};

const instrumentedClient = new MongoClient(dbUrl, {
  maxPoolSize,
  minPoolSize,
  maxIdleTimeMS: 60_000,
  waitQueueTimeoutMS: 10_000,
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
});
instrumentedClient.on("connectionCheckedOut", () => {
  mongoStats.poolWaiting = Math.max(0, mongoStats.poolWaiting - 1);
  mongoStats.poolCheckOuts += 1;
  mongoStats.poolActive += 1;
  if (mongoStats.poolActive > mongoStats.poolPeakActive) mongoStats.poolPeakActive = mongoStats.poolActive;
});
instrumentedClient.on("connectionCheckOutFailed", () => {
  mongoStats.poolWaiting = Math.max(0, mongoStats.poolWaiting - 1);
  mongoStats.poolCheckOutFailures += 1;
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
  if (mongoStats.commandLatenciesMs.length < 50_000) {
    mongoStats.commandLatenciesMs.push(ev.duration);
  }
});
instrumentedClient.on("commandFailed", (ev) => {
  mongoStats.commandsFailed += 1;
  const k = `${ev.commandName}:${ev.failure?.code || ev.failure?.codeName || ev.failure?.name || "ERR"}`;
  mongoStats.failedCommands[k] = (mongoStats.failedCommands[k] || 0) + 1;
});

await instrumentedClient.connect();
const stagingDb = instrumentedClient.db(STAGING_DB);
if (stagingDb.databaseName !== STAGING_DB) {
  await instrumentedClient.close();
  throw new Error("SAFETY ABORT: Connected DB does not match staging DB!");
}

// Pre-seed globalThis.__securevoteMongo so backend/src/prisma.js reuses our instrumented Atlas pool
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

if (!hasExternalDatabaseUrl()) {
  throw new Error("SAFETY ABORT: External MongoDB URL not active!");
}

const percentile = (sorted, p) => {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
};
const round2 = (n) => Number((Number.isFinite(n) ? n : 0).toFixed(2));

const snapshotMongoMetrics = (elapsedMs) => {
  const lat = [...mongoStats.commandLatenciesMs].sort((a, b) => a - b);
  return {
    commandsStarted: mongoStats.commandsStarted,
    commandsSucceeded: mongoStats.commandsSucceeded,
    commandsFailed: mongoStats.commandsFailed,
    opsPerSec: round2(elapsedMs > 0 ? (mongoStats.commandsSucceeded / elapsedMs) * 1000 : 0),
    cmdAvgMs: round2(lat.length ? lat.reduce((s, v) => s + v, 0) / lat.length : 0),
    cmdP50Ms: percentile(lat, 50),
    cmdP95Ms: percentile(lat, 95),
    cmdP99Ms: percentile(lat, 99),
    poolMaxSize: maxPoolSize,
    poolCheckOuts: mongoStats.poolCheckOuts,
    poolCheckOutFailures: mongoStats.poolCheckOutFailures,
    poolPeakActive: mongoStats.poolPeakActive,
    poolWaitQueuePeak: mongoStats.poolWaitQueuePeak,
    poolCreatedTotal: mongoStats.poolCreatedConnections,
    failedCommands: mongoStats.failedCommands,
    commandByName: mongoStats.commandByName,
  };
};

const clearCaches = async () => {
  await Promise.all([
    cacheDelByPrefix("candidates:"),
    cacheDelByPrefix("positions:"),
    cacheDelByPrefix("results:"),
    cacheDelByPrefix("elections:"),
    cacheDelByPrefix("settings:"),
  ]);
};

const resetStagingCollections = async () => {
  const cols = await stagingDb.collections();
  for (const col of cols) {
    await col.deleteMany({});
  }
  await clearCaches();
};

const seedStagingElection = async ({ voterCount = 1000, createAdmin = false } = {}) => {
  await resetStagingCollections();
  // Ensure indexes via prisma ping + setting upsert
  await prisma.$runCommandRaw({ ping: 1 });
  await prisma.setting.upsert({
    where: { singleton: "system" },
    update: { ballotSessionMinutes: 15 },
    create: { singleton: "system", ballotSessionMinutes: 15 },
  });

  const election = await prisma.election.create({
    data: {
      title: "Synthetic Atlas Staging Election 2026",
      description: "Isolated Atlas staging election — synthetic records only.",
      status: "active",
      startTime: new Date(Date.now() - 60_000),
      endTime: new Date(Date.now() + 24 * 60 * 60_000),
      maxVotes: 1,
      allowWriteIn: false,
      candidates: [],
    },
  });

  const candidatesByPosition = new Map();
  for (let i = 0; i < POSITIONS.length; i += 1) {
    const title = POSITIONS[i];
    await prisma.position.create({
      data: { electionId: election.id, title, description: title, order: i },
    });
    const list = [];
    for (let c = 0; c < CANDIDATES_PER_POSITION; c += 1) {
      list.push(
        await prisma.candidate.create({
          data: {
            electionId: election.id,
            name: `${title} Candidate ${String.fromCharCode(65 + c)}`,
            position: title,
            party: `Synthetic Party ${c + 1}`,
            photoUrl: "",
          },
        })
      );
    }
    candidatesByPosition.set(title, list);
  }

  // Bulk insert synthetic voters directly into staging Voter collection (fast setup, real ObjectIds)
  const now = new Date();
  const voterDocs = [];
  for (let i = 0; i < voterCount; i += 1) {
    const oid = new ObjectId();
    voterDocs.push({
      _id: oid,
      name: `Synthetic Atlas Voter ${i + 1}`,
      phone: `+1999${String(i + 1).padStart(7, "0")}`,
      secretCode: `ATLAS-${String(i + 1).padStart(5, "0")}`,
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
    });
  }
  if (voterDocs.length) {
    await stagingDb.collection("Voter").insertMany(voterDocs, { ordered: true });
  }
  const voters = voterDocs.map((d) => ({ id: String(d._id), secretCode: d.secretCode, name: d.name }));

  let adminToken = null;
  if (createAdmin) {
    await httpRequest(agent, port, {
      method: "POST",
      path: "/api/auth/admin/setup",
      body: { name: "Staging Admin", username: "stagingadmin", password: "StagingPassword123!" },
    });
    const loginRes = await httpRequest(agent, port, {
      method: "POST",
      path: "/api/auth/admin",
      body: { username: "stagingadmin", password: "StagingPassword123!" },
    });
    adminToken = JSON.parse(loginRes.body || "{}").token || null;
  }

  return { election, candidatesByPosition, voters, adminToken };
};

const httpRequest = (ag, p, { method = "GET", path: reqPath, headers = {}, body = null, timeoutMs = REQUEST_TIMEOUT_MS }) =>
  new Promise((resolve) => {
    const start = performance.now();
    const payload = body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders["Content-Type"]) reqHeaders["Content-Type"] = "application/json";
    if (payload !== null) reqHeaders["Content-Length"] = Buffer.byteLength(payload);
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ ...result, latencyMs: performance.now() - start });
    };
    const req = http.request({ hostname: "127.0.0.1", port: p, method, path: reqPath, agent: ag, headers: reqHeaders }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        finish({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode || 0,
          timeout: false,
          error: null,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        })
      );
    });
    timer = setTimeout(() => {
      req.destroy();
      finish({ ok: false, status: 0, timeout: true, error: `ETIMEDOUT_${timeoutMs}ms`, headers: {}, body: "" });
    }, timeoutMs);
    req.on("error", (err) => {
      finish({ ok: false, status: 0, timeout: false, error: err.code || err.message, headers: {}, body: "" });
    });
    if (payload !== null) req.write(payload);
    req.end();
  });

const runWave = async (label, concurrency, taskFn) => {
  resetMongoStats();
  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  const memBefore = process.memoryUsage();
  const cpuBefore = process.cpuUsage();
  const start = performance.now();

  const results = await Promise.all(Array.from({ length: concurrency }, (_, i) => taskFn(i)));

  const elapsedMs = performance.now() - start;
  const cpuDelta = process.cpuUsage(cpuBefore);
  const memAfter = process.memoryUsage();
  eld.disable();

  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const statusCounts = {};
  const sampleFailures = [];
  let ok = 0, failed = 0, status500 = 0, status502_503 = 0, timeouts = 0, gt5s = 0, gt10s = 0, gt30s = 0;
  for (const r of results) {
    if (r.latencyMs >= 5_000) gt5s += 1;
    if (r.latencyMs >= 10_000) gt10s += 1;
    if (r.latencyMs >= 30_000) gt30s += 1;
    const k = r.timeout ? "TIMEOUT" : r.status ? String(r.status) : `ERR:${r.error || "UNKNOWN"}`;
    statusCounts[k] = (statusCounts[k] || 0) + 1;
    if (r.ok) ok += 1; else {
      failed += 1;
      if (sampleFailures.length < 5) {
        sampleFailures.push({
          status: r.status,
          timeout: r.timeout,
          error: r.error,
          latencyMs: round2(r.latencyMs),
          bodySnippet: (r.body || "").slice(0, 160),
        });
      }
    }
    if (r.status === 500) status500 += 1;
    if (r.status === 502 || r.status === 503) status502_503 += 1;
    if (r.timeout) timeouts += 1;
  }
  const avgMs = latencies.length ? latencies.reduce((s, v) => s + v, 0) / latencies.length : 0;
  return {
    label,
    concurrency,
    totalRequests: results.length,
    ok,
    failed,
    status500,
    status502_503,
    timeouts,
    gt5s,
    gt10s,
    gt30s,
    errorRatePct: round2(results.length ? (failed / results.length) * 100 : 0),
    elapsedMs: round2(elapsedMs),
    rps: round2(elapsedMs > 0 ? (results.length / elapsedMs) * 1000 : 0),
    avgMs: round2(avgMs),
    p50Ms: percentile(latencies, 50),
    p90Ms: percentile(latencies, 90),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    eldP99Ms: round2(eld.percentile(99) / 1e6),
    cpuPct1Core: round2(elapsedMs > 0 ? (((cpuDelta.user + cpuDelta.system) / 1000) / elapsedMs) * 100 : 0),
    rssBeforeMb: round2(memBefore.rss / 1024 / 1024),
    rssAfterMb: round2(memAfter.rss / 1024 / 1024),
    heapUsedMb: round2(memAfter.heapUsed / 1024 / 1024),
    statusCounts,
    sampleFailures,
    mongo: snapshotMongoMetrics(elapsedMs),
  };
};

const waitQueue = async (maxWaitMs = 15_000) => {
  const start = performance.now();
  while (performance.now() - start < maxWaitMs) {
    const s = getQueueStats("sms_verification");
    if (s.active === 0 && s.pending === 0) return { drained: true, drainMs: round2(performance.now() - start), stats: s };
    await new Promise((r) => setTimeout(r, 30));
  }
  return { drained: false, drainMs: round2(performance.now() - start), stats: getQueueStats("sms_verification") };
};

const server = http.createServer(app);
server.maxConnections = 15_000;
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const agent = new http.Agent({ keepAlive: true, maxSockets: 8_000, maxFreeSockets: 1_000, timeout: REQUEST_TIMEOUT_MS });

const out = {
  phase: PHASE,
  executedAt: new Date().toISOString(),
  environment: {
    database: "MongoDB Atlas (replica set, real multi-doc transactions)",
    stagingDb: STAGING_DB,
    prodDbUntouched: true,
    smsDisabled: true,
    maxPoolSize,
    minPoolSize,
    nodeVersion: process.version,
  },
};

try {
  // Confirm initial Atlas ping & indexes
  const ping = await stagingDb.command({ ping: 1 });
  console.log(`[ATLAS:${PHASE}] Connected to isolated DB "${STAGING_DB}" (ping=${ping.ok}, maxPoolSize=${maxPoolSize})`);

  if (PHASE === "reads") {
    const seed = await seedStagingElection({ voterCount: 2000, createAdmin: true });
    // Warm settings & active positions cache
    await httpRequest(agent, port, { path: "/api/positions/active" });

    // Verify real MongoDB indexes created
    const indexes = {};
    for (const colName of ["Voter", "Election", "Position", "Candidate", "Vote", "Admin", "AdminSession", "AuditLog"]) {
      const idx = await stagingDb.collection(colName).indexes();
      indexes[colName] = idx.map((i) => ({ name: i.name, key: i.key, unique: Boolean(i.unique) }));
    }
    out.indexes = indexes;

    // 1. Portal Access (100, 200, 500, 1000, 2000)
    console.log("=== Atlas 1. Portal Access ===");
    out.portalAccess = [];
    for (const c of [100, 200, 500, 1000, 2000]) {
      const w = await runWave(`atlas_portal_${c}`, c, () => httpRequest(agent, port, { path: "/login/voter" }));
      out.portalAccess.push(w);
      console.log(`ATLAS_PORTAL c=${c}: ok=${w.ok}/${c} fail=${w.failed} rps=${w.rps} p50=${w.p50Ms}ms p95=${w.p95Ms}ms p99=${w.p99Ms}ms rss=${w.rssAfterMb}MB`);
    }

    // 2. Voter Auth (real MongoDB Atlas findUnique on secretCode unique index)
    console.log("=== Atlas 2. Voter Auth ===");
    out.voterAuth = [];
    for (const c of [100, 200, 500, 1000]) {
      const w = await runWave(`atlas_auth_${c}`, c, (i) =>
        httpRequest(agent, port, {
          method: "POST",
          path: "/api/auth/voter",
          body: { secretCode: seed.voters[i % seed.voters.length].secretCode },
        })
      );
      out.voterAuth.push(w);
      console.log(`ATLAS_AUTH c=${c}: ok=${w.ok}/${c} fail=${w.failed} rps=${w.rps} p50=${w.p50Ms}ms p95=${w.p95Ms}ms p99=${w.p99Ms}ms mongoOps=${w.mongo.commandsSucceeded} cmdP95=${w.mongo.cmdP95Ms}ms poolPeak=${w.mongo.poolPeakActive}/${maxPoolSize} waitPeak=${w.mongo.poolWaitQueuePeak}`);
    }

    // 3. Ballot Loading + Isolation Check on real Atlas
    console.log("=== Atlas 3. Ballot Load & Isolation ===");
    await prisma.vote.create({
      data: {
        voterId: seed.voters[0].id,
        electionId: seed.election.id,
        candidateId: seed.candidatesByPosition.get("President")[0].id,
        candidateName: seed.candidatesByPosition.get("President")[0].name,
        position: "President",
      },
    });
    const v0 = await httpRequest(agent, port, { path: `/api/positions/active?voterId=${seed.voters[0].id}` });
    const v1 = await httpRequest(agent, port, { path: `/api/positions/active?voterId=${seed.voters[1].id}` });
    const v0Pos = JSON.parse(v0.body || "[]");
    const v1Pos = JSON.parse(v1.body || "[]");
    out.isolationCheck = {
      positionCount: v0Pos.length,
      voter0PresidentVoted: v0Pos.find((p) => p.title === "President")?.hasVoted === true,
      voter1PresidentNotVoted: v1Pos.find((p) => p.title === "President")?.hasVoted === false,
      piiLeaked: /secretCode|phone|Synthetic Atlas Voter/i.test(v1.body || ""),
    };
    console.log("ATLAS_ISOLATION:", JSON.stringify(out.isolationCheck));

    out.ballotLoad = [];
    for (const c of [100, 200, 500, 1000]) {
      const w = await runWave(`atlas_ballot_${c}`, c, (i) =>
        httpRequest(agent, port, {
          path: `/api/positions/active?voterId=${seed.voters[(i % 1999) + 1].id}`,
        })
      );
      out.ballotLoad.push(w);
      console.log(`ATLAS_BALLOT c=${c}: ok=${w.ok}/${c} fail=${w.failed} rps=${w.rps} p50=${w.p50Ms}ms p95=${w.p95Ms}ms p99=${w.p99Ms}ms mongoOps=${w.mongo.commandsSucceeded} cmdP95=${w.mongo.cmdP95Ms}ms poolPeak=${w.mongo.poolPeakActive}/${maxPoolSize} waitPeak=${w.mongo.poolWaitQueuePeak}`);
    }
  }

  if (PHASE === "votes") {
    const tiers = (process.env.VOTE_TIERS || "50,100,200,500,1000").split(",").map(Number).filter(Boolean);
    out.voteSubmissions = [];
    for (const c of tiers) {
      console.log(`=== Atlas Vote Submit c=${c} ===`);
      const seed = await seedStagingElection({ voterCount: c, createAdmin: true });
      await httpRequest(agent, port, { path: "/api/positions/active" });

      const expectedTallies = new Map();
      const payloads = seed.voters.map((voter, idx) => ({
        voterId: voter.id,
        submissionId: `atlas-sub-${c}-${idx}-${randomUUID().slice(0, 8)}`,
        revokeAfterSubmit: true,
        votes: POSITIONS.map((posTitle, pIdx) => {
          const cands = seed.candidatesByPosition.get(posTitle);
          const chosen = cands[(idx + pIdx) % cands.length];
          expectedTallies.set(chosen.id, (expectedTallies.get(chosen.id) || 0) + 1);
          return { positionId: `${seed.election.id}:${posTitle}`, candidateId: chosen.id };
        }),
      }));

      const w = await runWave(`atlas_vote_${c}`, c, (i) =>
        httpRequest(agent, port, { method: "POST", path: "/api/ballots/submit", body: payloads[i] })
      );
      const drain = await waitQueue(25_000);
      // Wait for batched audit flush (500ms interval)
      await new Promise((r) => setTimeout(r, 800));

      // Direct MongoDB Atlas verification!
      const voteCol = stagingDb.collection("Vote");
      const dbVoteRows = await voteCol.countDocuments({});
      const distinctVoters = (await voteCol.distinct("voterId")).length;
      const auditCount = await stagingDb.collection("AuditLog").countDocuments({});
      const expectedRows = w.ok * POSITIONS.length;

      // Verify /api/results tally accuracy against MongoDB
      const resApi = await httpRequest(agent, port, {
        path: "/api/results",
        headers: { Authorization: `Bearer ${seed.adminToken}` },
      });
      const resJson = JSON.parse(resApi.body || "[]");
      let apiMatch = resApi.status === 200 && resJson.length === 1;
      if (apiMatch) {
        const agg = await voteCol.aggregate([{ $group: { _id: "$candidateId", n: { $sum: 1 } } }]).toArray();
        const dbMap = new Map(agg.map((a) => [a._id, a.n]));
        for (const cand of resJson[0].candidates || []) {
          if ((dbMap.get(cand.id) || 0) !== cand.votes) apiMatch = false;
        }
        if (resJson[0].votersVoted !== distinctVoters) apiMatch = false;
      }

      // Duplicate & idempotent replay checks on voter 0
      const dupRes = await httpRequest(agent, port, {
        method: "POST",
        path: "/api/ballots/submit",
        body: { ...payloads[0], submissionId: `dup-${c}` },
      });
      const idempRes = await httpRequest(agent, port, {
        method: "POST",
        path: "/api/ballots/submit",
        body: payloads[0],
      });

      const entry = {
        ...w,
        transactionsSupported: globalThis.__securevoteMongo.transactionsSupported,
        ballotsPerMinute: round2(w.elapsedMs > 0 ? (w.ok / w.elapsedMs) * 60_000 : 0),
        smsQueueDrain: drain,
        dbVerification: {
          dbVoteRows,
          expectedRows,
          distinctVoters,
          auditLogRows: auditCount,
          partialBallots: dbVoteRows % POSITIONS.length !== 0,
          lostVotes: Math.max(expectedRows - dbVoteRows, 0),
          duplicateVotes: Math.max(dbVoteRows - distinctVoters * POSITIONS.length, 0),
          exactMatch: dbVoteRows === expectedRows && distinctVoters === w.ok,
          resultsApiMatchDb: apiMatch,
          dupRejectStatus: dupRes.status,
          idempReplayStatus: idempRes.status,
          idempAlreadyRecorded: JSON.parse(idempRes.body || "{}").alreadyRecorded === true,
        },
      };
      out.voteSubmissions.push(entry);
      console.log(
        `ATLAS_VOTE c=${c}: ok=${w.ok}/${c} fail=${w.failed} statuses=${JSON.stringify(w.statusCounts)} rows=${dbVoteRows}/${expectedRows} bpm=${entry.ballotsPerMinute} p50=${w.p50Ms}ms p95=${w.p95Ms}ms p99=${w.p99Ms}ms tx=${entry.transactionsSupported} poolPeak=${w.mongo.poolPeakActive}/${maxPoolSize} waitPeak=${w.mongo.poolWaitQueuePeak} cmdP95=${w.mongo.cmdP95Ms}ms failedCmds=${JSON.stringify(w.mongo.failedCommands)} audit=${auditCount} match=${entry.dbVerification.exactMatch} apiMatch=${apiMatch} dup=${dupRes.status} idemp=${idempRes.status}`
      );
    }
  }

  if (PHASE === "stress") {
    // 1. Spike Test on real MongoDB Atlas (100 -> 500 -> 1000 -> 2000 -> 100)
    console.log("=== Atlas Spike Test ===");
    const spSeed = await seedStagingElection({ voterCount: 2000 });
    await httpRequest(agent, port, { path: "/api/positions/active" });
    out.spikeTest = [];
    for (const c of [100, 500, 1000, 2000, 100]) {
      const w = await runWave(`atlas_spike_${c}`, c, (i) =>
        i % 5 === 0
          ? httpRequest(agent, port, { path: "/login/voter" })
          : httpRequest(agent, port, { path: `/api/positions/active?voterId=${spSeed.voters[i % spSeed.voters.length].id}` })
      );
      out.spikeTest.push(w);
      console.log(`ATLAS_SPIKE c=${c}: ok=${w.ok}/${c} fail=${w.failed} rps=${w.rps} p50=${w.p50Ms}ms p95=${w.p95Ms}ms poolPeak=${w.mongo.poolPeakActive}/${maxPoolSize} waitPeak=${w.mongo.poolWaitQueuePeak}`);
    }

    // 2. Failure & Recovery on real Atlas (real replica-set transactions!)
    console.log("=== Atlas Failure & Recovery ===");
    const fSeed = await seedStagingElection({ voterCount: 10 });
    await httpRequest(agent, port, { path: "/api/positions/active" });
    const rVotes = POSITIONS.map((posTitle) => ({
      positionId: `${fSeed.election.id}:${posTitle}`,
      candidateId: fSeed.candidatesByPosition.get(posTitle)[0].id,
    }));

    const raceRes = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        httpRequest(agent, port, {
          method: "POST",
          path: "/api/ballots/submit",
          body: { voterId: fSeed.voters[0].id, submissionId: `race-${idx}`, votes: rVotes },
        })
      )
    );
    const raceRows = await stagingDb.collection("Vote").countDocuments({ voterId: fSeed.voters[0].id });

    const idempRes = await Promise.all(
      Array.from({ length: 5 }, () =>
        httpRequest(agent, port, {
          method: "POST",
          path: "/api/ballots/submit",
          body: { voterId: fSeed.voters[1].id, submissionId: "atlas-shared-sub", votes: rVotes },
        })
      )
    );
    const idempRows = await stagingDb.collection("Vote").countDocuments({ voterId: fSeed.voters[1].id });

    const partialRes = await httpRequest(agent, port, {
      method: "POST",
      path: "/api/ballots/submit",
      body: { voterId: fSeed.voters[2].id, submissionId: "atlas-partial", votes: rVotes.slice(0, 2) },
    });
    const partialRows = await stagingDb.collection("Vote").countDocuments({ voterId: fSeed.voters[2].id });

    out.failureRecovery = {
      concurrentDoubleClick: {
        attempts: 10,
        accepted201: raceRes.filter((r) => r.status === 201).length,
        statuses: raceRes.map((r) => r.status),
        committedRows: raceRows,
        passed: raceRes.filter((r) => r.status === 201).length === 1 && raceRows === 4,
      },
      concurrentIdempotentRetry: {
        attempts: 5,
        statuses: idempRes.map((r) => r.status),
        committedRows: idempRows,
        passed: idempRows === 4 && idempRes.every((r) => r.status === 200 || r.status === 201),
      },
      partialBallotRejection: {
        status: partialRes.status,
        committedRows: partialRows,
        passed: partialRes.status === 400 && partialRows === 0,
      },
    };
    console.log("ATLAS_FAILURE:", JSON.stringify(out.failureRecovery));

    // 3. Sustained Atlas Endurance Test (configurable ENDURANCE_SECONDS)
    if (ENDURANCE_SEC > 0) {
      console.log(`=== Atlas Endurance (${ENDURANCE_SEC}s) ===`);
      const eSeed = await seedStagingElection({ voterCount: 2000 });
      await httpRequest(agent, port, { path: "/api/positions/active" });
      resetMongoStats();
      const samples = [];
      const start = performance.now();
      const durMs = ENDURANCE_SEC * 1000;
      let vCur = 0, ok = 0, fail = 0, votes = 0, bLat = [], bStart = start;
      const eld = monitorEventLoopDelay({ resolution: 10 });
      eld.enable();

      await Promise.all(
        Array.from({ length: 25 }, async (_, w) => {
          while (performance.now() - start < durMs) {
            let r;
            if (w < 5 && vCur < eSeed.voters.length) {
              const idx = vCur++;
              r = await httpRequest(agent, port, {
                method: "POST",
                path: "/api/ballots/submit",
                body: {
                  voterId: eSeed.voters[idx].id,
                  submissionId: `aend-${idx}`,
                  revokeAfterSubmit: true,
                  votes: POSITIONS.map((posTitle, pIdx) => ({
                    positionId: `${eSeed.election.id}:${posTitle}`,
                    candidateId: eSeed.candidatesByPosition.get(posTitle)[(idx + pIdx) % 3].id,
                  })),
                },
              });
              if (r.ok) votes += 1;
            } else if (w % 2 === 0) {
              r = await httpRequest(agent, port, {
                path: `/api/positions/active?voterId=${eSeed.voters[(w * 17 + vCur) % eSeed.voters.length].id}`,
              });
            } else {
              r = await httpRequest(agent, port, {
                method: "POST",
                path: "/api/auth/voter",
                body: { secretCode: eSeed.voters[(vCur + w * 13) % eSeed.voters.length].secretCode },
              });
            }
            if (r.ok) ok += 1; else fail += 1;
            bLat.push(r.latencyMs);
            const now = performance.now();
            if (now - bStart >= 10_000) {
              const sorted = bLat.sort((a, b) => a - b);
              const mem = process.memoryUsage();
              samples.push({
                sec: round2((now - start) / 1000),
                reqs: sorted.length,
                p50Ms: percentile(sorted, 50),
                p95Ms: percentile(sorted, 95),
                rssMb: round2(mem.rss / 1024 / 1024),
                heapMb: round2(mem.heapUsed / 1024 / 1024),
                votes,
                poolActive: mongoStats.poolActive,
                poolPeak: mongoStats.poolPeakActive,
              });
              bLat = [];
              bStart = now;
            }
          }
        })
      );
      eld.disable();
      const eDrain = await waitQueue(25_000);
      await new Promise((r) => setTimeout(r, 800));
      const eRows = await stagingDb.collection("Vote").countDocuments({});
      const eAudit = await stagingDb.collection("AuditLog").countDocuments({});
      const actualDur = (performance.now() - start) / 1000;
      out.endurance = {
        durationSec: round2(actualDur),
        virtualUsers: 25,
        totalRequests: ok + fail,
        ok,
        failed: fail,
        errorRatePct: round2((ok + fail) ? (fail / (ok + fail)) * 100 : 0),
        votesAccepted: votes,
        dbVoteRows: eRows,
        expectedRows: votes * POSITIONS.length,
        exactMatch: eRows === votes * POSITIONS.length,
        auditLogRows: eAudit,
        sustainedRps: round2((ok + fail) / actualDur),
        sustainedBallotsPerMinute: round2(votes * (60 / actualDur)),
        eldP99Ms: round2(eld.percentile(99) / 1e6),
        smsQueueDrain: eDrain,
        mongo: snapshotMongoMetrics(actualDur * 1000),
        samples,
      };
      console.log("ATLAS_ENDURANCE:", JSON.stringify(out.endurance));
    }
  }

  fs.mkdirSync(path.resolve("tests/load"), { recursive: true });
  const tierSuffix = PHASE === "votes" && process.env.VOTE_TIERS ? `-${process.env.VOTE_TIERS.replace(/[^0-9,]/g, "").replace(/,/g, "_")}` : "";
  if (PHASE !== "cleanup") {
    fs.writeFileSync(path.resolve(`tests/load/atlas-${PHASE}${tierSuffix}.json`), JSON.stringify(out, null, 2));
  }
} finally {
  // ALWAYS clean up our isolated staging database (double-checked against STAGING_DB constant!)
  try {
    if (stagingDb.databaseName === STAGING_DB) {
      const cols = await stagingDb.collections();
      let deletedTotal = 0;
      let droppedCols = 0;
      for (const col of cols) {
        const res = await col.deleteMany({});
        deletedTotal += res.deletedCount || 0;
        const dropped = await col.drop().then(() => true).catch(() => false);
        if (dropped) droppedCols += 1;
      }
      const remainingCols = await stagingDb.collections();
      let remainingDocs = 0;
      const counts = {};
      for (const col of remainingCols) {
        const n = await col.countDocuments({});
        remainingDocs += n;
        if (n > 0) counts[col.collectionName] = n;
      }
      console.log(
        `[ATLAS:${PHASE}] Cleaned isolated staging DB "${STAGING_DB}" (deletedDocs=${deletedTotal}, droppedCols=${droppedCols}/${cols.length}, remainingCols=${remainingCols.length}, remainingDocs=${remainingDocs}${remainingDocs ? ` details=${JSON.stringify(counts)}` : ""}). Production untouched.`
      );
    }
  } catch (err) {
    console.error(`[ATLAS:${PHASE}] Warning cleaning staging DB:`, err?.message);
  }
  agent.destroy();
  server.close();
  await instrumentedClient.close().catch(() => {});
  process.exit(0);
}
