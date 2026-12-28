import React from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  Lock,
  Pencil,
  ShieldCheck,
} from "lucide-react";
import CandidateAvatar from "../ui/CandidateAvatar";
import Button from "../ui/Button";
import { getAccentPalette } from "../ui/status";

/**
 * Dedicated, prominent Review Your Selections view shown before the final
 * confirmation modal so voters can calmly verify every choice before casting.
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
  const missingCount = selectedSummary.filter((item) => !item.candidate).length;

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-3xl mx-auto w-full space-y-6 text-start"
    >
      {/* Heading */}
      <div className="space-y-2">
        <p className="text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
          {electionTitle ? `${electionTitle} · Final review` : "Final review"}
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] text-[var(--sv-text)] leading-tight [text-wrap:balance]">
          Review your selections
        </h1>
        <p className="text-[14.5px] text-[var(--sv-text-secondary)] leading-relaxed max-w-xl">
          Please check each position below before submitting your ballot. You can change any selection before you confirm.
        </p>
      </div>

      {/* Warning if any race is missing */}
      {missingCount > 0 && (
        <div
          role="alert"
          className="p-4 rounded-[12px] border border-[var(--sv-warning-border)] bg-[var(--sv-warning-soft)] flex items-start gap-3"
        >
          <AlertCircle className="w-4.5 h-4.5 text-[var(--sv-warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-[13.5px] font-medium text-[var(--sv-warning-text)] leading-relaxed">
            {missingCount === 1
              ? "1 position still needs a selection before you can submit your ballot."
              : `${missingCount} positions still need selections before you can submit your ballot.`}
          </p>
        </div>
      )}

      {/* Selection Summary List — color-accented rows matching each position's ballot accent */}
      <div className="rounded-[16px] border border-[var(--sv-border)] bg-[var(--sv-surface)] divide-y divide-[var(--sv-border)] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {selectedSummary.map(({ position, candidate, colorIndex }, idx) => {
          const palette = getAccentPalette(colorIndex);
          return (
            <div
              key={position.positionId}
              className="relative p-4 sm:p-5 pl-5 sm:pl-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--sv-surface-hover)]/60 transition-colors"
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b ${palette.bar}`}
              />

              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                {candidate ? (
                  <CandidateAvatar
                    src={candidate.photoUrl}
                    name={candidate.name}
                    size="md"
                    variant="accent"
                    colorIndex={colorIndex}
                  />
                ) : (
                  <div className="w-12 h-12 rounded-[12px] border border-dashed border-[var(--sv-warning-border)] bg-[var(--sv-warning-soft)] text-[var(--sv-warning-text)] flex items-center justify-center shrink-0">
                    <AlertCircle className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 space-y-0.5">
                  <p className="text-[12.5px] font-medium text-[var(--sv-text-muted)] truncate">
                    {idx + 1}. {position.title}
                  </p>
                  {candidate ? (
                    <>
                      <p className="text-[16px] font-bold text-[var(--sv-text)] truncate">
                        {candidate.name}
                      </p>
                      <p className="text-[12.5px] font-medium text-[var(--sv-text-secondary)] flex items-center gap-2 flex-wrap">
                        {candidate.party ? (
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11.5px] font-semibold ${palette.softBg} ${palette.softText} ${palette.border}`}>
                            {candidate.party}
                          </span>
                        ) : null}
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                          <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                          Selected
                        </span>
                      </p>
                    </>
                  ) : (
                    <p className="text-[14.5px] font-semibold text-[var(--sv-warning-text)]">
                      Selection required
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={isVoting}
                onClick={() => onEditPosition(idx)}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-[10px] border border-[var(--sv-border-strong)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] text-[13px] font-semibold text-[var(--sv-text)] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{candidate ? "Change" : "Select"}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Ballot Secrecy Assurance Strip */}
      <div className="p-4 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="text-[13.5px] font-semibold text-[var(--sv-text)]">
            Your ballot is private and final once submitted
          </p>
          <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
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
