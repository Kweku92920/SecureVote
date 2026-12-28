import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock, CalendarOff, PauseCircle } from "lucide-react";

const pad = (n) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

const formatRemainingParts = (remainingMs) => {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  if (hours > 0) {
    return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  if (minutes > 0) {
    return `${pad(minutes)}m ${pad(seconds)}s`;
  }
  return `${pad(seconds)}s`;
};

const formatClosingLabel = (endMs) => {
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
 * Displays a timezone-safe, clock-skew-compensated countdown until voting closes.
 * Automatically transitions to "Election Ended" when endTime is reached and notifies
 * the parent via onExpired so live status/results refresh without a manual reload.
 */
const ElectionCountdownCard = ({
  endTime = null,
  status = "active",
  serverTime = null,
  electionTitle = null,
  onExpired,
}) => {
  const endMs = useMemo(() => {
    if (!endTime) return null;
    const ms = new Date(endTime).getTime();
    return Number.isNaN(ms) ? null : ms;
  }, [endTime]);

  const clockOffsetRef = useRef(0);
  const expiredNotifiedForRef = useRef(null);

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

    // If extended to a new future endTime, allow a future expiration callback again.
    if (endMs !== null && nextRemaining > 0 && expiredNotifiedForRef.current === endMs) {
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
        onExpired?.();
      }
    }, 1000);

    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endMs, status, serverTime]);

  const isEnded = status === "ended" || (endMs !== null && remainingMs === 0 && status !== "draft");
  const isPaused = status === "paused" && !isEnded;
  const isDraft = status === "draft";
  const isUrgent = !isEnded && !isDraft && !isPaused && remainingMs !== null && remainingMs > 0 && remainingMs <= 10 * 60 * 1000;

  let tone = {
    iconBg: "bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300",
    value: "text-indigo-700 dark:text-indigo-300",
    bar: "from-indigo-500 to-violet-600",
    Icon: Clock,
  };

  if (isEnded) {
    tone = {
      iconBg: "bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300",
      value: "text-rose-600 dark:text-rose-300",
      bar: "from-rose-500 to-pink-600",
      Icon: CalendarOff,
    };
  } else if (isPaused) {
    tone = {
      iconBg: "bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300",
      value: "text-amber-700 dark:text-amber-300",
      bar: "from-amber-400 to-orange-500",
      Icon: PauseCircle,
    };
  } else if (isUrgent) {
    tone = {
      iconBg: "bg-orange-100 dark:bg-orange-500/20 text-orange-600 dark:text-orange-300",
      value: "text-orange-600 dark:text-orange-300",
      bar: "from-amber-400 to-orange-500",
      Icon: Clock,
    };
  } else if (isDraft) {
    tone = {
      iconBg: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300",
      value: "text-[var(--sv-text)]",
      bar: "from-slate-400 to-slate-500",
      Icon: Clock,
    };
  }

  const closingLabel = formatClosingLabel(endMs);
  const { Icon } = tone;

  let displayValue;
  let hint;

  if (isEnded) {
    displayValue = "Election Ended";
    hint = closingLabel ? `Closed ${closingLabel}` : "Voting is now closed";
  } else if (isDraft) {
    displayValue = "Not Started";
    hint = closingLabel ? `Closes ${closingLabel}` : "Election is currently a draft";
  } else if (isPaused && endMs !== null && remainingMs !== null) {
    displayValue = formatRemainingParts(remainingMs);
    hint = closingLabel ? `Paused · ends ${closingLabel}` : "Voting is temporarily paused";
  } else if (isPaused) {
    displayValue = "Paused";
    hint = "Voting is temporarily paused";
  } else if (endMs !== null && remainingMs !== null) {
    displayValue = formatRemainingParts(remainingMs);
    hint = closingLabel
      ? electionTitle
        ? `${electionTitle} · closes ${closingLabel}`
        : `Closes ${closingLabel}`
      : "Remaining before voting closes";
  } else if (endMs !== null) {
    displayValue = "—";
    hint = closingLabel
      ? electionTitle
        ? `${electionTitle} · closes ${closingLabel}`
        : `Closes ${closingLabel}`
      : "Remaining before voting closes";
  } else {
    displayValue = "No End Time";
    hint = electionTitle ? `${electionTitle} · open until closed` : "Open until manually closed";
  }

  return (
    <div
      aria-label="Election Countdown"
      className="relative overflow-hidden bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[18px] shadow-[var(--sv-shadow-card)] hover:shadow-[var(--sv-shadow-card-hover)] hover:-translate-y-0.5 transition-all duration-200 flex flex-col text-left"
    >
      <div className={`h-1 w-full bg-gradient-to-r ${tone.bar}`} aria-hidden="true" />
      <div className="p-5 flex flex-col justify-between gap-3 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[13px] font-semibold text-[var(--sv-text-muted)]">
            Election countdown
          </p>
          <span
            className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${tone.iconBg}`}
          >
            <Icon className="w-4.5 h-4.5" aria-hidden="true" />
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 min-w-0">
          <p
            className={`font-extrabold leading-tight tracking-[-0.025em] tabular-nums whitespace-nowrap ${
              isEnded || displayValue === "No End Time" || displayValue === "Not Started"
                ? "text-[22px] sm:text-[24px]"
                : "text-[22px] sm:text-[24px] xl:text-[26px]"
            } ${tone.value}`}
          >
            {displayValue}
          </p>
        </div>

        <p className="text-[12.5px] text-[var(--sv-text-muted)] leading-snug truncate" title={hint}>
          {hint}
        </p>
      </div>
    </div>
  );
};

export default ElectionCountdownCard;
