/**
 * Durable, low-contention background voter import engine.
 *
 * Key properties:
 * - Processes batches of 500-1,000 records using a single MongoDB bulkWrite per batch.
 * - Persists every job and batch to the database (survives restarts and serverless invocations).
 * - Idempotent per (jobId, batchIndex) so retries never duplicate or corrupt records.
 * - Yields cooperatively between validation chunks and batches so login, voting,
 *   live results, dashboards, and SMS processing remain responsive.
 * - Clears raw batch payloads after completion to reclaim memory and database space.
 */

import { randomUUID } from "node:crypto";
import { generateVoterCode } from "./utils.js";

export const IMPORT_BATCH_SIZE_DEFAULT = 500;
export const IMPORT_BATCH_SIZE_MAX = 1000;
const DEFAULT_POLL_INTERVAL_MS = 1_500;
const DEFAULT_STALE_LOCK_MS = 2 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 4;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 60_000;
const MAX_ERROR_PREVIEW = 50;

let workerTimer = null;
let workerRunning = false;
let workerShuttingDown = false;
let activePromise = null;
let configuredPrisma = null;
let configuredCallbacks = {};
const workerId = `voter-import-${process.pid}-${randomUUID().slice(0, 8)}`;

const yieldEventLoop = () => new Promise((resolve) => setImmediate(resolve));

const computeBackoffMs = (attempts) => {
  const exp = Math.max(0, (Number(attempts) || 1) - 1);
  return Math.min(BASE_BACKOFF_MS * 2 ** exp, MAX_BACKOFF_MS);
};

export const normalizeVoterPhone = (raw) => {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  const hasPlus = str.startsWith("+");
  const cleaned = str.replace(/[^\d]/g, "");
  if (cleaned.length < 5 || cleaned.length > 20) return "";
  return hasPlus ? `+${cleaned}` : cleaned;
};

const normalizeStatusValue = (raw, defaultStatus = "Verified") => {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "verified") return "Verified";
  if (s === "pending") return "Pending";
  return defaultStatus === "Pending" ? "Pending" : "Verified";
};

const generateUniqueBatchCode = (usedCodes) => {
  for (let i = 0; i < 8; i += 1) {
    const code = generateVoterCode();
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
  }
  const fallback = generateVoterCode();
  usedCodes.add(fallback);
  return fallback;
};

export const prepareImportBatchRows = async (rawRows = [], defaultStatus = "Verified") => {
  const byPhone = new Map();
  const errors = [];
  let skippedCount = 0;
  let duplicateCount = 0;

  for (let i = 0; i < rawRows.length; i += 1) {
    if (i > 0 && i % 250 === 0) await yieldEventLoop();

    const item = rawRows[i];
    if (!item || typeof item !== "object") {
      skippedCount += 1;
      continue;
    }

    const name = String(item.name ?? "").trim().slice(0, 160);
    const phone = normalizeVoterPhone(item.phone);
    const status = normalizeStatusValue(item.status, defaultStatus);

    if (!name || !phone) {
      skippedCount += 1;
      if (errors.length < MAX_ERROR_PREVIEW) {
        errors.push({
          row: i + 1,
          phone: String(item.phone ?? "").slice(0, 32),
          message: !name ? "Missing voter name." : "Invalid or missing phone number.",
        });
      }
      continue;
    }

    if (byPhone.has(phone)) {
      duplicateCount += 1;
    }
    byPhone.set(phone, { name, phone, status });
  }

  const usedCodes = new Set();
  const prepared = [];
  for (const entry of byPhone.values()) {
    prepared.push({
      ...entry,
      secretCode: generateUniqueBatchCode(usedCodes),
    });
  }

  return {
    prepared,
    skippedCount,
    duplicateCount,
    errors,
  };
};

export const serializeImportJob = (job) => {
  if (!job) return null;
  const totalBatches = Number(job.totalBatches) || 0;
  const processedBatches = Number(job.processedBatches) || 0;
  const totalExpected = Number(job.totalExpected) || 0;
  const processedCount = Number(job.processedCount) || 0;
  const progressPct =
    job.status === "completed" || job.status === "completed_with_errors"
      ? 100
      : totalExpected > 0
        ? Math.min(99, Math.round((processedCount / totalExpected) * 100))
        : totalBatches > 0
          ? Math.min(99, Math.round((processedBatches / totalBatches) * 100))
          : 0;

  return {
    id: job.id,
    status: job.status,
    fileName: job.fileName || "voters.csv",
    defaultStatus: job.defaultStatus || "Verified",
    totalExpected,
    totalBatches,
    receivedBatches: Number(job.receivedBatches) || 0,
    processedBatches,
    processedCount,
    insertedCount: Number(job.insertedCount) || 0,
    updatedCount: Number(job.updatedCount) || 0,
    skippedCount: Number(job.skippedCount) || 0,
    duplicateCount: Number(job.duplicateCount) || 0,
    errorCount: Number(job.errorCount) || 0,
    errorsPreview: Array.isArray(job.errorsPreview) ? job.errorsPreview.slice(0, MAX_ERROR_PREVIEW) : [],
    lastError: job.lastError || null,
    progressPct,
    canRetry: job.status === "failed" || job.status === "completed_with_errors",
    createdBy: job.createdBy || "",
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
  };
};

export const createImportJob = async (
  prisma,
  { fileName = "voters.csv", defaultStatus = "Verified", totalExpected = 0, createdBy = "" } = {}
) => {
  const safeName = String(fileName || "voters.csv").trim().slice(0, 140) || "voters.csv";
  const safeStatus = defaultStatus === "Pending" ? "Pending" : "Verified";
  const safeTotal = Math.max(0, Math.min(Number(totalExpected) || 0, 500_000));
  return prisma.voterImportJob.create({
    data: {
      status: "uploading",
      fileName: safeName,
      defaultStatus: safeStatus,
      totalExpected: safeTotal,
      createdBy: String(createdBy || "").slice(0, 120),
    },
  });
};

export const syncImportJobStats = async (prisma, jobId, { onAudit } = {}) => {
  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) return null;

  const batches = await prisma.voterImportBatch.findMany({
    where: { jobId: String(jobId) },
    select: {
      batchIndex: true,
      status: true,
      insertedCount: true,
      updatedCount: true,
      skippedCount: true,
      duplicateCount: true,
      errorCount: true,
      errors: true,
      lastError: true,
    },
  });

  let processedBatches = 0;
  let completedBatches = 0;
  let failedBatches = 0;
  let processingBatches = 0;
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;
  let lastError = null;
  const errorsPreview = [];

  for (const b of batches) {
    insertedCount += Number(b.insertedCount) || 0;
    updatedCount += Number(b.updatedCount) || 0;
    skippedCount += Number(b.skippedCount) || 0;
    duplicateCount += Number(b.duplicateCount) || 0;
    errorCount += Number(b.errorCount) || 0;
    if (b.lastError) lastError = b.lastError;
    if (Array.isArray(b.errors) && errorsPreview.length < MAX_ERROR_PREVIEW) {
      for (const errItem of b.errors) {
        if (errorsPreview.length >= MAX_ERROR_PREVIEW) break;
        errorsPreview.push({ batch: b.batchIndex + 1, ...errItem });
      }
    }
    if (b.status === "completed") {
      processedBatches += 1;
      completedBatches += 1;
    } else if (b.status === "failed") {
      processedBatches += 1;
      failedBatches += 1;
    } else if (b.status === "processing") {
      processingBatches += 1;
    }
  }

  const processedCount = insertedCount + updatedCount + skippedCount + duplicateCount + errorCount;
  const receivedBatches = batches.length;
  const expectedBatches = Math.max(Number(job.totalBatches) || 0, receivedBatches);

  let nextStatus = job.status;
  let completedAt = job.completedAt || null;
  let startedAt = job.startedAt || null;

  if (job.status !== "uploading") {
    if (expectedBatches === 0) {
      nextStatus = "completed";
      completedAt = completedAt || new Date();
    } else if (processedBatches >= expectedBatches) {
      if (failedBatches > 0 && completedBatches === 0) {
        nextStatus = "failed";
      } else if (failedBatches > 0 || errorCount > 0) {
        nextStatus = "completed_with_errors";
      } else {
        nextStatus = "completed";
      }
      completedAt = completedAt || new Date();
    } else if (processingBatches > 0 || processedBatches > 0) {
      nextStatus = "processing";
      startedAt = startedAt || new Date();
      completedAt = null;
    } else {
      nextStatus = "queued";
      completedAt = null;
    }
  }

  const wasFinished =
    job.status === "completed" || job.status === "completed_with_errors" || job.status === "failed";
  const nowFinished =
    nextStatus === "completed" || nextStatus === "completed_with_errors" || nextStatus === "failed";

  const updated = await prisma.voterImportJob.update({
    where: { id: jobId },
    data: {
      status: nextStatus,
      receivedBatches,
      processedBatches,
      processedCount,
      insertedCount,
      updatedCount,
      skippedCount,
      duplicateCount,
      errorCount,
      errorsPreview,
      lastError,
      startedAt,
      completedAt,
    },
  });

  if (!wasFinished && nowFinished && typeof onAudit === "function") {
    await onAudit(
      "Imported voters",
      `Job "${updated.fileName}": ${insertedCount} added, ${updatedCount} updated, ${duplicateCount} duplicates, ${errorCount} errors (${nextStatus})`
    ).catch(() => {});
  }

  return updated;
};

export const enqueueImportBatch = async (
  prisma,
  { jobId, batchIndex, rows = [] } = {}
) => {
  const safeIdx = Number(batchIndex);
  if (!jobId || !Number.isInteger(safeIdx) || safeIdx < 0) {
    throw Object.assign(new Error("Valid jobId and non-negative batchIndex are required."), { status: 400 });
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    throw Object.assign(new Error("Batch must contain at least one voter row."), { status: 400 });
  }
  if (rows.length > IMPORT_BATCH_SIZE_MAX) {
    throw Object.assign(
      new Error(`Batch size exceeds maximum of ${IMPORT_BATCH_SIZE_MAX} rows.`),
      { status: 400 }
    );
  }

  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) {
    throw Object.assign(new Error("Import job not found."), { status: 404 });
  }

  const existing = await prisma.voterImportBatch.findUnique({
    where: { jobId: String(jobId), batchIndex: safeIdx },
  });
  if (
    existing &&
    (existing.status === "pending" ||
      existing.status === "completed" ||
      existing.status === "processing")
  ) {
    return { batch: existing, duplicate: true };
  }

  const sanitizedRows = rows.map((row) => ({
    name: String(row?.name ?? "").trim().slice(0, 160),
    phone: String(row?.phone ?? "").trim().slice(0, 32),
    status: String(row?.status ?? "").trim().slice(0, 16),
  }));

  const saved = await prisma.voterImportBatch.upsert({
    where: { jobId: String(jobId), batchIndex: safeIdx },
    update: {
      rows: sanitizedRows,
      status: "pending",
      nextAttemptAt: new Date(),
      lastError: null,
    },
    create: {
      jobId: String(jobId),
      batchIndex: safeIdx,
      status: "pending",
      rows: sanitizedRows,
      attempts: 0,
      maxAttempts: DEFAULT_MAX_ATTEMPTS,
      nextAttemptAt: new Date(),
    },
  });

  const receivedCount = await prisma.voterImportBatch.count({ where: { jobId: String(jobId) } });
  await prisma.voterImportJob.update({
    where: { id: String(jobId) },
    data: {
      receivedBatches: receivedCount,
      totalExpected: Math.max(Number(job.totalExpected) || 0, receivedCount * sanitizedRows.length),
    },
  });

  return { batch: saved, duplicate: Boolean(existing) };
};

export const finalizeImportJob = async (
  prisma,
  jobId,
  { totalBatches, totalExpected } = {},
  { onAudit } = {}
) => {
  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) throw Object.assign(new Error("Import job not found."), { status: 404 });

  const receivedCount = await prisma.voterImportBatch.count({ where: { jobId: String(jobId) } });
  const finalBatches = Math.max(
    receivedCount,
    Number.isInteger(Number(totalBatches)) ? Number(totalBatches) : 0
  );
  const finalExpected = Math.max(0, Number(totalExpected) || Number(job.totalExpected) || 0);

  await prisma.voterImportJob.update({
    where: { id: String(jobId) },
    data: {
      status: finalBatches === 0 ? "completed" : "queued",
      totalBatches: finalBatches,
      receivedBatches: receivedCount,
      totalExpected: finalExpected,
      startedAt: job.startedAt || new Date(),
      completedAt: finalBatches === 0 ? new Date() : null,
    },
  });

  return syncImportJobStats(prisma, String(jobId), { onAudit });
};

export const retryFailedImportJob = async (prisma, jobId) => {
  const job = await prisma.voterImportJob.findUnique({ where: { id: jobId } });
  if (!job) throw Object.assign(new Error("Import job not found."), { status: 404 });

  await prisma.voterImportBatch.updateMany({
    where: { jobId: String(jobId), status: "failed" },
    data: {
      status: "pending",
      attempts: 0,
      nextAttemptAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
    },
  });

  await prisma.voterImportJob.update({
    where: { id: String(jobId) },
    data: {
      status: "queued",
      completedAt: null,
      lastError: null,
    },
  });

  return syncImportJobStats(prisma, String(jobId));
};

const runSingleBatch = async (prisma, batch, { onCacheInvalidate, onAudit } = {}) => {
  const job = await prisma.voterImportJob.findUnique({
    where: { id: batch.jobId },
    select: { id: true, defaultStatus: true },
  });
  const defaultStatus = job?.defaultStatus || "Verified";

  try {
    const rawRows = Array.isArray(batch.rows) ? batch.rows : [];
    const { prepared, skippedCount, duplicateCount, errors: validationErrors } =
      await prepareImportBatchRows(rawRows, defaultStatus);

    await yieldEventLoop();

    let insertedCount = 0;
    let updatedCount = 0;
    let writeErrors = [];
    let writeErrorCount = 0;

    if (prepared.length > 0) {
      const bulkResult = await prisma.voter.bulkUpsert(prepared);
      insertedCount = bulkResult.insertedCount || 0;
      updatedCount = bulkResult.updatedCount || 0;
      writeErrorCount = bulkResult.errorCount || 0;
      writeErrors = Array.isArray(bulkResult.errors)
        ? bulkResult.errors.map((e) => ({
            row: (e.index ?? 0) + 1,
            phone: e.phone || "",
            message: e.message || "Write conflict.",
          }))
        : [];
    }

    const combinedErrors = [...validationErrors, ...writeErrors].slice(0, MAX_ERROR_PREVIEW);

    // Clear raw rows immediately after completion to free database & memory footprint.
    await prisma.voterImportBatch.update({
      where: { id: batch.id },
      data: {
        status: "completed",
        rows: [],
        lockedAt: null,
        lockedBy: null,
        insertedCount,
        updatedCount,
        skippedCount,
        duplicateCount,
        errorCount: writeErrorCount,
        errors: combinedErrors,
        lastError: null,
        completedAt: new Date(),
      },
    });

    if (typeof onCacheInvalidate === "function") {
      await onCacheInvalidate().catch(() => {});
    }

    await syncImportJobStats(prisma, batch.jobId, { onAudit });
    return { status: "completed", insertedCount, updatedCount, skippedCount, duplicateCount, errorCount: writeErrorCount };
  } catch (err) {
    const attempts = Number(batch.attempts) || 1;
    const maxAttempts = Number(batch.maxAttempts) || DEFAULT_MAX_ATTEMPTS;
    const exhausted = attempts >= maxAttempts;
    const message = String(err?.message || err || "Unknown batch import error").slice(0, 400);

    await prisma.voterImportBatch.update({
      where: { id: batch.id },
      data: {
        status: exhausted ? "failed" : "pending",
        nextAttemptAt: exhausted ? new Date() : new Date(Date.now() + computeBackoffMs(attempts)),
        lockedAt: null,
        lockedBy: null,
        lastError: message,
      },
    });

    await syncImportJobStats(prisma, batch.jobId, { onAudit });
    return { status: exhausted ? "failed" : "retried", error: message };
  }
};

export const processPendingImportBatches = async (
  prisma,
  {
    jobId,
    maxBatches = 4,
    staleLockMs = DEFAULT_STALE_LOCK_MS,
    onCacheInvalidate,
    onAudit,
    now = new Date(),
  } = {}
) => {
  if (!prisma?.voterImportBatch || !prisma?.voter?.bulkUpsert) {
    return { processed: 0, completed: 0, failed: 0, retried: 0 };
  }

  const limit = Math.max(1, Math.min(Number(maxBatches) || 4, 20));
  const staleBefore = new Date(now.getTime() - staleLockMs);

  let processed = 0;
  let completed = 0;
  let failed = 0;
  let retried = 0;

  while (processed < limit && !workerShuttingDown) {
    const batch = await prisma.voterImportBatch.claimNextBatch({
      workerId,
      now: new Date(),
      staleBefore,
      jobId,
    });
    if (!batch) break;

    processed += 1;
    const outcome = await runSingleBatch(prisma, batch, { onCacheInvalidate, onAudit });
    if (outcome.status === "completed") completed += 1;
    else if (outcome.status === "failed") failed += 1;
    else retried += 1;

    await yieldEventLoop();
  }

  return { processed, completed, failed, retried };
};

export const triggerVoterImportTick = () => {
  if (workerShuttingDown || workerRunning || !configuredPrisma) return;
  workerRunning = true;
  activePromise = processPendingImportBatches(configuredPrisma, {
    maxBatches: 5,
    ...configuredCallbacks,
  })
    .catch((err) => {
      console.error("[voter-import:tick]", err?.message || err);
    })
    .finally(() => {
      workerRunning = false;
      activePromise = null;
    });
};

export const startVoterImportWorker = (
  prisma,
  { intervalMs = DEFAULT_POLL_INTERVAL_MS, onCacheInvalidate, onAudit } = {}
) => {
  configuredPrisma = prisma;
  configuredCallbacks = { onCacheInvalidate, onAudit };
  workerShuttingDown = false;
  if (workerTimer) return;
  workerTimer = setInterval(() => {
    triggerVoterImportTick();
  }, Math.max(400, Number(intervalMs) || DEFAULT_POLL_INTERVAL_MS));
  if (typeof workerTimer.unref === "function") workerTimer.unref();
};

export const stopVoterImportWorker = () => {
  workerShuttingDown = true;
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
};

export const drainVoterImportWorker = async ({ timeoutMs = 4_000 } = {}) => {
  workerShuttingDown = true;
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  const deadline = Date.now() + timeoutMs;
  while (activePromise && Date.now() < deadline) {
    await Promise.race([
      activePromise.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, Math.max(50, deadline - Date.now()))),
    ]);
  }
};

/**
 * Fast bulk-write implementation for direct/legacy POST /api/voters/import calls.
 * Eliminates N+1 upserts and multi-document transaction contention.
 */
export const runFastDirectVoterImport = async (
  prisma,
  rawVoters = [],
  { defaultStatus = "Pending", chunkSize = IMPORT_BATCH_SIZE_DEFAULT, onCacheInvalidate } = {}
) => {
  const safeChunk = Math.max(100, Math.min(Number(chunkSize) || IMPORT_BATCH_SIZE_DEFAULT, IMPORT_BATCH_SIZE_MAX));
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;
  const errors = [];

  for (let offset = 0; offset < rawVoters.length; offset += safeChunk) {
    const slice = rawVoters.slice(offset, offset + safeChunk);
    const { prepared, skippedCount: s, duplicateCount: d, errors: vErr } =
      await prepareImportBatchRows(slice, defaultStatus);
    skippedCount += s;
    duplicateCount += d;
    if (errors.length < MAX_ERROR_PREVIEW) errors.push(...vErr.slice(0, MAX_ERROR_PREVIEW - errors.length));

    if (prepared.length > 0) {
      const bulkResult = await prisma.voter.bulkUpsert(prepared);
      insertedCount += bulkResult.insertedCount || 0;
      updatedCount += bulkResult.updatedCount || 0;
      errorCount += bulkResult.errorCount || 0;
      if (Array.isArray(bulkResult.errors) && errors.length < MAX_ERROR_PREVIEW) {
        errors.push(...bulkResult.errors.slice(0, MAX_ERROR_PREVIEW - errors.length));
      }
    }

    await yieldEventLoop();
  }

  if (typeof onCacheInvalidate === "function") {
    await onCacheInvalidate().catch(() => {});
  }

  return {
    totalProcessed: insertedCount + updatedCount,
    insertedCount,
    updatedCount,
    skippedCount,
    duplicateCount,
    errorCount,
    errorsPreview: errors.slice(0, MAX_ERROR_PREVIEW),
  };
};
