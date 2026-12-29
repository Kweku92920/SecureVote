import React from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import CandidateAvatar from "../ui/CandidateAvatar";
import { getAccentPalette } from "../ui/status";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Colour-coordinated final confirmation dialog before casting a ballot.
 * Matches the voting booth & ballot review palette seamlessly across states.
 */
const VoterConfirmationModal = ({
  open,
  submissionState = "idle", // idle | processing | failed_retryable
  submissionMessage = "",
  submissionCanRetry = true,
  isVoting = false,
  verifyingStatus = false,
  ballotComplete = false,
  selectedSummary = [],
  onClose,
  onConfirmSubmit,
  onVerifyStatus,
  onEditPosition,
}) => {
  const { t } = useLanguage();

  const title =
    submissionState === "processing"
      ? "Confirming your ballot"
      : submissionState === "failed_retryable"
        ? "Ballot not recorded"
        : "Confirm ballot submission";

  const description =
    submissionState === "processing"
      ? "Please keep this window open while we securely record your ballot."
      : submissionState === "failed_retryable"
        ? "No vote was recorded. Your selections are safely preserved below."
        : "Once submitted, your ballot cannot be changed or cast a second time.";

  const footer =
    submissionState === "processing" ? (
      !isVoting && !verifyingStatus ? (
        <Button variant="primary" onClick={onVerifyStatus} className="w-full sm:w-auto justify-center">
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Check ballot status
        </Button>
      ) : (
        <Button variant="success" loading disabled className="w-full sm:w-auto justify-center">
          {verifyingStatus ? "Checking status..." : t("castingBallot")}
        </Button>
      )
    ) : submissionState === "failed_retryable" ? (
      <>
        <Button variant="secondary" onClick={onClose} className="w-full sm:w-auto justify-center">
          Review selections
        </Button>
        {submissionCanRetry && (
          <Button variant="success" onClick={onConfirmSubmit} className="w-full sm:w-auto justify-center">
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Retry submission
          </Button>
        )}
      </>
    ) : (
      <>
        <Button
          variant="secondary"
          disabled={isVoting}
          onClick={onClose}
          className="w-full sm:w-auto justify-center"
        >
          {t("keepEditing")}
        </Button>
        <Button
          variant="success"
          loading={isVoting}
          disabled={isVoting || !ballotComplete}
          onClick={onConfirmSubmit}
          className="w-full sm:w-auto justify-center"
        >
          {!isVoting && <Lock className="w-4 h-4" aria-hidden="true" />}
          {isVoting ? t("castingBallot") : "Confirm & submit ballot"}
        </Button>
      </>
    );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="md"
      zIndex="z-[120]"
      footer={footer}
    >
      <div className="space-y-4">
        {submissionState === "processing" && (
          <div
            role="status"
            aria-live="polite"
            className="p-4 rounded-[12px] border border-indigo-200 dark:border-indigo-500/35 bg-indigo-50/80 dark:bg-indigo-500/10 flex items-start gap-3 text-start"
          >
            <Loader2
              className="w-5 h-5 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-[13.5px] font-semibold text-[var(--sv-text)]">
                Ballot still processing
              </p>
              <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                {submissionMessage}
              </p>
            </div>
          </div>
        )}

        {submissionState === "failed_retryable" && (
          <div
            role="alert"
            className="p-4 rounded-[12px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] flex items-start gap-3 text-start"
          >
            <AlertCircle
              className="w-5 h-5 text-[var(--sv-danger-text)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-[13.5px] font-semibold text-[var(--sv-danger-text)]">
                {submissionCanRetry ? "Submission failed — safe to retry" : "Ballot could not be submitted"}
              </p>
              <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                {submissionMessage}
              </p>
            </div>
          </div>
        )}

        {/* Coloured Summary Cards */}
        <ul className="space-y-2.5">
          {selectedSummary.map(({ position, candidate, colorIndex }, idx) => {
            const palette = getAccentPalette(colorIndex ?? idx);
            return (
              <li
                key={position.positionId}
                className={`p-3 rounded-[14px] border flex items-center justify-between gap-3 text-start ${palette.softBg} ${palette.border}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-[7px] bg-gradient-to-br ${palette.bar} text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums`}
                  >
                    {idx + 1}
                  </span>
                  <CandidateAvatar
                    src={candidate?.photoUrl}
                    name={candidate?.name}
                    size="sm"
                    variant="accent"
                    colorIndex={colorIndex ?? idx}
                  />
                  <div className="min-w-0">
                    <p className={`text-[11.5px] font-semibold truncate ${palette.softText}`}>
                      {position.title}
                    </p>
                    <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                      {candidate?.name || "—"}
                    </p>
                  </div>
                </div>

                {submissionState !== "processing" ? (
                  <button
                    type="button"
                    onClick={() => onEditPosition(idx)}
                    className={`text-[12px] font-semibold px-2.5 py-1 rounded-[7px] bg-white/80 dark:bg-slate-900/60 border ${palette.border} ${palette.softText} hover:brightness-95 transition-all shrink-0 cursor-pointer`}
                  >
                    {t("change")}
                  </button>
                ) : (
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>

        {submissionState === "idle" && (
          <div className="p-3 rounded-[10px] border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 flex items-center gap-2 text-[12.5px] font-medium text-emerald-800 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Ballot secrecy is strictly enforced upon submission.</span>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default VoterConfirmationModal;
