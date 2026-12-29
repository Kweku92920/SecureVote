import React from "react";
import {
  AlertCircle,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import CandidateAvatar from "../ui/CandidateAvatar";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Professional final confirmation dialog before casting a ballot.
 * Handles confirmation review, live processing verification, and retryable errors cleanly.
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

        {/* Compact Hairline Summary */}
        <ul className="rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] divide-y divide-[var(--sv-border)] overflow-hidden">
          {selectedSummary.map(({ position, candidate, colorIndex }, idx) => (
            <li
              key={position.positionId}
              className="px-3.5 py-3 flex items-center justify-between gap-3 text-start"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CandidateAvatar
                  src={candidate?.photoUrl}
                  name={candidate?.name}
                  size="sm"
                  variant="neutral"
                  colorIndex={colorIndex}
                />
                <div className="min-w-0">
                  <p className="text-[11.5px] font-medium text-[var(--sv-text-muted)] truncate">
                    {position.title}
                  </p>
                  <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                    {candidate?.name || "—"}
                  </p>
                </div>
              </div>

              {submissionState !== "processing" && (
                <button
                  type="button"
                  onClick={() => onEditPosition(idx)}
                  className="text-[12px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline shrink-0 cursor-pointer"
                >
                  {t("change")}
                </button>
              )}
            </li>
          ))}
        </ul>

        {submissionState === "idle" && (
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--sv-text-muted)]">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Ballot secrecy is strictly enforced upon submission.</span>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default VoterConfirmationModal;
