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
 * Dedicated Review Your Selections view sharing the exact card geometry,
 * top gradient bar, numbered badge, spacing, and footer rhythm of the
 * Voter Dashboard position progress cards and Voting Booth candidate cards.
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
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-3xl mx-auto w-full space-y-6 text-start"
    >
      {/* Calm Civic Review Header matching reference tinted card language */}
      <div
        className={`rounded-[18px] border-[1.5px] shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)] ${
          missingCount === 0
            ? "border-[#149368]/75 dark:border-emerald-400/45 bg-[#ECFDF5] dark:bg-emerald-500/[0.10]"
            : "border-[#7C63E6]/75 dark:border-violet-400/45 bg-[#F3F0FF] dark:bg-violet-500/[0.11]"
        }`}
      >
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1.5">
              <p
                className={`text-[12.5px] font-semibold flex items-center gap-2 ${
                  missingCount === 0
                    ? "text-[#0B4F39] dark:text-emerald-200"
                    : "text-[#3B268F] dark:text-violet-200"
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-[9px] text-white inline-flex items-center justify-center shrink-0 ${
                    missingCount === 0
                      ? "bg-[#0F9367] dark:bg-emerald-500 shadow-[0_6px_14px_-6px_rgba(15,147,103,0.55)]"
                      : "bg-[#6552F0] dark:bg-violet-500 shadow-[0_6px_14px_-6px_rgba(101,82,240,0.55)]"
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                </span>
                {electionTitle ? `${electionTitle} · Final review` : "Final ballot review"}
              </p>
              <h1
                className={`text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-tight [text-wrap:balance] ${
                  missingCount === 0
                    ? "text-[#057A55] dark:text-emerald-200"
                    : "text-[#3F29B5] dark:text-violet-200"
                }`}
              >
                Review your selections
              </h1>
              <p
                className={`text-[14px] leading-relaxed max-w-xl ${
                  missingCount === 0
                    ? "text-[#3B6B5B] dark:text-emerald-300/85"
                    : "text-[#5E528A] dark:text-violet-300/85"
                }`}
              >
                Confirm your chosen candidate for each position below. You can change any selection before submitting.
              </p>
            </div>

            <span
              className={`text-[13px] font-bold tabular-nums whitespace-nowrap shrink-0 pt-1 ${
                missingCount === 0
                  ? "text-[#057A55] dark:text-emerald-300"
                  : "text-[#C24A06] dark:text-orange-300"
              }`}
            >
              {missingCount === 0
                ? `${completedCount} of ${totalCount} ready`
                : `${missingCount} remaining`}
            </span>
          </div>

          <div
            className={`h-2 w-full rounded-full overflow-hidden ${
              missingCount === 0
                ? "bg-[#0F9367]/15 dark:bg-emerald-400/20"
                : "bg-[#6552F0]/15 dark:bg-violet-400/20"
            }`}
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Ballot review completion"
          >
            <motion.div
              initial={false}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className={`h-full rounded-full ${
                missingCount === 0
                  ? "bg-[#0F9367] dark:bg-emerald-500"
                  : "bg-[#6552F0] dark:bg-violet-500"
              }`}
            />
          </div>
        </div>
      </div>

      {/* Warning if any race is missing */}
      {missingCount > 0 && (
        <div
          role="alert"
          className="p-4 rounded-[16px] border-[1.5px] border-[#D95D14]/75 dark:border-orange-400/45 bg-[#FFF5EB] dark:bg-orange-500/[0.11] flex items-start gap-3"
        >
          <span className="w-8 h-8 rounded-[9px] bg-[#E25E10] dark:bg-orange-500 text-white inline-flex items-center justify-center shrink-0">
            <AlertCircle className="w-4.5 h-4.5" aria-hidden="true" />
          </span>
          <p className="text-[13.5px] font-semibold text-[#7A3006] dark:text-orange-200 leading-relaxed pt-1">
            {missingCount === 1
              ? "1 position still needs a selection before you can submit your ballot."
              : `${missingCount} positions still need selections before you can submit your ballot.`}
          </p>
        </div>
      )}

      {/* Visually Grouped Position Cards matching reference card style */}
      <div className="space-y-4">
        {selectedSummary.map(({ position, candidate, colorIndex }, idx) => {
          const palette = getAccentPalette(colorIndex ?? idx);
          const hasSelection = Boolean(candidate);

          return (
            <motion.article
              key={position.positionId}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.04, 0.2), duration: 0.2 }}
              className={`rounded-[18px] border-[1.5px] transition-shadow shadow-[0_2px_10px_-5px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_22px_-12px_rgba(15,23,42,0.13)] ${
                hasSelection
                  ? `${palette.border} ${palette.softBg}`
                  : "border-[#D95D14]/75 dark:border-orange-400/45 bg-[#FFF5EB] dark:bg-orange-500/[0.11]"
              }`}
            >
              <div className="p-5 space-y-4">
                {/* Position Header Row */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-[10px] text-[13px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                        hasSelection
                          ? palette.iconBox
                          : "bg-[#E25E10] dark:bg-orange-500 text-white shadow-[0_6px_14px_-6px_rgba(226,94,16,0.55)]"
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <h2
                      className={`text-[16px] sm:text-[17px] font-bold truncate ${
                        hasSelection ? palette.softText : "text-[#7A3006] dark:text-orange-200"
                      }`}
                    >
                      {position.title}
                    </h2>
                  </div>

                  {hasSelection ? (
                    <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#057A55] dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Selected
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#C24A06] dark:text-orange-300 shrink-0">
                      <AlertCircle className="w-4 h-4" aria-hidden="true" />
                      Required
                    </span>
                  )}
                </div>

                {/* Selected Candidate Preview */}
                {hasSelection ? (
                  <div
                    className={`p-3.5 rounded-[14px] border-[1.5px] bg-white/80 dark:bg-slate-900/45 ${palette.borderSoft} flex items-center gap-3.5`}
                  >
                    <div className={`p-0.5 rounded-[15px] ${palette.solidBar} shrink-0`}>
                      <CandidateAvatar
                        src={candidate.photoUrl}
                        name={candidate.name}
                        size="lg"
                        variant="accent"
                        colorIndex={colorIndex ?? idx}
                        className="border-white dark:border-[#121830]"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className={`text-[11.5px] font-semibold ${palette.label}`}>
                        Your selection
                      </p>
                      <p className={`text-[17px] font-bold truncate leading-snug ${palette.softText}`}>
                        {candidate.name}
                      </p>
                      {candidate.party ? (
                        <p className={`text-[12.5px] font-medium truncate ${palette.hint}`}>
                          {candidate.party}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-[14px] border-[1.5px] border-dashed border-[#D95D14]/60 dark:border-orange-400/45 bg-white/70 dark:bg-slate-900/35 flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-[11px] bg-[#E25E10] dark:bg-orange-500 text-white flex items-center justify-center shrink-0">
                      <AlertCircle className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-bold text-[#C24A06] dark:text-orange-200">
                        No candidate selected yet
                      </p>
                      <p className="text-[12.5px] text-[#80553B] dark:text-orange-300/80">
                        Choose a candidate for {position.title} before submitting.
                      </p>
                    </div>
                  </div>
                )}

                {/* Footer Row matching card rhythm */}
                <div
                  className={`pt-3.5 border-t flex items-center justify-between gap-3 ${
                    hasSelection ? palette.divider : "border-[#D95D14]/20 dark:border-orange-400/20"
                  }`}
                >
                  <span
                    className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium ${
                      hasSelection ? palette.hint : "text-[#80553B] dark:text-orange-300/80"
                    }`}
                  >
                    {hasSelection ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#0F9367] dark:text-emerald-400 stroke-[2.8]" aria-hidden="true" />
                        Ready to submit
                      </>
                    ) : (
                      "Selection needed"
                    )}
                  </span>

                  <Button
                    size="sm"
                    variant={hasSelection ? "secondary" : "primary"}
                    disabled={isVoting}
                    onClick={() => onEditPosition(idx)}
                    className="h-10 sm:h-9.5 px-4 shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    {hasSelection ? "Change" : "Select candidate"}
                  </Button>
                </div>
              </div>
            </motion.article>
          );
        })}
      </div>

      {/* Ballot Secrecy Assurance */}
      <div className="p-4 rounded-[16px] border-[1.5px] border-[#149368]/75 dark:border-emerald-400/45 bg-[#ECFDF5] dark:bg-emerald-500/[0.10] flex items-start gap-3">
        <span className="w-9 h-9 rounded-[10px] bg-[#0F9367] dark:bg-emerald-500 text-white shadow-[0_6px_14px_-6px_rgba(15,147,103,0.55)] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="space-y-0.5">
          <p className="text-[13.5px] font-bold text-[#0B4F39] dark:text-emerald-200">
            Your ballot is private and final once submitted
          </p>
          <p className="text-[12.5px] text-[#3B6B5B] dark:text-emerald-300/85 leading-relaxed">
            Selections are recorded separately from your identity. Each verified voter can submit one ballot only.
          </p>
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
        <Button
          variant="secondary"
          size="lg"
          disabled={isVoting}
          onClick={onBackToBallot}
          className="h-12 sm:h-11 justify-center"
        >
          <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          Back to ballot
        </Button>

        <Button
          variant="success"
          size="lg"
          disabled={!ballotComplete || isVoting || disabled}
          onClick={onOpenConfirm}
          className="h-12 sm:h-11 justify-center"
        >
          <Lock className="w-4 h-4" aria-hidden="true" />
          Submit ballot
        </Button>
      </div>
    </motion.section>
  );
};

export default VoterReviewSection;
