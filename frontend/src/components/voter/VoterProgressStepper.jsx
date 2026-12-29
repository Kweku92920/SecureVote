import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { getAccentPalette } from "../ui/status";

/**
 * Focused voting progress stepper reinforcing the 3 voter steps:
 * Vote (select per position) → Review → Submit.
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
        {/* Progress Headline & Overall Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="font-semibold text-[var(--sv-text-secondary)] truncate">
              {isReview
                ? "Review your selections before submitting"
                : statusLabel || `${completed} of ${total} selected`}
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
                pct === 100
                  ? "bg-gradient-to-r from-emerald-500 to-teal-500"
                  : "bg-gradient-to-r from-indigo-500 to-violet-600"
              }`}
            />
          </div>
        </div>

        {/* Interactive Position Steps + Review */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Ballot positions"
        >
          {positions.map((position, index) => {
            const palette = getAccentPalette(index);
            const isSelected = Boolean(selectedCandidates[position.positionId]);
            const isActive = !isReview && index === currentStep;

            return (
              <button
                key={position.positionId}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectStep?.(index)}
                className={`inline-flex items-center gap-2 h-10 sm:h-9.5 px-3 rounded-[11px] border-[1.5px] text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                  isActive
                    ? `${palette.selectedBorder} ${palette.softBg} ${palette.softText} shadow-xs`
                    : isSelected
                      ? "border-[#149368]/65 dark:border-emerald-400/45 bg-[#ECFDF5] dark:bg-emerald-500/[0.10] text-[#0B4F39] dark:text-emerald-200 hover:bg-[#E1FBEF] dark:hover:bg-emerald-500/[0.15]"
                      : "border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:border-[var(--sv-border-strong)]"
                }`}
              >
                <span
                  className={`w-5.5 h-5.5 rounded-[7px] text-[11px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                    isSelected
                      ? "bg-[#0F9367] dark:bg-emerald-500 text-white"
                      : isActive
                        ? palette.iconBox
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
              className={`inline-flex items-center gap-2 h-10 sm:h-9.5 px-3 rounded-[11px] border-[1.5px] text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                isReview
                  ? "border-[#0B7A54] dark:border-emerald-400 bg-[#ECFDF5] dark:bg-emerald-500/[0.15] text-[#0B4F39] dark:text-emerald-200 cursor-pointer shadow-xs"
                  : ballotComplete
                    ? "border-[#149368]/70 dark:border-emerald-400/45 bg-[#F2FEF8] dark:bg-emerald-500/[0.08] text-[#057A55] dark:text-emerald-300 hover:bg-[#ECFDF5] dark:hover:bg-emerald-500/[0.14] cursor-pointer"
                    : "border-dashed border-[var(--sv-border)] text-[var(--sv-text-muted)] opacity-60 cursor-not-allowed"
              }`}
            >
              <span
                className={`w-5.5 h-5.5 rounded-[7px] text-[11px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                  isReview || ballotComplete
                    ? "bg-[#0F9367] dark:bg-emerald-500 text-white"
                    : "bg-slate-200/80 dark:bg-slate-700 text-[var(--sv-text-secondary)]"
                }`}
              >
                {total + 1}
              </span>
              <span>Review &amp; submit</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default VoterProgressStepper;
