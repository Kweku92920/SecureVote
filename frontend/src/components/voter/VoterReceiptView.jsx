import React from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
import VoterHeader from "./VoterHeader";
import CandidateAvatar from "../ui/CandidateAvatar";
import Button from "../ui/Button";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Dignified, authoritative confirmation receipt displayed after a ballot is recorded
 * or when a voter returns after having already submitted once.
 */
const VoterReceiptView = ({
  variant = "recorded", // "recorded" | "already_submitted"
  user,
  electionTitle,
  voteSummary,
  alreadySubmittedInfo,
  submissionMessage,
  onLogout,
}) => {
  const { t } = useLanguage();
  const isAlready = variant === "already_submitted";
  const smsVerification = isAlready
    ? alreadySubmittedInfo?.smsVerification
    : voteSummary?.smsVerification;

  const formattedTimestamp = (value) => {
    if (!value) return null;
    try {
      return new Date(value).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return null;
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
      <VoterHeader
        mode="status"
        electionTitle={electionTitle}
        statusLabel={isAlready ? "Already submitted" : t("ballotComplete")}
        statusTone={isAlready ? "accent" : "success"}
      />

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-[580px] rounded-[20px] border border-[var(--sv-border)] bg-[var(--sv-surface)] overflow-hidden shadow-[var(--sv-shadow-card-hover)]"
        >
          {/* Official Header Strip */}
          <div className="px-6 sm:px-8 pt-8 pb-6 border-b border-[var(--sv-border)] text-center space-y-3.5">
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 320, damping: 22 }}
              className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center ${
                isAlready
                  ? "bg-indigo-50 text-indigo-600 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/35"
                  : "bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35"
              }`}
            >
              {isAlready ? (
                <ShieldCheck className="w-8 h-8" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
              )}
            </motion.div>

            <div className="space-y-1.5">
              <p className="text-[12.5px] font-semibold text-[var(--sv-text-muted)]">
                {electionTitle || "Official ballot receipt"}
              </p>
              <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] text-[var(--sv-text)] leading-tight [text-wrap:balance]">
                {isAlready ? "Vote already submitted" : "Ballot recorded successfully"}
              </h1>
              <p className="text-[14px] text-[var(--sv-text-secondary)] max-w-md mx-auto leading-relaxed">
                {isAlready
                  ? submissionMessage ||
                    "Your ballot is already safely recorded in the system. No duplicate vote was created."
                  : `Thank you${user?.name ? `, ${user.name.split(" ")[0]}` : ""}. Your selections have been securely counted and recorded.`}
              </p>
            </div>
          </div>

          {/* Receipt Body */}
          <div className="p-6 sm:p-8 space-y-6 text-start">
            {/* Key Metadata Rows */}
            <div className="rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] divide-y divide-[var(--sv-border)] text-[13.5px]">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[var(--sv-text-muted)]">Ballot status</span>
                <span
                  className={`font-semibold ${
                    isAlready
                      ? "text-indigo-700 dark:text-indigo-300"
                      : "text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  {isAlready ? "Recorded once" : "Confirmed & recorded"}
                </span>
              </div>

              {(isAlready ? alreadySubmittedInfo?.positionsSubmitted : voteSummary?.positionsSubmitted) > 0 && (
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[var(--sv-text-muted)]">Positions counted</span>
                  <span className="font-semibold text-[var(--sv-text)] tabular-nums">
                    {isAlready
                      ? alreadySubmittedInfo.positionsSubmitted
                      : voteSummary.positionsSubmitted}
                  </span>
                </div>
              )}

              {formattedTimestamp(
                isAlready ? alreadySubmittedInfo?.recordedAt : voteSummary?.submittedAt
              ) && (
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[var(--sv-text-muted)]">Submitted at</span>
                  <span className="font-semibold text-[var(--sv-text)] tabular-nums">
                    {formattedTimestamp(
                      isAlready ? alreadySubmittedInfo?.recordedAt : voteSummary?.submittedAt
                    )}
                  </span>
                </div>
              )}

              {isAlready && smsVerification?.code && (
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[var(--sv-text-muted)]">Verification code</span>
                  <span className="font-mono font-bold px-2.5 py-0.5 rounded-[6px] bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text)]">
                    {smsVerification.code}
                  </span>
                </div>
              )}
            </div>

            {/* Fresh Submission Selection Summary */}
            {!isAlready && voteSummary?.selections?.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-[14px] font-bold text-[var(--sv-text)]">
                  {t("yourVotingSummary")}
                </h2>
                <ul className="rounded-[12px] border border-[var(--sv-border)] divide-y divide-[var(--sv-border)] overflow-hidden">
                  {voteSummary.selections.map((item, idx) => (
                    <li
                      key={item.positionId}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <CandidateAvatar
                          src={item.candidatePhotoUrl}
                          name={item.candidateName}
                          size="sm"
                          variant="neutral"
                          colorIndex={item.colorIndex ?? idx}
                        />
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium text-[var(--sv-text-muted)] truncate">
                            {item.positionTitle}
                          </p>
                          <p className="text-[14.5px] font-bold text-[var(--sv-text)] truncate">
                            {item.candidateName}
                          </p>
                          {item.party ? (
                            <p className="text-[12px] text-[var(--sv-text-secondary)] truncate">
                              {item.party}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                        {t("recorded")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* SMS Verification Status (Fresh submission) */}
            {!isAlready && smsVerification && (
              <div
                className={`p-4 rounded-[12px] border flex items-start gap-3 ${
                  smsVerification.status === "sent" || smsVerification.status === "queued"
                    ? "bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30"
                    : "bg-[var(--sv-surface-hover)] border-[var(--sv-border)]"
                }`}
              >
                <MessageSquare
                  className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${
                    smsVerification.status === "sent" || smsVerification.status === "queued"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-[var(--sv-text-muted)]"
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-1">
                  <p className="text-[13px] font-semibold text-[var(--sv-text)]">
                    {smsVerification.status === "sent"
                      ? `SMS verification sent to ${user?.phone}`
                      : smsVerification.status === "queued"
                        ? `SMS confirmation queued for ${user?.phone}`
                        : "SMS verification reference recorded"}
                  </p>
                  <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                    {smsVerification.status === "sent"
                      ? "A confirmation text has been sent to your registered phone number."
                      : smsVerification.status === "queued"
                        ? "Your ballot is safely recorded. Your confirmation SMS is being sent in the background—you can keep this code for your records."
                        : smsVerification.status === "not_configured"
                          ? "Live SMS delivery is not yet enabled by the administrator. Keep this reference code for your records."
                          : "We could not deliver the text message right now, but your vote is safely recorded."}
                  </p>
                  {smsVerification.code && (
                    <p className="text-[12.5px] font-medium text-[var(--sv-text)] pt-1">
                      Verification code:{" "}
                      <span className="font-mono font-bold px-2 py-0.5 rounded-[6px] bg-[var(--sv-surface)] border border-[var(--sv-border)]">
                        {smsVerification.code}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--sv-text-muted)]">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                Ballot secrecy preserved
              </span>
              <Button onClick={onLogout} size="lg" className="w-full sm:w-auto justify-center">
                {t("doneAndSignOut")}
                <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  );
};

export default VoterReceiptView;
