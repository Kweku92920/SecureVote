/**
 * Centralized election lifecycle enforcement:
 * - Parses and validates election dates reliably in UTC.
 * - Closes elections atomically once their scheduled endTime is reached.
 * - Handles server restarts (immediate sweep on startup + periodic worker).
 * - Handles Super Admin deadline extensions cleanly (before or after end).
 */

const CLOSABLE_STATUSES = ["active", "paused"];

let closureInFlight = null;
let closureWorkerTimer = null;

export const parseElectionDate = (value, { fieldName = "date" } = {}) => {
  if (value === undefined) return { ok: true, provided: false, date: undefined };
  if (value === null || value === "") return { ok: true, provided: true, date: null };
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(String(value).trim());
  if (Number.isNaN(date.getTime())) {
    return {
      ok: false,
      status: 400,
      message: `Invalid ${fieldName}. Please provide a valid date and time.`,
    };
  }
  return { ok: true, provided: true, date };
};

export const toTimestamp = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  return Number.isNaN(ms) ? null : ms;
};

export const isElectionPastEndTime = (election, now = new Date()) => {
  const endMs = toTimestamp(election?.endTime);
  if (endMs === null) return false;
  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  return nowMs >= endMs;
};

export const hasEndTimeChanged = (existingEndTime, nextEndTime) => {
  const prevMs = toTimestamp(existingEndTime);
  const nextMs = toTimestamp(nextEndTime);
  return prevMs !== nextMs;
};

/**
 * Returns true if changing existingEndTime -> nextEndTime extends or removes the deadline.
 */
export const isEndTimeExtension = (existingEndTime, nextEndTime) => {
  const prevMs = toTimestamp(existingEndTime);
  const nextMs = toTimestamp(nextEndTime);
  if (prevMs === nextMs) return false;
  // Removing an existing deadline allows indefinite voting -> treated as extension.
  if (prevMs !== null && nextMs === null) return true;
  // Setting a later deadline -> extension.
  if (prevMs !== null && nextMs !== null && nextMs > prevMs) return true;
  // Setting a future deadline on an election with no prior deadline changes schedule only.
  return false;
};

/**
 * Determines if an election's status should automatically change after endTime is edited.
 */
export const resolveStatusForUpdatedEndTime = ({ existing, nextEndTime, now = new Date() }) => {
  const currentStatus = String(existing?.status || "draft").trim().toLowerCase();
  const nextMs = toTimestamp(nextEndTime);
  const nowMs = now instanceof Date ? now.getTime() : Date.now();

  if (nextMs === null) {
    // Clearing endTime on an ended election reopens it only when explicitly done by Super Admin.
    return currentStatus === "ended" ? "active" : currentStatus;
  }

  if (nextMs <= nowMs) {
    if (CLOSABLE_STATUSES.includes(currentStatus)) {
      return "ended";
    }
    return currentStatus;
  }

  // Future endTime: if the election had already ended, automatically resume voting.
  if (currentStatus === "ended") {
    return "active";
  }

  return currentStatus;
};

let lastSweepAt = 0;
const MIN_SWEEP_INTERVAL_MS = 15_000;

/**
 * Finds all active/paused elections whose UTC endTime has been reached and closes them atomically.
 * Deduplicates concurrent sweeps within the same process and throttles passive request-time checks.
 */
export const closeExpiredElections = async (
  prisma,
  { now = new Date(), onElectionsClosed = null, reason = "scheduled_end", force = false } = {}
) => {
  if (closureInFlight) return closureInFlight;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!force && lastSweepAt > 0 && nowMs - lastSweepAt < MIN_SWEEP_INTERVAL_MS) {
    return [];
  }

  const task = (async () => {
    const checkNow = now instanceof Date ? now : new Date(now);
    lastSweepAt = nowMs;
    const openElections = await prisma.election.findMany({
      where: { status: { in: CLOSABLE_STATUSES } },
    });

    const expired = openElections.filter((election) => isElectionPastEndTime(election, checkNow));
    if (!expired.length) return [];

    const closed = [];
    for (const election of expired) {
      let didClose = false;
      const updateData = {
        status: "ended",
        endedAt: checkNow,
        endReason: reason,
      };

      if (typeof prisma.election.updateMany === "function") {
        const result = await prisma.election.updateMany({
          where: { id: election.id, status: { in: CLOSABLE_STATUSES } },
          data: updateData,
        });
        didClose = Number(result?.count || 0) > 0;
      } else {
        await prisma.election.update({
          where: { id: election.id },
          data: updateData,
        });
        didClose = true;
      }

      if (didClose) {
        closed.push({
          ...election,
          status: "ended",
          endedAt: checkNow.toISOString(),
          endReason: reason,
        });
      }
    }

    if (closed.length > 0 && typeof onElectionsClosed === "function") {
      try {
        await onElectionsClosed(closed);
      } catch (err) {
        console.error("Failed to run onElectionsClosed hook:", err?.message || err);
      }
    }

    return closed;
  })();

  closureInFlight = task;
  try {
    return await task;
  } finally {
    if (closureInFlight === task) {
      closureInFlight = null;
    }
  }
};

/**
 * Starts the periodic background worker that closes elections promptly when their endTime passes.
 * Also runs an immediate sweep on startup to catch any elections that expired while the server was down.
 */
export const startElectionClosureWorker = (
  prisma,
  { intervalMs = 5000, onElectionsClosed = null } = {}
) => {
  if (closureWorkerTimer) return closureWorkerTimer;

  const tick = async () => {
    try {
      await closeExpiredElections(prisma, { onElectionsClosed, force: true });
    } catch (err) {
      console.error("Election auto-closure sweep failed:", err?.message || err);
    }
  };

  // Run immediately on startup so restarts never leave expired elections open.
  void tick();

  closureWorkerTimer = setInterval(tick, intervalMs);
  if (typeof closureWorkerTimer.unref === "function") {
    closureWorkerTimer.unref();
  }
  return closureWorkerTimer;
};

export const stopElectionClosureWorker = () => {
  if (closureWorkerTimer) {
    clearInterval(closureWorkerTimer);
    closureWorkerTimer = null;
  }
};
