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
 * Final confirmation dialog before casting a ballot, matching the exact
 * rounded card, top accent stripe, numbered badge, and avatar style used
 * across the Voter Portal dashboard, voting booth, and review screen.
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
        <Button variant="primary" onClick={onVerifyStatus} className="w-full sm:w-auto h-11 justify-center">
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Check ballot status
        </Button>
      ) : (
        <Button variant="success" loading disabled className="w-full sm:w-auto h-11 justify-center">
          {verifyingStatus ? "Checking status..." : t("castingBallot")}
        </Button>
      )
    ) : submissionState === "failed_retryable" ? (
      <>
        <Button variant="secondary" onClick={onClose} className="w-full sm:w-auto h-11 justify-center">
          Review selections
        </Button>
        {submissionCanRetry && (
          <Button
            variant="success"
            disabled={isVoting}
            onClick={onConfirmSubmit}
            className="w-full sm:w-auto h-11 justify-center"
          >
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
          className="w-full sm:w-auto h-11 justify-center"
        >
          {t("keepEditing")}
        </Button>
        <Button
          variant="success"
          loading={isVoting}
          disabled={isVoting || !ballotComplete}
          onClick={onConfirmSubmit}
          className="w-full sm:w-auto h-11 justify-center"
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
            className="p-4 rounded-[14px] border-[1.5px] border-[#7C63E6]/75 dark:border-violet-400/45 bg-[#F3F0FF] dark:bg-violet-500/[0.11] flex items-start gap-3 text-start"
          >
            <span className="w-8 h-8 rounded-[9px] bg-[#6552F0] dark:bg-violet-500 text-white inline-flex items-center justify-center shrink-0">
              <Loader2 className="w-4.5 h-4.5 animate-spin" aria-hidden="true" />
            </span>
            <div className="space-y-0.5">
              <p className="text-[13.5px] font-bold text-[#3B268F] dark:text-violet-200">
                Ballot still processing
              </p>
              <p className="text-[12.5px] text-[#5E528A] dark:text-violet-300/85 leading-relaxed">
                {submissionMessage}
              </p>
            </div>
          </div>
        )}

        {submissionState === "failed_retryable" && (
          <div
            role="alert"
            className="p-4 rounded-[14px] border-[1.5px] border-[#DC3B5E]/75 dark:border-rose-400/45 bg-[#FFF1F3] dark:bg-rose-500/[0.11] flex items-start gap-3 text-start"
          >
            <span className="w-8 h-8 rounded-[9px] bg-[#E0355B] dark:bg-rose-500 text-white inline-flex items-center justify-center shrink-0">
              <AlertCircle className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
            <div className="space-y-0.5">
              <p className="text-[13.5px] font-bold text-[#831833] dark:text-rose-200">
                {submissionCanRetry ? "Submission failed — safe to retry" : "Ballot could not be submitted"}
              </p>
              <p className="text-[12.5px] text-[#874B5A] dark:text-rose-300/85 leading-relaxed">
                {submissionMessage}
              </p>
            </div>
          </div>
        )}

        {/* Matching Full-Perimeter Tinted Summary Cards */}
        <ul className="space-y-2.5">
          {selectedSummary.map(({ position, candidate, colorIndex }, idx) => {
            const palette = getAccentPalette(colorIndex ?? idx);
            return (
              <li
                key={position.positionId}
                className={`rounded-[16px] border-[1.5px] ${palette.border} ${palette.softBg} text-start`}
              >
                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-[9px] ${palette.iconBox} text-[12px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums`}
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
                      <p className={`text-[11.5px] font-semibold truncate ${palette.label}`}>
                        {position.title}
                      </p>
                      <p className={`text-[14.5px] font-bold truncate ${palette.softText}`}>
                        {candidate?.name || "—"}
                      </p>
                    </div>
                  </div>

                  {submissionState !== "processing" ? (
                    <button
                      type="button"
                      onClick={() => onEditPosition(idx)}
                      className={`text-[12px] font-semibold px-3 py-1.5 rounded-[9px] border-[1.5px] bg-white/85 dark:bg-slate-900/55 ${palette.borderSoft} ${palette.label} hover:bg-white dark:hover:bg-slate-900 transition-colors shrink-0 cursor-pointer`}
                    >
                      {t("change")}
                    </button>
                  ) : (
                    <span className="w-6 h-6 rounded-[7px] bg-[#0F9367] dark:bg-emerald-500 text-white inline-flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {submissionState === "idle" && (
          <div className="p-3.5 rounded-[14px] border-[1.5px] border-[#149368]/75 dark:border-emerald-400/45 bg-[#ECFDF5] dark:bg-emerald-500/[0.10] flex items-center gap-2.5 text-[12.5px] font-semibold text-[#0B4F39] dark:text-emerald-200">
            <span className="w-7 h-7 rounded-[8px] bg-[#0F9367] dark:bg-emerald-500 text-white inline-flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <span>Ballot secrecy is strictly enforced upon submission.</span>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default VoterConfirmationModal;
