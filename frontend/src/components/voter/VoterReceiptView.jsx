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
import { getAccentPalette } from "../ui/status";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Dignified confirmation receipt displayed after a ballot is recorded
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
        statusLabel={isAlready ? "Already submitted" : t("ballotComplete")}
        statusTone={isAlready ? "accent" : "success"}
      />

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
          className={`w-full max-w-[600px] rounded-[20px] border-[1.5px] shadow-[0_14px_34px_-14px_rgba(15,23,42,0.16)] ${
            isAlready
              ? "border-[#7C63E6]/75 dark:border-violet-400/45 bg-[#F3F0FF] dark:bg-violet-500/[0.11]"
              : "border-[#149368]/75 dark:border-emerald-400/45 bg-[#ECFDF5] dark:bg-emerald-500/[0.10]"
          }`}
        >
          {/* Official Confirmation Header */}
          <div
            className={`px-6 sm:px-8 pt-8 pb-6 border-b text-center space-y-3.5 ${
              isAlready
                ? "border-[#7C63E6]/20 dark:border-violet-400/20"
                : "border-[#149368]/20 dark:border-emerald-400/20"
            }`}
          >
            <motion.div
              initial={{ scale: 0.82, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 320, damping: 22 }}
              className={`w-16 h-16 mx-auto rounded-[18px] text-white flex items-center justify-center ${
                isAlready
                  ? "bg-[#6552F0] dark:bg-violet-500 shadow-[0_10px_22px_-8px_rgba(101,82,240,0.55)]"
                  : "bg-[#0F9367] dark:bg-emerald-500 shadow-[0_10px_22px_-8px_rgba(15,147,103,0.55)]"
              }`}
            >
              {isAlready ? (
                <ShieldCheck className="w-8 h-8" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
              )}
            </motion.div>

            <div className="space-y-1.5">
              <p
                className={`text-[12.5px] font-semibold ${
                  isAlready
                    ? "text-[#3B268F] dark:text-violet-200"
                    : "text-[#0B4F39] dark:text-emerald-200"
                }`}
              >
                {electionTitle || "Official ballot receipt"}
              </p>
              <h1
                className={`text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-tight [text-wrap:balance] ${
                  isAlready
                    ? "text-[#3F29B5] dark:text-violet-200"
                    : "text-[#057A55] dark:text-emerald-200"
                }`}
              >
                {isAlready ? "Vote already submitted" : "Ballot submitted successfully"}
              </h1>
              <p
                className={`text-[14px] max-w-md mx-auto leading-relaxed ${
                  isAlready
                    ? "text-[#5E528A] dark:text-violet-300/85"
                    : "text-[#3B6B5B] dark:text-emerald-300/85"
                }`}
              >
                {isAlready
                  ? submissionMessage ||
                    "Your ballot is already safely recorded. No duplicate vote was created."
                  : `Thank you${user?.name ? `, ${user.name.split(" ")[0]}` : ""}. Your choices have been securely recorded.`}
              </p>
            </div>
          </div>

          {/* Receipt Body */}
          <div className="p-6 sm:p-8 space-y-6 text-start">
            {/* Key Receipt Details */}
            <div
              className={`rounded-[14px] border-[1.5px] bg-white/80 dark:bg-slate-900/45 divide-y text-[13.5px] ${
                isAlready
                  ? "border-[#8B74EC]/45 dark:border-violet-400/30 divide-[#7C63E6]/15 dark:divide-violet-400/15"
                  : "border-[#19A375]/45 dark:border-emerald-400/30 divide-[#149368]/15 dark:divide-emerald-400/15"
              }`}
            >
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[var(--sv-text-muted)]">Ballot status</span>
                <span
                  className={`font-semibold ${
                    isAlready
                      ? "text-[#3F29B5] dark:text-violet-300"
                      : "text-[#057A55] dark:text-emerald-300"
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

            {/* Fresh Submission Selection Cards matching Dashboard/Booth/Review */}
            {!isAlready && voteSummary?.selections?.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-[14px] font-bold text-[var(--sv-text)]">
                  {t("yourVotingSummary")}
                </h2>
                <ul className="space-y-2.5">
                  {voteSummary.selections.map((item, idx) => {
                    const palette = getAccentPalette(item.colorIndex ?? idx);
                    return (
                      <li
                        key={item.positionId}
                        className={`rounded-[16px] border-[1.5px] ${palette.border} ${palette.softBg}`}
                      >
                        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-[9px] ${palette.iconBox} text-[12px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums`}
                            >
                              {idx + 1}
                            </span>
                            <CandidateAvatar
                              src={item.candidatePhotoUrl}
                              name={item.candidateName}
                              size="sm"
                              variant="accent"
                              colorIndex={item.colorIndex ?? idx}
                            />
                            <div className="min-w-0">
                              <p className={`text-[11.5px] font-semibold truncate ${palette.label}`}>
                                {item.positionTitle}
                              </p>
                              <p className={`text-[14.5px] font-bold truncate ${palette.softText}`}>
                                {item.candidateName}
                              </p>
                              {item.party ? (
                                <p className={`text-[12px] truncate ${palette.hint}`}>
                                  {item.party}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#057A55] dark:text-emerald-300 shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                            {t("recorded")}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* SMS Verification Status (Fresh submission) */}
            {!isAlready && smsVerification && (
              <div
                className={`p-4 rounded-[14px] border-[1.5px] flex items-start gap-3 ${
                  smsVerification.status === "sent" || smsVerification.status === "queued"
                    ? "bg-[#EBF6FF] dark:bg-sky-500/[0.11] border-[#0D7EC1]/75 dark:border-sky-400/45"
                    : "bg-white/80 dark:bg-slate-900/45 border-[var(--sv-border)]"
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-[9px] inline-flex items-center justify-center shrink-0 ${
                    smsVerification.status === "sent" || smsVerification.status === "queued"
                      ? "bg-[#0E83C9] dark:bg-sky-500 text-white"
                      : "bg-slate-500 text-white"
                  }`}
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                </span>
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
              <Button onClick={onLogout} size="lg" className="w-full sm:w-auto h-11 justify-center">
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
