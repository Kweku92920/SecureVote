import React from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  Lock,
  Pencil,
  ShieldCheck,
} from "lucide-react";
import CandidateAvatar from "../ui/CandidateAvatar";
import Button from "../ui/Button";
import { getAccentPalette } from "../ui/status";

/**
 * Dedicated, colour-coordinated Review Your Selections view shown before final
 * ballot confirmation. Each position renders inside its own tinted header card
 * matching the voting booth palette so voters can verify every pick at a glance.
 */
const VoterReviewSection = ({
  electionTitle,
  selectedSummary = [],
  ballotComplete = false,
  isVoting = false,
  disabled = false,
  onEditPosition,
  onBackToBallot,
  onOpenConfirm,
}) => {
  const totalCount = selectedSummary.length;
  const missingCount = selectedSummary.filter((item) => !item.candidate).length;
  const completedCount = totalCount - missingCount;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-3xl mx-auto w-full space-y-6 text-start"
    >
      {/* Colour-Accented Review Hero Header */}
      <div className="rounded-[20px] border border-indigo-200/80 dark:border-indigo-500/30 bg-gradient-to-br from-indigo-600 via-indigo-600 to-blue-600 text-white p-6 sm:p-7 shadow-[0_14px_34px_-14px_rgba(79,70,229,0.45)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-[12.5px] font-semibold text-indigo-100">
              {electionTitle ? `${electionTitle} · Final review` : "Final ballot review"}
            </p>
            <h1 className="text-[26px] sm:text-[30px] font-bold tracking-[-0.025em] leading-tight [text-wrap:balance]">
              Review your selections
            </h1>
            <p className="text-[14px] text-indigo-50/90 leading-relaxed max-w-xl">
              Check each position carefully before casting your final ballot. Tap Change to update any selection.
            </p>
          </div>

          <div className="shrink-0 rounded-[14px] bg-white/14 border border-white/20 backdrop-blur-xs px-4 py-3 text-center sm:min-w-[126px]">
            <p className="text-[24px] font-bold leading-none tabular-nums">
              {completedCount}/{totalCount}
            </p>
            <p className="text-[11.5px] font-semibold text-indigo-100 mt-1">
              {missingCount === 0 ? "Ready to cast" : `${missingCount} left`}
            </p>
          </div>
        </div>
      </div>

      {/* Warning if any race is missing */}
      {missingCount > 0 && (
        <div
          role="alert"
          className="p-4 rounded-[14px] border border-[var(--sv-warning-border)] bg-[var(--sv-warning-soft)] flex items-start gap-3"
        >
          <AlertCircle className="w-4.5 h-4.5 text-[var(--sv-warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-[13.5px] font-medium text-[var(--sv-warning-text)] leading-relaxed">
            {missingCount === 1
              ? "1 position still needs a selection before you can submit your ballot."
              : `${missingCount} positions still need selections before you can submit your ballot.`}
          </p>
        </div>
      )}

      {/* Visually Grouped Coloured Position Cards */}
      <div className="space-y-3.5">
        {selectedSummary.map(({ position, candidate, colorIndex }, idx) => {
          const palette = getAccentPalette(colorIndex ?? idx);
          const hasSelection = Boolean(candidate);

          return (
            <motion.article
              key={position.positionId}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.04, 0.2), duration: 0.2 }}
              className={`rounded-[16px] border overflow-hidden transition-shadow hover:shadow-[0_8px_22px_-12px_rgba(15,23,42,0.16)] ${
                hasSelection
                  ? `${palette.border} bg-[var(--sv-surface)]`
                  : "border-amber-300 dark:border-amber-500/40 bg-[var(--sv-surface)]"
              }`}
            >
              {/* Coloured Position Header Strip */}
              <div
                className={`px-4 sm:px-5 py-2.5 border-b flex items-center justify-between gap-3 ${
                  hasSelection
                    ? `${palette.softBg} ${palette.border}`
                    : "bg-[var(--sv-warning-soft)] border-[var(--sv-warning-border)]"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-[7px] text-white text-[11.5px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums shadow-xs ${
                      hasSelection
                        ? `bg-gradient-to-br ${palette.bar}`
                        : "bg-amber-500"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <h2
                    className={`text-[13.5px] font-bold truncate ${
                      hasSelection ? palette.softText : "text-[var(--sv-warning-text)]"
                    }`}
                  >
                    {position.title}
                  </h2>
                </div>

                {hasSelection ? (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Selected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--sv-warning-text)] shrink-0">
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    Required
                  </span>
                )}
              </div>

              {/* Candidate Detail Body */}
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  {candidate ? (
                    <div className={`p-0.5 rounded-[15px] bg-gradient-to-br ${palette.bar} shrink-0`}>
                      <CandidateAvatar
                        src={candidate.photoUrl}
                        name={candidate.name}
                        size="lg"
                        variant="accent"
                        colorIndex={colorIndex ?? idx}
                        className="border-white dark:border-[#121830]"
                      />
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-[14px] border border-dashed border-amber-300 dark:border-amber-500/40 bg-[var(--sv-warning-soft)] text-[var(--sv-warning-text)] flex items-center justify-center shrink-0">
                      <AlertCircle className="w-6 h-6" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    {candidate ? (
                      <>
                        <p className="text-[17px] font-bold text-[var(--sv-text)] truncate leading-snug">
                          {candidate.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {candidate.party ? (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-[7px] border text-[12px] font-semibold ${palette.softBg} ${palette.softText} ${palette.border}`}
                            >
                              {candidate.party}
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                            Your choice
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-[15.5px] font-bold text-[var(--sv-warning-text)]">
                          No candidate selected yet
                        </p>
                        <p className="text-[12.5px] text-[var(--sv-text-muted)]">
                          Select a candidate for {position.title} to continue.
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isVoting}
                  onClick={() => onEditPosition(idx)}
                  className={`inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] border text-[13px] font-semibold transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                    hasSelection
                      ? `${palette.border} ${palette.softBg} ${palette.softText} hover:brightness-95 dark:hover:brightness-110`
                      : "border-amber-300 dark:border-amber-500/50 bg-[var(--sv-warning-soft)] text-[var(--sv-warning-text)] hover:brightness-95"
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{candidate ? "Change" : "Select candidate"}</span>
                </button>
              </div>
            </motion.article>
          );
        })}
      </div>

      {/* Ballot Secrecy Assurance Strip */}
      <div className="p-4 rounded-[14px] border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 flex items-start gap-3">
        <span className="w-9 h-9 rounded-[10px] bg-emerald-600 dark:bg-emerald-500 text-white flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="space-y-0.5">
          <p className="text-[13.5px] font-bold text-emerald-900 dark:text-emerald-200">
            Your ballot is private and final once submitted
          </p>
          <p className="text-[12.5px] text-emerald-800/85 dark:text-emerald-300/85 leading-relaxed">
            Your selections are separated from your identity when recorded. Each verified voter can submit one ballot only.
          </p>
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <Button
          variant="secondary"
          size="lg"
          disabled={isVoting}
          onClick={onBackToBallot}
          className="justify-center"
        >
          <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          Back to ballot
        </Button>

        <Button
          variant="success"
          size="lg"
          disabled={!ballotComplete || isVoting || disabled}
          onClick={onOpenConfirm}
          className="justify-center"
        >
          <Lock className="w-4 h-4" aria-hidden="true" />
          Submit ballot
        </Button>
      </div>
    </motion.section>
  );
};

export default VoterReviewSection;
