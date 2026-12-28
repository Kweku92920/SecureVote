import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarOff, Clock } from "lucide-react";
import { padCountdown, useElectionCountdown } from "../../hooks/useElectionCountdown";

const TimeUnit = ({ value, label, toneClass, dividerClass }) => (
  <div className="flex flex-col items-center justify-center min-w-[36px] sm:min-w-[46px] lg:min-w-[52px]">
    <span
      className={`font-sans text-[19px] sm:text-[23px] lg:text-[26px] font-bold leading-none tracking-[-0.03em] tabular-nums transition-colors duration-200 ${toneClass}`}
    >
      {value}
    </span>
    <span
      className={`mt-1 text-[9.5px] sm:text-[10px] font-semibold tracking-[0.1em] uppercase leading-none ${dividerClass}`}
    >
      {label}
    </span>
  </div>
);

const Separator = ({ toneClass }) => (
  <span
    aria-hidden="true"
    className={`text-[16px] sm:text-[19px] lg:text-[22px] font-semibold leading-none -mt-3 select-none ${toneClass}`}
  >
    :
  </span>
);

/**
 * Large-screen broadcast countdown bar sharing useElectionCountdown with Live Results.
 * Automatically updates when Super Admin extends endTime and switches to ELECTION ENDED at close.
 */
export const BroadcastCountdown = ({
  endTime = null,
  status = "active",
  serverTime = null,
  onExpired,
}) => {
  const {
    endMs,
    remainingMs,
    parts,
    closingLabel,
    isEnded,
    isPaused,
    isUrgent,
    isCritical,
  } = useElectionCountdown({
    endTime,
    status,
    serverTime,
    onExpired,
  });

  const valueTone = isCritical
    ? "text-rose-600 dark:text-rose-400"
    : isUrgent
      ? "text-amber-600 dark:text-amber-400"
      : isPaused
        ? "text-amber-700 dark:text-amber-300"
        : "text-slate-900 dark:text-white";

  const labelTone = isCritical
    ? "text-rose-700/80 dark:text-rose-300/80"
    : isUrgent
      ? "text-amber-700/80 dark:text-amber-300/80"
      : "text-slate-500 dark:text-slate-400";

  const sepTone = isCritical
    ? "text-rose-500/70 dark:text-rose-400/70"
    : isUrgent
      ? "text-amber-500/70 dark:text-amber-400/70"
      : "text-slate-300 dark:text-slate-600";

  const containerTone = isEnded
    ? "bg-rose-50/90 dark:bg-rose-950/55 border-rose-200 dark:border-rose-500/45 shadow-[0_6px_22px_-12px_rgba(225,29,72,0.26)]"
    : isCritical
      ? "bg-rose-50/85 dark:bg-rose-950/40 border-rose-200 dark:border-rose-500/40"
      : isUrgent
        ? "bg-amber-50/85 dark:bg-amber-950/35 border-amber-200 dark:border-amber-500/35"
        : "bg-white/90 dark:bg-slate-900/75 border-slate-200/90 dark:border-white/12";

  const statusHeading = isCritical
    ? "Closing in"
    : isUrgent
      ? "Final minutes"
      : isPaused
        ? "Paused · closes in"
        : "Voting closes in";

  return (
    <div
      aria-label={isEnded ? "Election Ended" : "Election Countdown"}
      aria-live="polite"
      className={`rounded-2xl border backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 max-w-full transition-colors duration-300 shrink-0 ${containerTone}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {isEnded ? (
          <motion.div
            key="ended"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center justify-center gap-2.5 sm:gap-3 px-0.5 sm:px-1.5 py-0.5"
          >
            <span className="w-8 h-8 rounded-xl bg-rose-600 dark:bg-rose-500 text-white flex items-center justify-center shrink-0">
              <CalendarOff className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="text-left min-w-0">
              <p className="text-[16px] sm:text-[20px] lg:text-[22px] font-bold leading-none tracking-[0.04em] text-rose-700 dark:text-rose-200 whitespace-nowrap">
                ELECTION ENDED
              </p>
              <p className="mt-1 text-[11px] font-medium text-rose-700/80 dark:text-rose-200/75 truncate">
                {closingLabel ? `Closed ${closingLabel}` : "Voting is closed"}
              </p>
            </div>
          </motion.div>
        ) : endMs === null ? (
          <motion.div
            key="open-ended"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="flex items-center justify-center gap-2.5 px-1"
          >
            <Clock className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
            <div className="text-left">
              <p className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-slate-500 dark:text-slate-400">
                Schedule
              </p>
              <p className="text-[14.5px] sm:text-[16px] font-bold text-slate-900 dark:text-white leading-tight whitespace-nowrap">
                Open until closed
              </p>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="counting"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4"
          >
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-1.5 gap-y-0.5 sm:flex-col sm:items-start sm:gap-0.5 shrink-0">
              <span
                className={`text-[10.5px] sm:text-[11px] font-bold uppercase tracking-[0.09em] whitespace-nowrap ${
                  isCritical
                    ? "text-rose-700 dark:text-rose-300"
                    : isUrgent
                      ? "text-amber-700 dark:text-amber-300"
                      : "text-indigo-700 dark:text-indigo-300"
                }`}
              >
                {statusHeading}
              </span>
              {closingLabel && (
                <span className="text-[10.5px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                  <span className="sm:hidden" aria-hidden="true">· </span>
                  {closingLabel}
                </span>
              )}
            </div>

            <div className="flex items-center justify-center gap-1 sm:gap-1.5">
              {parts && parts.days > 0 && (
                <>
                  <TimeUnit
                    value={padCountdown(parts.days)}
                    label="Days"
                    toneClass={valueTone}
                    dividerClass={labelTone}
                  />
                  <Separator toneClass={sepTone} />
                </>
              )}
              <TimeUnit
                value={remainingMs !== null && parts ? padCountdown(parts.hours) : "--"}
                label="Hrs"
                toneClass={valueTone}
                dividerClass={labelTone}
              />
              <Separator toneClass={sepTone} />
              <TimeUnit
                value={remainingMs !== null && parts ? padCountdown(parts.minutes) : "--"}
                label="Min"
                toneClass={valueTone}
                dividerClass={labelTone}
              />
              <Separator toneClass={sepTone} />
              <TimeUnit
                value={remainingMs !== null && parts ? padCountdown(parts.seconds) : "--"}
                label="Sec"
                toneClass={valueTone}
                dividerClass={labelTone}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default BroadcastCountdown;
