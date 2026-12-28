import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";

/**
 * Clean voting progress indicator showing overall percentage bar plus
 * interactive position step controls across the entire ballot.
 */
const VoterProgressStepper = ({
  positions = [],
  selectedCandidates = {},
  currentStep = 0,
  onSelectStep,
  isReview = false,
  onGoToReview,
  ballotComplete = false,
  statusLabel,
}) => {
  const total = positions.length;
  const completed = positions.filter((pos) => Boolean(selectedCandidates[pos.positionId])).length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div className="bg-[var(--sv-surface)] border-b border-[var(--sv-border)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 space-y-3">
        {/* Progress Headline & Overall Track */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="font-semibold text-[var(--sv-text-secondary)] truncate">
              {isReview
                ? "Final check before submitting your ballot"
                : statusLabel || `${completed} of ${total} positions selected`}
            </span>
            <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0">
              {completed}/{total} &middot; {pct}%
            </span>
          </div>

          <div
            className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Ballot completion progress"
          >
            <motion.div
              initial={false}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className={`h-full rounded-full ${
                pct === 100 ? "bg-emerald-600 dark:bg-emerald-500" : "bg-indigo-600 dark:bg-indigo-500"
              }`}
            />
          </div>
        </div>

        {/* Interactive Step Tabs */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar"
          role="tablist"
          aria-label="Ballot positions"
        >
          {positions.map((position, index) => {
            const isSelected = Boolean(selectedCandidates[position.positionId]);
            const isActive = !isReview && index === currentStep;

            return (
              <button
                key={position.positionId}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectStep?.(index)}
                className={`inline-flex items-center gap-2 h-9 px-3 rounded-[9px] border text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                  isActive
                    ? "border-indigo-600 dark:border-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200"
                    : isSelected
                      ? "border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-500/15"
                      : "border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:border-[var(--sv-border-strong)]"
                }`}
              >
                <span
                  className={`w-4.5 h-4.5 rounded-full text-[10.5px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                    isSelected
                      ? "bg-emerald-600 dark:bg-emerald-500 text-white"
                      : isActive
                        ? "bg-indigo-600 dark:bg-indigo-500 text-white"
                        : "bg-slate-200/80 dark:bg-slate-700 text-[var(--sv-text-secondary)]"
                  }`}
                >
                  {isSelected ? <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" /> : index + 1}
                </span>
                <span className="max-w-[140px] truncate">{position.title}</span>
              </button>
            );
          })}

          {onGoToReview && (
            <button
              type="button"
              role="tab"
              aria-selected={isReview}
              disabled={!ballotComplete && !isReview}
              onClick={onGoToReview}
              className={`inline-flex items-center gap-2 h-9 px-3 rounded-[9px] border text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                isReview
                  ? "border-indigo-600 dark:border-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 cursor-pointer"
                  : ballotComplete
                    ? "border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)] hover:border-indigo-400 cursor-pointer"
                    : "border-dashed border-[var(--sv-border)] text-[var(--sv-text-muted)] opacity-60 cursor-not-allowed"
              }`}
            >
              <span
                className={`w-4.5 h-4.5 rounded-full text-[10.5px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                  isReview
                    ? "bg-indigo-600 dark:bg-indigo-500 text-white"
                    : "bg-slate-200/80 dark:bg-slate-700 text-[var(--sv-text-secondary)]"
                }`}
              >
                {total + 1}
              </span>
              <span>Review</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default VoterProgressStepper;
