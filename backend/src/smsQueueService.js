/**
 * Durable database-backed SMS job queue.
 * Replaces volatile in-memory job execution so SMS verification jobs survive
 * restarts, recover from crashed workers via stale-lock expiration, retry with
 * exponential backoff, and drain cleanly on shutdown without losing work.
 */

import { randomUUID } from "node:crypto";

const DEFAULT_STALE_LOCK_MS = 2 * 60 * 1000;
const DEFAULT_POLL_INTERVAL_MS = 1_500;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;

let workerTimer = null;
let workerRunning = false;
let workerShuttingDown = false;
let activeCount = 0;
let activePromise = null;
let configuredHandler = null;
let configuredPrisma = null;
let configuredConcurrency = DEFAULT_CONCURRENCY;
const workerId = `sms-worker-${process.pid}-${randomUUID().slice(0, 8)}`;

const computeBackoffMs = (attempts) => {
  const exp = Math.max(0, (Number(attempts) || 1) - 1);
  return Math.min(BASE_BACKOFF_MS * 2 ** exp, MAX_BACKOFF_MS);
};

export const enqueueSmsJob = async (
  prisma,
  {
    jobKey,
    voterId,
    trigger = "ballot_submit",
    markSignedOff = false,
    force = false,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
  }
) => {
  const key = String(jobKey || `${trigger}:${voterId}`).trim();
  if (!key || !voterId) {
    throw new Error("enqueueSmsJob requires jobKey and voterId.");
  }

  try {
    const existing = await prisma.smsJob.findUnique({ where: { jobKey: key } });
    if (existing) {
      return { job: existing, created: false };
    }
    const created = await prisma.smsJob.create({
      data: {
        jobKey: key,
        voterId: String(voterId),
        trigger: String(trigger),
        markSignedOff: Boolean(markSignedOff),
        force: Boolean(force),
        status: "pending",
        attempts: 0,
        maxAttempts: Math.max(1, Number(maxAttempts) || DEFAULT_MAX_ATTEMPTS),
        nextAttemptAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        lastError: null,
        completedAt: null,
      },
    });
    return { job: created, created: true };
  } catch (err) {
    if (err?.code === "P2002") {
      const existing = await prisma.smsJob.findUnique({ where: { jobKey: key } });
      return { job: existing, created: false };
    }
    throw err;
  }
};

const runSingleClaimedJob = async (prisma, job, handler) => {
  const now = new Date();
  try {
    const result = await handler(job);
    if (result && result.ok === false && result.retryable !== false) {
      throw new Error(result.error || result.message || "SMS dispatch returned retryable failure.");
    }
    await prisma.smsJob.update({
      where: { id: job.id },
      data: {
        status: "completed",
        completedAt: now,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      },
    });
    return { ok: true, id: job.id, status: "completed" };
  } catch (err) {
    const attempts = Number(job.attempts) || 1;
    const maxAttempts = Number(job.maxAttempts) || DEFAULT_MAX_ATTEMPTS;
    const exhausted = attempts >= maxAttempts;
    const message = String(err?.message || err || "Unknown SMS worker error").slice(0, 500);
    await prisma.smsJob.update({
      where: { id: job.id },
      data: {
        status: exhausted ? "failed" : "pending",
        nextAttemptAt: exhausted ? now : new Date(Date.now() + computeBackoffMs(attempts)),
        lockedAt: null,
        lockedBy: null,
        lastError: message,
      },
    });
    return { ok: false, id: job.id, status: exhausted ? "failed" : "pending", error: message };
  }
};

export const processPendingSmsJobs = async (
  prisma,
  handler,
  {
    concurrency = DEFAULT_CONCURRENCY,
    maxJobs = 50,
    staleLockMs = DEFAULT_STALE_LOCK_MS,
    now = new Date(),
  } = {}
) => {
  if (!prisma?.smsJob || typeof handler !== "function") {
    return { processed: 0, completed: 0, failed: 0, retried: 0 };
  }

  const limit = Math.max(1, Number(maxJobs) || 50);
  const width = Math.max(1, Math.min(Number(concurrency) || DEFAULT_CONCURRENCY, 10));
  const staleBefore = new Date(now.getTime() - staleLockMs);

  let processed = 0;
  let completed = 0;
  let failed = 0;
  let retried = 0;

  const workerLoop = async () => {
    while (processed < limit && !workerShuttingDown) {
      const claimSlot = processed;
      if (claimSlot >= limit) break;
      const job = await prisma.smsJob.claimNextJob({ workerId, now: new Date(), staleBefore });
      if (!job) break;
      processed += 1;
      activeCount += 1;
      try {
        const outcome = await runSingleClaimedJob(prisma, job, handler);
        if (outcome.status === "completed") completed += 1;
        else if (outcome.status === "failed") failed += 1;
        else retried += 1;
      } finally {
        activeCount -= 1;
      }
    }
  };

  await Promise.all(Array.from({ length: width }, () => workerLoop()));
  return { processed, completed, failed, retried };
};

export const triggerSmsQueueTick = () => {
  if (workerShuttingDown || workerRunning || !configuredPrisma || !configuredHandler) return;
  workerRunning = true;
  activePromise = processPendingSmsJobs(configuredPrisma, configuredHandler, {
    concurrency: configuredConcurrency,
  })
    .catch((err) => {
      console.error("[sms-queue:tick]", err?.message || err);
    })
    .finally(() => {
      workerRunning = false;
      activePromise = null;
    });
};

export const startSmsQueueWorker = (
  prisma,
  handler,
  { intervalMs = DEFAULT_POLL_INTERVAL_MS, concurrency = DEFAULT_CONCURRENCY } = {}
) => {
  configuredPrisma = prisma;
  configuredHandler = handler;
  configuredConcurrency = concurrency;
  workerShuttingDown = false;

  if (workerTimer) return;
  workerTimer = setInterval(() => {
    triggerSmsQueueTick();
  }, Math.max(250, Number(intervalMs) || DEFAULT_POLL_INTERVAL_MS));
  if (typeof workerTimer.unref === "function") workerTimer.unref();
};

export const stopSmsQueueWorker = () => {
  workerShuttingDown = true;
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
};

export const drainSmsQueue = async ({ timeoutMs = 5_000 } = {}) => {
  workerShuttingDown = true;
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  const deadline = Date.now() + timeoutMs;
  while ((activePromise || activeCount > 0) && Date.now() < deadline) {
    if (activePromise) {
      await Promise.race([
        activePromise.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, Math.max(50, deadline - Date.now()))),
      ]);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
};

export const getSmsQueueStats = async (prisma) => {
  const [pending, processing, completed, failed] = await Promise.all([
    prisma.smsJob.count({ where: { status: "pending" } }),
    prisma.smsJob.count({ where: { status: "processing" } }),
    prisma.smsJob.count({ where: { status: "completed" } }),
    prisma.smsJob.count({ where: { status: "failed" } }),
  ]);
  return { pending, processing, completed, failed };
};
