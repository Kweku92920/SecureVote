/**
 * High-throughput, controlled background bulk voter import engine.
 *
 * Design goals:
 *  - Replace N+1 per-row upsert transactions with projected bulk $in lookups,
 *    CSPRNG batch secret-code generation, and ordered:false insertMany/bulkWrite.
 *  - Run strictly one batch at a time with event-loop yields and configurable pacing
 *    so live voting traffic and connection pools are never starved.
 *  - Keep SMS notifications completely decoupled (zero SMS calls or SmsJob writes).
 *  - Persist staged chunks in VoterImportChunk for retry, cancellation, and crash recovery.
 */

import { generateVoterCodesBatch } from "./utils.js";

const DEFAULT_BATCH_SIZE = Math.max(
  100,
  Math.min(Number(process.env.VOTER_IMPORT_BATCH_SIZE) || 1_000, 2_500)
);
const DEFAULT_BATCH_DELAY_MS = Math.max(
  0,
  Math.min(Number(process.env.VOTER_IMPORT_BATCH_DELAY_MS) || 8, 500)
);
const MAX_ERROR_SAMPLES = 200;
const MAX_CHUNK_ATTEMPTS = 3;
const MAX_CODE_RETRY_ROUNDS = 3;

const RETRY_BACKOFF_MS = [350, 1_200, 3_500];

const normalizePhone = (value) =>
  String(value ?? "")
    .replace(/[\u200B-\u200D\uFEFF\s\-().]+/g, "")
    .trim();

const normalizeStatus = (rawStatus, defaultStatus = "Verified") => {
  const s = String(rawStatus ?? "").trim().toLowerCase();
  if (s === "verified") return "Verified";
  if (s === "pending") return "Pending";
  return defaultStatus === "Pending" ? "Pending" : "Verified";
};

const isValidPhone = (phone) => {
  if (!phone) return false;
  if (!/^\+?\d+$/.test(phone)) return false;
  const digits = phone.startsWith("+") ? phone.slice(1) : phone;
  return digits.length >= 7 && digits.length <= 15;
};

const maskPhone = (phone) => {
  const s = String(phone || "");
  if (s.length <= 4) return s;
  return `${s.slice(0, 3)}***${s.slice(-3)}`;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const yieldEventLoop = (delayMs = 0) =>
  delayMs > 0
    ? sleep(delayMs)
    : new Promise((resolve) => setImmediate(resolve));

const getHeapMb = () => Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1));

export const serializeImportJob = (job) => {
  if (!job) return null;
  const total = Math.max(0, Number(job.totalRows) || 0);
  const processed = Math.max(0, Number(job.processedRows) || 0);
  const failed = Math.max(0, Number(job.failedRows) || 0);
  const durationMs = Math.max(0, Number(job.durationMs) || 0);
  const progressPct =
    job.status === "completed"
      ? 100
      : total > 0
        ? Math.min(99.9, Number(((processed / total) * 100).toFixed(1)))
        : 0;
  const rowsPerSec =
    durationMs > 0 ? Math.round((processed / durationMs) * 1_000) : Number(job.rowsPerSec) || 0;
  const remaining = Math.max(0, total - processed);
  const etaMs =
    rowsPerSec > 0 && remaining > 0 && ["queued", "processing", "recovering"].includes(job.status)
      ? Math.round((remaining / rowsPerSec) * 1_000)
      : 0;
  const errorRatePct =
    processed > 0 ? Number(((failed / processed) * 100).toFixed(2)) : 0;

  return {
    id: job.id,
    fileName: job.fileName || "voters_import.csv",
    status: job.status,
    cancelRequested: Boolean(job.cancelRequested),
    defaultStatus: job.defaultStatus || "Verified",
    duplicateStrategy: job.duplicateStrategy || "skip",
    createdBy: job.createdBy || "",
    totalRows: total,
    uploadedRows: Number(job.uploadedRows) || 0,
    processedRows: processed,
    successfulRows: Number(job.successfulRows) || 0,
    updatedRows: Number(job.updatedRows) || 0,
    duplicateRows: Number(job.duplicateRows) || 0,
    failedRows: failed,
    progressPct,
    batchCount: Number(job.batchCount) || 0,
    dbBatchOps: Number(job.dbBatchOps) || 0,
    peakHeapMb: Number(job.peakHeapMb) || 0,
    durationMs,
    rowsPerSec,
    etaMs,
    errorRatePct,
    smsNotificationsTriggered: false,
    errors: Array.isArray(job.errors) ? job.errors : [],
    lastError: job.lastError || null,
    startedAt: job.startedAt || null,
    completedAt: job.completedAt || null,
    createdAt: job.createdAt || null,
    updatedAt: job.updatedAt || null,
  };
};

const pushErrorSample = (errors, entry) => {
  if (errors.length < MAX_ERROR_SAMPLES) {
    errors.push({
      rowNumber: entry.rowNumber ?? null,
      name: String(entry.name || "").slice(0, 80),
      phone: maskPhone(entry.phone),
      reason: String(entry.reason || "Invalid record").slice(0, 140),
    });
  }
};

/**
 * Generates collision-free CSPRNG secret codes for `count` new voter records
 * using one batch draw + one projected $in check against the database.
 */
const allocateUniqueSecretCodes = async (prisma, count) => {
  if (count <= 0) return { codes: [], dbOps: 0 };
  const reserved = new Set();
  const codes = [];
  let dbOps = 0;

  while (codes.length < count) {
    const needed = count - codes.length;
    const candidates = generateVoterCodesBatch(needed, reserved);
    const existing = await prisma.voter.findExistingSecretCodes(candidates);
    dbOps += 1;
    const taken = new Set(existing);
    for (const code of candidates) {
      if (!taken.has(code) && !reserved.has(code)) {
        reserved.add(code);
        codes.push(code);
        if (codes.length >= count) break;
      }
    }
  }
  return { codes, dbOps };
};

/**
 * Processes a single validated batch of voter rows with:
 *  - Single-pass normalization & validation
 *  - In-batch + cross-batch duplicate detection (seenPhones Set)
 *  - One projected bulk phone $in query
 *  - One CSPRNG batch code allocation + one projected secretCode $in query
 *  - One insertMany({ ordered: false }) for new records (+ targeted retry on rare 11000 code collisions)
 *  - One bulkWrite({ ordered: false }) for existing records if duplicateStrategy === "update"
 *
 * Returns detailed counters plus inserted/updated records only when `includeRecords` is true.
 */
export const processVoterBatch = async (
  prisma,
  rawRows = [],
  {
    defaultStatus = "Verified",
    duplicateStrategy = "skip",
    seenPhones = null,
    rowOffset = 0,
    includeRecords = false,
  } = {}
) => {
  const localSeen = seenPhones || new Set();
  const validRows = [];
  const errors = [];
  let duplicateRows = 0;
  let failedRows = 0;
  let dbBatchOps = 0;

  for (let i = 0; i < rawRows.length; i += 1) {
    const raw = rawRows[i];
    const rowNumber = Number(raw?.rowNumber) || rowOffset + i + 1;
    const name = String(raw?.name ?? "").trim();
    const phone = normalizePhone(raw?.phone);
    const status = normalizeStatus(raw?.status, defaultStatus);

    if (!name) {
      failedRows += 1;
      pushErrorSample(errors, { rowNumber, name, phone, reason: "Missing voter name" });
      continue;
    }
    if (name.length > 160) {
      failedRows += 1;
      pushErrorSample(errors, { rowNumber, name, phone, reason: "Voter name exceeds 160 characters" });
      continue;
    }
    if (!isValidPhone(phone)) {
      failedRows += 1;
      pushErrorSample(errors, {
        rowNumber,
        name,
        phone,
        reason: "Invalid phone number (use 7-15 digits)",
      });
      continue;
    }
    if (localSeen.has(phone)) {
      duplicateRows += 1;
      continue;
    }
    localSeen.add(phone);
    validRows.push({ rowNumber, name, phone, status });
  }

  if (!validRows.length) {
    return {
      processedRows: rawRows.length,
      successfulRows: 0,
      updatedRows: 0,
      duplicateRows,
      failedRows,
      dbBatchOps,
      errors,
      records: [],
    };
  }

  // Single bulk projected lookup for existing phones in DB
  const phones = validRows.map((r) => r.phone);
  const existingDocs = await prisma.voter.findExistingByPhones(phones);
  dbBatchOps += 1;

  const existingByPhone = new Map();
  for (const doc of existingDocs) {
    existingByPhone.set(doc.phone, doc);
  }

  const toInsert = [];
  const toUpdate = [];
  for (const row of validRows) {
    const existing = existingByPhone.get(row.phone);
    if (existing) {
      if (duplicateStrategy === "update") {
        toUpdate.push({
          id: existing.id,
          name: row.name,
          status: row.status,
          phone: row.phone,
          rowNumber: row.rowNumber,
        });
      } else {
        duplicateRows += 1;
      }
    } else {
      toInsert.push(row);
    }
  }

  let successfulRows = 0;
  let updatedRows = 0;
  const records = [];

  // Bulk insert brand-new voters with CSPRNG secret codes & retry on rare secretCode collisions
  if (toInsert.length > 0) {
    let pending = toInsert;
    let round = 0;
    while (pending.length > 0 && round < MAX_CODE_RETRY_ROUNDS) {
      round += 1;
      const { codes, dbOps } = await allocateUniqueSecretCodes(prisma, pending.length);
      dbBatchOps += dbOps;

      const docs = pending.map((row, idx) => ({
        name: row.name,
        phone: row.phone,
        status: row.status,
        secretCode: codes[idx],
        accessRevoked: false,
        hasVoted: false,
        smsStatus: "not_sent",
      }));

      const insertResult = await prisma.voter.bulkInsertNew(docs);
      dbBatchOps += 1;
      successfulRows += insertResult.insertedCount;
      if (includeRecords && insertResult.inserted.length) {
        records.push(...insertResult.inserted);
      }
      if (insertResult.duplicatePhoneIndexes.length > 0) {
        duplicateRows += insertResult.duplicatePhoneIndexes.length;
      }
      if (insertResult.failedIndexes.length > 0) {
        for (const f of insertResult.failedIndexes) {
          failedRows += 1;
          const src = pending[f.index];
          pushErrorSample(errors, {
            rowNumber: src?.rowNumber,
            name: src?.name,
            phone: src?.phone,
            reason: f.message || "Database insert error",
          });
        }
      }
      // Retry ONLY rows that collided on unique secretCode
      if (insertResult.duplicateCodeIndexes.length > 0) {
        pending = insertResult.duplicateCodeIndexes
          .map((idx) => pending[idx])
          .filter(Boolean);
      } else {
        pending = [];
      }
    }
    if (pending.length > 0) {
      for (const row of pending) {
        failedRows += 1;
        pushErrorSample(errors, {
          rowNumber: row.rowNumber,
          name: row.name,
          phone: row.phone,
          reason: "Could not allocate unique secret code after retries",
        });
      }
    }
  }

  // Bulk update existing voters (name & status only — preserves secretCode, hasVoted, sessions)
  if (toUpdate.length > 0) {
    const updateResult = await prisma.voter.bulkUpdateByIds(toUpdate);
    dbBatchOps += 1;
    updatedRows += updateResult.matchedCount;
    if (updateResult.failedIndexes.length > 0) {
      const failedSet = new Set(updateResult.failedIndexes.map((f) => f.index));
      for (const f of updateResult.failedIndexes) {
        failedRows += 1;
        const src = toUpdate[f.index];
        pushErrorSample(errors, {
          rowNumber: src?.rowNumber,
          name: src?.name,
          phone: src?.phone,
          reason: f.message || "Database update error",
        });
      }
      updatedRows = Math.max(0, updatedRows - failedSet.size);
    }
    if (includeRecords) {
      const updatedPhones = toUpdate.map((u) => u.phone);
      const fresh = await prisma.voter.findMany({ where: { phone: { in: updatedPhones } } });
      records.push(...fresh);
    }
  }

  return {
    processedRows: rawRows.length,
    successfulRows,
    updatedRows,
    duplicateRows,
    failedRows,
    dbBatchOps,
    errors,
    records,
  };
};

/**
 * Fast inline bulk import for small payloads (e.g. legacy POST /api/voters/import).
 * Splits into controlled batches and returns inserted/updated records without per-row transactions.
 */
export const runInlineVoterImport = async (
  prisma,
  rawRows = [],
  {
    defaultStatus = "Verified",
    duplicateStrategy = "update",
    batchSize = DEFAULT_BATCH_SIZE,
    batchDelayMs = 0,
  } = {}
) => {
  const startedAt = Date.now();
  const seenPhones = new Set();
  const allRecords = [];
  const allErrors = [];
  let processedRows = 0;
  let successfulRows = 0;
  let updatedRows = 0;
  let duplicateRows = 0;
  let failedRows = 0;
  let batchCount = 0;
  let dbBatchOps = 0;
  let peakHeapMb = getHeapMb();

  const size = Math.max(100, Math.min(Number(batchSize) || DEFAULT_BATCH_SIZE, 2_500));
  for (let offset = 0; offset < rawRows.length; offset += size) {
    const slice = rawRows.slice(offset, offset + size);
    const res = await processVoterBatch(prisma, slice, {
      defaultStatus,
      duplicateStrategy,
      seenPhones,
      rowOffset: offset,
      includeRecords: true,
    });
    processedRows += res.processedRows;
    successfulRows += res.successfulRows;
    updatedRows += res.updatedRows;
    duplicateRows += res.duplicateRows;
    failedRows += res.failedRows;
    batchCount += 1;
    dbBatchOps += res.dbBatchOps;
    allRecords.push(...res.records);
    for (const err of res.errors) pushErrorSample(allErrors, err);
    const heap = getHeapMb();
    if (heap > peakHeapMb) peakHeapMb = heap;
    if (offset + size < rawRows.length) {
      await yieldEventLoop(batchDelayMs);
    }
  }

  const durationMs = Math.max(1, Date.now() - startedAt);
  return {
    records: allRecords,
    stats: {
      totalRows: rawRows.length,
      processedRows,
      successfulRows,
      updatedRows,
      duplicateRows,
      failedRows,
      batchCount,
      dbBatchOps,
      durationMs,
      rowsPerSec: Math.round((processedRows / durationMs) * 1_000),
      peakHeapMb,
      errorRatePct: processedRows > 0 ? Number(((failedRows / processedRows) * 100).toFixed(2)) : 0,
      smsNotificationsTriggered: false,
      errors: allErrors,
    },
  };
};

// ─── Background Import Job Runner (max 1 active job at a time) ──────────────

let activeJobTimer = null;
let runnerBusy = false;
let runnerShuttingDown = false;
let activeRunPromise = null;
let configuredPrisma = null;
let configuredOnComplete = null;

const runJobToCompletion = async (
  prisma,
  jobId,
  { batchSize = DEFAULT_BATCH_SIZE, batchDelayMs = DEFAULT_BATCH_DELAY_MS, onComplete = null } = {}
) => {
  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) return null;
  if (["completed", "cancelled"].includes(job.status)) return serializeImportJob(job);

  const startedAtMs = job.startedAt ? new Date(job.startedAt).getTime() : Date.now();
  const runStartMs = Date.now();
  const baseDurationMs = Number(job.durationMs) || 0;

  let processedRows = Number(job.processedRows) || 0;
  let successfulRows = Number(job.successfulRows) || 0;
  let updatedRows = Number(job.updatedRows) || 0;
  let duplicateRows = Number(job.duplicateRows) || 0;
  let failedRows = Number(job.failedRows) || 0;
  let batchCount = Number(job.batchCount) || 0;
  let dbBatchOps = Number(job.dbBatchOps) || 0;
  let peakHeapMb = Math.max(Number(job.peakHeapMb) || 0, getHeapMb());
  const errors = Array.isArray(job.errors) ? [...job.errors] : [];

  await prisma.voterImportJob.update({
    where: { id: jobId },
    data: {
      status: "processing",
      startedAt: new Date(startedAtMs),
      lastError: null,
    },
  });

  // Reset any stale processing chunks back to pending (safe idempotent resume)
  await prisma.voterImportChunk.updateMany({
    where: { jobId, status: "processing" },
    data: { status: "pending" },
  });

  const allChunks = await prisma.voterImportChunk.findMany({
    where: { jobId },
    orderBy: { chunkIndex: "asc" },
    select: { id: true, chunkIndex: true, status: true, attempts: true },
  });

  const totalRows = Number(job.totalRows) || Number(job.uploadedRows) || 0;
  const seenPhones = new Set();
  const size = Math.max(100, Math.min(Number(batchSize) || DEFAULT_BATCH_SIZE, 2_500));
  let cancelled = false;
  let fatalError = null;
  let rowCursor = 0;

  for (const chunkMeta of allChunks) {
    if (runnerShuttingDown) {
      // Leave remaining chunks pending so next boot recovers cleanly
      await prisma.voterImportJob.update({
        where: { id: jobId },
        data: {
          status: "recovering",
          lastError: "Server shutting down; import will resume automatically on restart.",
          durationMs: baseDurationMs + (Date.now() - runStartMs),
          peakHeapMb,
        },
      });
      return serializeImportJob(await prisma.voterImportJob.findUnique({ where: { id: jobId } }));
    }

    const latestJob = await prisma.voterImportJob.findUnique({
      where: { id: jobId },
      select: { cancelRequested: true },
    });
    if (latestJob?.cancelRequested) {
      cancelled = true;
      break;
    }

    if (chunkMeta.status === "completed") {
      continue;
    }

    const chunkDoc = await prisma.voterImportChunk.findUnique({ where: { id: chunkMeta.id } });
    if (!chunkDoc) continue;
    const rows = Array.isArray(chunkDoc.rows) ? chunkDoc.rows : [];

    let attempt = Number(chunkDoc.attempts) || 0;
    let chunkDone = false;

    while (!chunkDone && attempt < MAX_CHUNK_ATTEMPTS && !runnerShuttingDown) {
      attempt += 1;
      await prisma.voterImportChunk.update({
        where: { id: chunkDoc.id },
        data: { status: "processing", attempts: attempt },
      });

      try {
        for (let offset = 0; offset < rows.length; offset += size) {
          const innerCheck = await prisma.voterImportJob.findUnique({
            where: { id: jobId },
            select: { cancelRequested: true },
          });
          if (innerCheck?.cancelRequested) {
            cancelled = true;
            break;
          }

          const slice = rows.slice(offset, offset + size);
          const res = await processVoterBatch(prisma, slice, {
            defaultStatus: job.defaultStatus || "Verified",
            duplicateStrategy: job.duplicateStrategy || "skip",
            seenPhones,
            rowOffset: rowCursor + offset,
            includeRecords: false,
          });

          processedRows += res.processedRows;
          successfulRows += res.successfulRows;
          updatedRows += res.updatedRows;
          duplicateRows += res.duplicateRows;
          failedRows += res.failedRows;
          batchCount += 1;
          dbBatchOps += res.dbBatchOps;
          for (const err of res.errors) pushErrorSample(errors, err);

          const heap = getHeapMb();
          if (heap > peakHeapMb) peakHeapMb = heap;
          const elapsed = Math.max(1, baseDurationMs + (Date.now() - runStartMs));

          // Persist real-time progress after each controlled batch
          await prisma.voterImportJob.update({
            where: { id: jobId },
            data: {
              processedRows,
              successfulRows,
              updatedRows,
              duplicateRows,
              failedRows,
              batchCount,
              dbBatchOps,
              peakHeapMb,
              durationMs: elapsed,
              rowsPerSec: Math.round((processedRows / elapsed) * 1_000),
              errors,
            },
          });

          // Controlled event-loop yield so voting & HTTP APIs stay responsive
          await yieldEventLoop(batchDelayMs);
        }

        if (cancelled) {
          await prisma.voterImportChunk.update({
            where: { id: chunkDoc.id },
            data: { status: "pending" },
          });
          break;
        }

        await prisma.voterImportChunk.update({
          where: { id: chunkDoc.id },
          data: { status: "completed", lastError: null, rows: [] },
        });
        rowCursor += rows.length;
        chunkDone = true;
      } catch (err) {
        const message = String(err?.message || err || "Chunk processing error").slice(0, 300);
        if (attempt >= MAX_CHUNK_ATTEMPTS) {
          await prisma.voterImportChunk.update({
            where: { id: chunkDoc.id },
            data: { status: "failed", lastError: message },
          });
          fatalError = message;
        } else {
          await prisma.voterImportChunk.update({
            where: { id: chunkDoc.id },
            data: { status: "pending", lastError: message },
          });
          await sleep(RETRY_BACKOFF_MS[attempt - 1] || 1_500);
        }
      }
    }

    if (cancelled || fatalError) break;
  }

  const finalDurationMs = Math.max(1, baseDurationMs + (Date.now() - runStartMs));
  const finalStatus = cancelled ? "cancelled" : fatalError ? "failed" : "completed";

  // Free raw staged chunk data after terminal completion or cancellation
  if (finalStatus === "completed" || finalStatus === "cancelled") {
    await prisma.voterImportChunk.deleteMany({ where: { jobId } }).catch(() => {});
  }

  const updatedJob = await prisma.voterImportJob.update({
    where: { id: jobId },
    data: {
      status: finalStatus,
      totalRows: Math.max(totalRows, processedRows),
      processedRows,
      successfulRows,
      updatedRows,
      duplicateRows,
      failedRows,
      batchCount,
      dbBatchOps,
      peakHeapMb,
      durationMs: finalDurationMs,
      rowsPerSec: Math.round((processedRows / finalDurationMs) * 1_000),
      errors,
      lastError: fatalError || null,
      completedAt: new Date(),
    },
  });

  const serialized = serializeImportJob(updatedJob);
  if (typeof onComplete === "function") {
    try {
      await onComplete(serialized);
    } catch {
      // non-fatal audit hook error
    }
  }
  return serialized;
};

/**
 * Processes one queued/recovering import job if the worker is idle.
 * Strictly serial (max 1 active import job) to protect database capacity for live voting.
 */
export const processNextQueuedVoterImport = async (prisma, options = {}) => {
  if (runnerBusy || runnerShuttingDown || !prisma?.voterImportJob) return null;
  runnerBusy = true;
  try {
    const candidates = await prisma.voterImportJob.findMany({
      where: { status: { in: ["queued", "recovering"] } },
      orderBy: { createdAt: "asc" },
      take: 1,
    });
    const nextJob = candidates[0];
    if (!nextJob) return null;
    return await runJobToCompletion(prisma, nextJob.id, options);
  } finally {
    runnerBusy = false;
  }
};

export const triggerVoterImportWorker = () => {
  if (runnerShuttingDown || runnerBusy || !configuredPrisma) return;
  activeRunPromise = processNextQueuedVoterImport(configuredPrisma, {
    onComplete: configuredOnComplete,
  })
    .catch((err) => {
      console.error("[voter-import:worker]", err?.message || err);
    })
    .finally(() => {
      activeRunPromise = null;
      // Check if another job is waiting in the queue
      if (!runnerShuttingDown && configuredPrisma) {
        setImmediate(() => {
          if (!runnerBusy && !runnerShuttingDown) {
            configuredPrisma.voterImportJob
              .count({ where: { status: { in: ["queued", "recovering"] } } })
              .then((count) => {
                if (count > 0) triggerVoterImportWorker();
              })
              .catch(() => {});
          }
        });
      }
    });
};

export const recoverInterruptedVoterImports = async (prisma) => {
  if (!prisma?.voterImportJob) return 0;
  const interrupted = await prisma.voterImportJob.findMany({
    where: { status: "processing" },
  });
  if (!interrupted.length) return 0;
  for (const job of interrupted) {
    await prisma.voterImportChunk.updateMany({
      where: { jobId: job.id, status: "processing" },
      data: { status: "pending" },
    });
    await prisma.voterImportJob.update({
      where: { id: job.id },
      data: {
        status: "recovering",
        lastError: "Recovered after server interruption; resuming pending chunks.",
      },
    });
  }
  return interrupted.length;
};

export const startVoterImportWorker = (
  prisma,
  { intervalMs = 2_000, onComplete = null } = {}
) => {
  configuredPrisma = prisma;
  configuredOnComplete = onComplete;
  runnerShuttingDown = false;

  recoverInterruptedVoterImports(prisma)
    .then((recovered) => {
      if (recovered > 0) {
        console.log(`[voter-import] Recovering ${recovered} interrupted import job(s).`);
        triggerVoterImportWorker();
      }
    })
    .catch((err) => {
      console.error("[voter-import:recover]", err?.message || err);
    });

  if (activeJobTimer) return;
  activeJobTimer = setInterval(() => {
    triggerVoterImportWorker();
  }, Math.max(500, Number(intervalMs) || 2_000));
  if (typeof activeJobTimer.unref === "function") activeJobTimer.unref();
};

export const stopVoterImportWorker = async ({ timeoutMs = 4_000 } = {}) => {
  runnerShuttingDown = true;
  if (activeJobTimer) {
    clearInterval(activeJobTimer);
    activeJobTimer = null;
  }
  if (activeRunPromise) {
    await Promise.race([
      activeRunPromise.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }
};

export const DEFAULT_IMPORT_CONFIG = {
  batchSize: DEFAULT_BATCH_SIZE,
  batchDelayMs: DEFAULT_BATCH_DELAY_MS,
  maxErrorSamples: MAX_ERROR_SAMPLES,
  maxChunkAttempts: MAX_CHUNK_ATTEMPTS,
};
