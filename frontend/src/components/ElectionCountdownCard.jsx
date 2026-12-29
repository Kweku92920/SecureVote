import React from "react";
import { Clock, CalendarOff, PauseCircle } from "lucide-react";
import { formatRemainingParts, useElectionCountdown } from "../hooks/useElectionCountdown";
import { getCardTone } from "./ui/status";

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
  const {
    endMs,
    remainingMs,
    closingLabel,
    isEnded,
    isPaused,
    isDraft,
    isUrgent,
  } = useElectionCountdown({
    endTime,
    status,
    serverTime,
    onExpired,
  });

  let toneKey = "orange";
  let Icon = Clock;

  if (isEnded) {
    toneKey = "rose";
    Icon = CalendarOff;
  } else if (isPaused) {
    toneKey = "orange";
    Icon = PauseCircle;
  } else if (isUrgent) {
    toneKey = "orange";
    Icon = Clock;
  } else if (isDraft) {
    toneKey = "neutral";
    Icon = Clock;
  }

  const styles = getCardTone(toneKey);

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
      className={`rounded-[18px] border-[1.5px] p-5 flex flex-col justify-between gap-6 text-left shadow-[var(--sv-shadow-card)] hover:shadow-[var(--sv-shadow-card-hover)] hover:-translate-y-0.5 transition-all duration-200 ease-out ${styles.surface} ${styles.border} ${styles.hoverBorder}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`w-9.5 h-9.5 rounded-[11px] flex items-center justify-center shrink-0 ${styles.iconBox}`}
        >
          <Icon className="w-4.5 h-4.5" strokeWidth={2.2} aria-hidden="true" />
        </span>
        <p className={`text-[13.5px] font-semibold leading-snug truncate ${styles.label}`}>
          Election countdown
        </p>
      </div>

      <div className="space-y-1.5 min-w-0">
        <p
          className={`font-extrabold leading-tight tracking-[-0.025em] tabular-nums whitespace-nowrap text-[22px] sm:text-[24px] xl:text-[26px] ${styles.value}`}
        >
          {displayValue}
        </p>

        <p className={`text-[13px] font-medium leading-snug truncate ${styles.hint}`} title={hint}>
          {hint}
        </p>
      </div>
    </div>
  );
};

export default ElectionCountdownCard;
