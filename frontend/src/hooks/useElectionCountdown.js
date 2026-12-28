import { useEffect, useMemo, useRef, useState } from "react";

export const padCountdown = (n) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

export const getCountdownParts = (remainingMs) => {
  const totalSeconds = Math.max(0, Math.floor((remainingMs ?? 0) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { totalSeconds, days, hours, minutes, seconds };
};

export const formatRemainingParts = (remainingMs) => {
  const { days, hours, minutes, seconds } = getCountdownParts(remainingMs);
  if (days > 0) {
    return `${days}d ${padCountdown(hours)}h ${padCountdown(minutes)}m ${padCountdown(seconds)}s`;
  }
  if (hours > 0) {
    return `${padCountdown(hours)}h ${padCountdown(minutes)}m ${padCountdown(seconds)}s`;
  }
  if (minutes > 0) {
    return `${padCountdown(minutes)}m ${padCountdown(seconds)}s`;
  }
  return `${padCountdown(seconds)}s`;
};

export const formatClosingLabel = (endMs) => {
  if (!endMs) return null;
  try {
    return new Date(endMs).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
};

/**
 * Shared timezone-safe, clock-skew-compensated election countdown hook.
 * Used by both the Live Results countdown card and Election Broadcast Mode.
 */
export const useElectionCountdown = ({
  endTime = null,
  status = "active",
  serverTime = null,
  onExpired,
} = {}) => {
  const endMs = useMemo(() => {
    if (!endTime) return null;
    const ms = new Date(endTime).getTime();
    return Number.isNaN(ms) ? null : ms;
  }, [endTime]);

  const clockOffsetRef = useRef(0);
  const expiredNotifiedForRef = useRef(null);
  const onExpiredRef = useRef(onExpired);

  useEffect(() => {
    onExpiredRef.current = onExpired;
  }, [onExpired]);

  useEffect(() => {
    if (!serverTime) {
      clockOffsetRef.current = 0;
      return;
    }
    const serverMs = new Date(serverTime).getTime();
    if (!Number.isNaN(serverMs)) {
      clockOffsetRef.current = serverMs - Date.now();
    }
  }, [serverTime]);

  const [remainingMs, setRemainingMs] = useState(null);

  useEffect(() => {
    const computeRemaining = () => {
      if (endMs === null) return null;
      return Math.max(0, endMs - (Date.now() + clockOffsetRef.current));
    };

    const nextRemaining = computeRemaining();
    setRemainingMs(nextRemaining);

    // If extended to a new future endTime, allow future expiration detection again.
    if (endMs !== null && nextRemaining !== null && nextRemaining > 0 && expiredNotifiedForRef.current === endMs) {
      expiredNotifiedForRef.current = null;
    }

    if (endMs === null || status === "ended" || status === "draft") {
      return undefined;
    }

    const id = window.setInterval(() => {
      const updated = Math.max(0, endMs - (Date.now() + clockOffsetRef.current));
      setRemainingMs(updated);
      if (updated === 0 && expiredNotifiedForRef.current !== endMs) {
        expiredNotifiedForRef.current = endMs;
        onExpiredRef.current?.();
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [endMs, status, serverTime]);

  const isEnded =
    status === "ended" || (endMs !== null && remainingMs === 0 && status !== "draft");
  const isPaused = status === "paused" && !isEnded;
  const isDraft = status === "draft";
  const isUrgent =
    !isEnded &&
    !isDraft &&
    !isPaused &&
    remainingMs !== null &&
    remainingMs > 0 &&
    remainingMs <= 10 * 60 * 1000;
  const isCritical =
    !isEnded &&
    !isDraft &&
    !isPaused &&
    remainingMs !== null &&
    remainingMs > 0 &&
    remainingMs <= 60 * 1000;

  const parts = remainingMs !== null ? getCountdownParts(remainingMs) : null;
  const closingLabel = formatClosingLabel(endMs);

  return {
    endMs,
    remainingMs,
    parts,
    closingLabel,
    isEnded,
    isPaused,
    isDraft,
    isUrgent,
    isCritical,
  };
};

export default useElectionCountdown;
