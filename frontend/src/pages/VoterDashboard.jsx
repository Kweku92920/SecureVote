import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { toast } from "react-toastify";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  Vote,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import useTimer from "../hooks/useTimer";
import { api } from "../lib/api";
import BrandLogo from "../components/BrandLogo";
import {
  Button,
  CandidateAvatar,
  CandidateCard,
  EmptyState,
  Skeleton,
  getAccentPalette,
} from "../components/ui";
import VoterHeader from "../components/voter/VoterHeader";
import VoterProgressStepper from "../components/voter/VoterProgressStepper";
import VoterReviewSection from "../components/voter/VoterReviewSection";
import VoterConfirmationModal from "../components/voter/VoterConfirmationModal";
import VoterReceiptView from "../components/voter/VoterReceiptView";

const getEncouragement = (selectedCount, totalCount, t) => {
  if (totalCount === 0) return t("encourageNone");
  if (selectedCount === 0) return t("encourageStart");
  if (selectedCount === totalCount) return t("encourageAll");
  if (selectedCount === totalCount - 1) return t("encourageOneLeft");
  if (selectedCount >= Math.ceil(totalCount / 2)) return t("encourageHalf");
  return t("encourageKeepGoing");
};

const makeSubmissionId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sub_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  return `sub_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const formatCloseTime = (iso) => {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
};

const VoterDashboard = ({ user, onLogout }) => {
  const { t } = useLanguage();

  const [positions, setPositions] = useState([]);
  const [loadingPositions, setLoadingPositions] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [deviceBlocked, setDeviceBlocked] = useState(false);
  const [deviceBlockedMessage, setDeviceBlockedMessage] = useState("");
  const [selectedCandidates, setSelectedCandidates] = useState({});
  // viewMode: "overview" | "booth" | "review"
  const [viewMode, setViewMode] = useState("overview");
  const [currentStep, setCurrentStep] = useState(0);
  const [stepDirection, setStepDirection] = useState(1);
  const [isVoting, setIsVoting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sessionLocked, setSessionLocked] = useState(false);
  const [voteSummary, setVoteSummary] = useState(null);
  const [submissionState, setSubmissionState] = useState("idle"); // idle | processing | recorded | already_submitted | failed_retryable
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [submissionCanRetry, setSubmissionCanRetry] = useState(true);
  const [verifyingStatus, setVerifyingStatus] = useState(false);
  const [alreadySubmittedInfo, setAlreadySubmittedInfo] = useState(null);

  const submissionIdRef = useRef(null);
  const submittingRef = useRef(false);
  const electionClockOffsetRef = useRef(0);
  const expiredPositionsSyncRef = useRef(new Set());

  const voterId = user?.id;
  const sessionExpiresAt = user?.sessionExpiresAt;

  const loadPositions = useCallback(
    async ({ silent = false } = {}) => {
      if (!voterId) return;
      try {
        if (!silent) setLoadingPositions(true);
        if (!silent) setLoadError("");
        setDeviceBlocked(false);
        setDeviceBlockedMessage("");
        const list = await api.get(`/positions/active?voterId=${encodeURIComponent(voterId)}`);
        const sample = Array.isArray(list) ? list.find((item) => item?.serverTime) : null;
        if (sample?.serverTime) {
          const serverMs = new Date(sample.serverTime).getTime();
          if (!Number.isNaN(serverMs)) {
            electionClockOffsetRef.current = serverMs - Date.now();
          }
        }
        setPositions(list);
      } catch (error) {
        if (error?.status === 403 && error?.data?.code === "DEVICE_NOT_AUTHORIZED") {
          setDeviceBlocked(true);
          setDeviceBlockedMessage(
            error.message ||
              "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator."
          );
        }
        if (!silent) {
          setLoadError(error.message);
          toast.error(error.message);
        }
      } finally {
        if (!silent) setLoadingPositions(false);
      }
    },
    [voterId]
  );

  useEffect(() => {
    loadPositions();
  }, [loadPositions]);

  // Monitor election end-times against server clock offset
  useEffect(() => {
    if (!voterId || voteSummary || submissionState === "recorded" || submissionState === "already_submitted") {
      return undefined;
    }
    const positionsWithEnd = positions.filter((p) => p?.endTime);
    if (!positionsWithEnd.length) return undefined;

    const timerId = window.setInterval(() => {
      const serverNow = Date.now() + electionClockOffsetRef.current;
      let expired = false;
      for (const pos of positionsWithEnd) {
        const endMs = new Date(pos.endTime).getTime();
        if (Number.isNaN(endMs)) continue;
        const key = `${pos.electionId}:${endMs}`;
        if (serverNow >= endMs && !expiredPositionsSyncRef.current.has(key)) {
          expiredPositionsSyncRef.current.add(key);
          expired = true;
        }
      }
      if (expired) {
        toast.info("Voting has ended for a scheduled election.");
        setShowConfirm(false);
        setViewMode("overview");
        loadPositions({ silent: true });
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [voterId, positions, voteSummary, submissionState, loadPositions]);

  const primaryElectionTitle = useMemo(() => {
    const firstWithTitle = positions.find((p) => p?.electionTitle);
    return firstWithTitle?.electionTitle || "";
  }, [positions]);

  const earliestEndTime = useMemo(() => {
    const dates = positions
      .map((p) => (p?.endTime ? new Date(p.endTime).getTime() : NaN))
      .filter((ms) => !Number.isNaN(ms));
    if (!dates.length) return null;
    return formatCloseTime(new Date(Math.min(...dates)).toISOString());
  }, [positions]);

  const pendingPositions = useMemo(
    () => positions.filter((position) => !position.hasVoted),
    [positions]
  );

  const completedCount = useMemo(
    () => positions.filter((position) => position.hasVoted).length,
    [positions]
  );

  const selectedCount = useMemo(
    () => pendingPositions.filter((position) => Boolean(selectedCandidates[position.positionId])).length,
    [pendingPositions, selectedCandidates]
  );

  const ballotComplete = useMemo(
    () => pendingPositions.length > 0 && selectedCount === pendingPositions.length,
    [pendingPositions.length, selectedCount]
  );

  const selectedSummary = useMemo(
    () =>
      pendingPositions.map((position, idx) => {
        const candidate = (position.candidates || []).find(
          (item) => item.id === selectedCandidates[position.positionId]
        );
        return { position, candidate, colorIndex: idx };
      }),
    [pendingPositions, selectedCandidates]
  );

  const buildRecordedSummary = useCallback(
    (payload, fallbackCount) => ({
      submittedAt: payload?.recordedAt || new Date().toISOString(),
      positionsSubmitted: payload?.positionsSubmitted ?? fallbackCount,
      smsVerification: payload?.smsVerification || null,
      selections: selectedSummary.map(({ position, candidate, colorIndex }) => ({
        positionId: position.positionId,
        positionTitle: position.title,
        candidateName: candidate?.name || "Unknown candidate",
        candidatePhotoUrl: candidate?.photoUrl || "",
        party: candidate?.party || "",
        colorIndex,
      })),
    }),
    [selectedSummary]
  );

  const verifySubmissionStatus = useCallback(
    async ({ maxAttempts = 1 } = {}) => {
      if (!voterId) return "unknown";
      setVerifyingStatus(true);
      setSubmissionState("processing");
      setSubmissionMessage(
        "Verifying with the server whether your vote was recorded. Please do not close this page."
      );

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        if (attempt > 0) await sleep(attempt * 1500);
        try {
          const check = await api.post(
            "/ballots/confirm",
            {
              voterId,
              submissionId: submissionIdRef.current,
            },
            { timeoutMs: 10000, skipAuthRedirect: true }
          );

          if (check?.confirmationStatus === "recorded") {
            setVoteSummary(buildRecordedSummary(check, pendingPositions.length));
            setSubmissionState("recorded");
            setSubmissionMessage("");
            setShowConfirm(false);
            setViewMode("overview");
            setVerifyingStatus(false);
            setIsVoting(false);
            submittingRef.current = false;
            toast.success(t("voteSubmittedToast"));
            return "recorded";
          }

          if (check?.confirmationStatus === "already_submitted") {
            setAlreadySubmittedInfo({
              recordedAt: check.recordedAt || null,
              positionsSubmitted: check.positionsSubmitted ?? pendingPositions.length,
              smsVerification: check.smsVerification || null,
            });
            setSubmissionState("already_submitted");
            setSubmissionMessage(
              check.message || "Your ballot has already been submitted and recorded."
            );
            setShowConfirm(false);
            setViewMode("overview");
            setVerifyingStatus(false);
            setIsVoting(false);
            submittingRef.current = false;
            return "already_submitted";
          }

          if (check?.confirmationStatus === "not_recorded") {
            setSubmissionState("failed_retryable");
            setSubmissionCanRetry(Boolean(check.canRetry ?? true));
            setSubmissionMessage(
              "No vote was recorded for your account. Your selections are saved and you can safely retry submitting."
            );
            setVerifyingStatus(false);
            setIsVoting(false);
            submittingRef.current = false;
            return "not_recorded";
          }

          if (check?.confirmationStatus === "failed_retryable") {
            setSubmissionState("failed_retryable");
            setSubmissionCanRetry(Boolean(check.canRetry));
            setSubmissionMessage(check.message || "Your vote could not be recorded.");
            setVerifyingStatus(false);
            setIsVoting(false);
            submittingRef.current = false;
            return "failed_retryable";
          }
        } catch (error) {
          if (error?.status === 403 && error?.data?.code === "DEVICE_NOT_AUTHORIZED") {
            setDeviceBlocked(true);
            setDeviceBlockedMessage(
              error.message ||
                "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator."
            );
            setShowConfirm(false);
            setViewMode("overview");
            setVerifyingStatus(false);
            setIsVoting(false);
            submittingRef.current = false;
            return "unauthorized_device";
          }
          // Still unreachable — retry up to maxAttempts, then remain safely in "processing".
        }
      }

      setVerifyingStatus(false);
      setIsVoting(false);
      submittingRef.current = false;
      setSubmissionState("processing");
      setSubmissionMessage(
        "We could not confirm your vote yet because the connection was interrupted. Please tap Check ballot status before leaving—do not assume it failed."
      );
      return "unknown";
    },
    [voterId, pendingPositions.length, buildRecordedSummary, t]
  );

  const submitBallot = useCallback(
    async ({ auto = false } = {}) => {
      if (!voterId || submittingRef.current || isVoting || sessionLocked) return;

      const votes = pendingPositions.map((position) => ({
        positionId: position.positionId,
        candidateId: selectedCandidates[position.positionId],
      }));

      if (!votes.length) {
        if (!auto) toast.error("No active positions are available to vote on.");
        return;
      }

      const missing = pendingPositions.filter((position) => !selectedCandidates[position.positionId]);
      if (missing.length) {
        if (auto) {
          setSessionLocked(true);
          toast.error("Session expired before your ballot was complete. Voting is locked.");
          onLogout?.();
        } else {
          toast.error(`Select a candidate for: ${missing.map((p) => p.title).join(", ")}`);
        }
        return;
      }

      // Reuse the same idempotency token across retries of the same ballot attempt.
      if (!submissionIdRef.current) {
        submissionIdRef.current = makeSubmissionId();
      }

      submittingRef.current = true;
      setShowConfirm(true);
      setIsVoting(true);
      setSubmissionState("processing");
      setSubmissionMessage(
        "Submitting your ballot securely. Please do not close or refresh this page."
      );

      try {
        const result = await api.post(
          "/ballots/submit",
          {
            voterId,
            submissionId: submissionIdRef.current,
            votes,
            revokeAfterSubmit: true,
          },
          { timeoutMs: 15000 }
        );

        setVoteSummary(buildRecordedSummary(result, votes.length));
        setSubmissionState("recorded");
        setSubmissionMessage("");
        setShowConfirm(false);
        setViewMode("overview");
        submittingRef.current = false;
        setIsVoting(false);
        toast.success(auto ? t("autoSubmitToast") : t("voteSubmittedToast"));
      } catch (error) {
        if (error?.status === 403 && error?.data?.code === "DEVICE_NOT_AUTHORIZED") {
          setDeviceBlocked(true);
          setDeviceBlockedMessage(
            error.message ||
              "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator."
          );
          setShowConfirm(false);
          setViewMode("overview");
          submittingRef.current = false;
          setIsVoting(false);
          return;
        }
        const serverStatus = error?.data?.confirmationStatus;

        if (serverStatus === "already_submitted" || error?.status === 409) {
          setAlreadySubmittedInfo({
            recordedAt: error?.data?.recordedAt || null,
            positionsSubmitted: error?.data?.positionsSubmitted ?? votes.length,
            smsVerification: error?.data?.smsVerification || null,
          });
          setSubmissionState("already_submitted");
          setSubmissionMessage(
            error?.data?.message || "Your ballot has already been submitted and recorded."
          );
          setShowConfirm(false);
          setViewMode("overview");
          submittingRef.current = false;
          setIsVoting(false);
          return;
        }

        // Network drop, timeout, or 5xx error: NEVER assume failed — verify with server first!
        if (!error?.status || error.status === 0 || error.status >= 500) {
          await verifySubmissionStatus({ maxAttempts: 3 });
          return;
        }

        // Explicit pre-commit validation rejection: guaranteed NOT recorded.
        submittingRef.current = false;
        setIsVoting(false);
        setSubmissionState("failed_retryable");
        setSubmissionCanRetry(error?.data?.canRetry !== false);
        setSubmissionMessage(
          error?.message || "Your ballot was not recorded. Please review and try again."
        );
        if (auto) {
          toast.error("Session expired. Your ballot was not recorded—please try again.");
        }
      }
    },
    [
      voterId,
      isVoting,
      sessionLocked,
      pendingPositions,
      selectedCandidates,
      buildRecordedSummary,
      verifySubmissionStatus,
      onLogout,
      t,
    ]
  );

  const handleSessionExpire = useCallback(() => {
    if (voteSummary || submissionState === "already_submitted" || submissionState === "processing") {
      return;
    }
    if (ballotComplete) {
      submitBallot({ auto: true });
      return;
    }
    setSessionLocked(true);
    toast.error(t("sessionExpiredToast"));
    onLogout?.();
  }, [voteSummary, submissionState, ballotComplete, submitBallot, onLogout, t]);

  const { formatted, remainingMs, isExpired, isLocked } = useTimer(sessionExpiresAt, {
    enabled:
      Boolean(sessionExpiresAt) &&
      !sessionLocked &&
      !voteSummary &&
      submissionState !== "already_submitted" &&
      submissionState !== "processing",
    onExpire: handleSessionExpire,
  });

  const isClosingSoon = remainingMs > 0 && remainingMs <= 120_000;
  const sessionExpiredNow = isLocked || isExpired;

  const openBallot = (startIndex = 0) => {
    if (sessionLocked || isExpired) {
      toast.error("Your voting session has expired.");
      return;
    }
    setStepDirection(1);
    setCurrentStep(Math.min(Math.max(startIndex, 0), Math.max(pendingPositions.length - 1, 0)));
    setViewMode("booth");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openReview = useCallback(() => {
    if (sessionLocked || isExpired) {
      toast.error("Your voting session has expired.");
      return;
    }
    setViewMode("review");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [sessionLocked, isExpired]);

  const currentPosition = pendingPositions[currentStep] || null;
  const currentSelection = currentPosition ? selectedCandidates[currentPosition.positionId] : "";
  const canAdvance = Boolean(currentSelection);
  const isLastStep = currentStep >= pendingPositions.length - 1;

  const goToStep = useCallback(
    (nextIdx) => {
      if (nextIdx < 0 || nextIdx >= pendingPositions.length) return;
      setStepDirection(nextIdx >= currentStep ? 1 : -1);
      setCurrentStep(nextIdx);
      setViewMode("booth");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [pendingPositions.length, currentStep]
  );

  const handleSelectCandidate = useCallback((positionId, candidateId) => {
    setSelectedCandidates((current) => ({
      ...current,
      [positionId]: candidateId,
    }));
  }, []);

  const handleCloseConfirm = () => {
    if (submissionState === "processing") return;
    setShowConfirm(false);
    if (submissionState === "failed_retryable") {
      setSubmissionState("idle");
      setSubmissionMessage("");
    }
  };

  const handleEditFromConfirm = (idx) => {
    if (submissionState === "processing") return;
    setShowConfirm(false);
    setSubmissionState("idle");
    setSubmissionMessage("");
    goToStep(idx);
  };

  // Keyboard shortcuts while inside the ballot booth for accessible navigation
  useEffect(() => {
    if (viewMode !== "booth" || showConfirm || !currentPosition) return undefined;
    const onKeyDown = (e) => {
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.tagName === "SELECT"
      ) {
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const candidate = (currentPosition.candidates || [])[idx];
        if (candidate) {
          handleSelectCandidate(currentPosition.positionId, candidate.id);
        }
        return;
      }
      if (e.key === "ArrowRight" && canAdvance && !isLastStep) {
        goToStep(currentStep + 1);
      } else if (e.key === "ArrowLeft" && currentStep > 0) {
        goToStep(currentStep - 1);
      } else if (e.key === "Enter") {
        if (isLastStep && ballotComplete) {
          openReview();
        } else if (canAdvance && !isLastStep) {
          goToStep(currentStep + 1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    viewMode,
    showConfirm,
    currentPosition,
    currentStep,
    canAdvance,
    isLastStep,
    ballotComplete,
    handleSelectCandidate,
    goToStep,
    openReview,
  ]);

  // ── Immediate lock-out if device access is revoked during an active voting session
  if (deviceBlocked) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
          <VoterHeader
            mode="status"
            statusLabel="Access Denied"
            statusTone="danger"
          />
          <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
            <div className="w-full max-w-[460px] rounded-[20px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-6 sm:p-8 text-center space-y-5 shadow-[var(--sv-shadow-card)]">
              <div className="w-12 h-12 mx-auto rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)] text-[var(--sv-danger-text)] flex items-center justify-center">
                <ShieldAlert className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h1 className="text-[21px] font-bold tracking-[-0.02em] text-[var(--sv-text)]">
                  Access Denied
                </h1>
                <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                  {deviceBlockedMessage ||
                    "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator."}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                <Button variant="secondary" onClick={loadPositions} className="justify-center">
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  Check access again
                </Button>
                <Button onClick={onLogout} className="justify-center">
                  Return to sign-in
                </Button>
              </div>
            </div>
          </main>
        </div>
      </MotionConfig>
    );
  }

  // ── Already Submitted Receipt Screen
  if (submissionState === "already_submitted") {
    return (
      <MotionConfig reducedMotion="user">
        <VoterReceiptView
          variant="already_submitted"
          user={user}
          electionTitle={primaryElectionTitle}
          alreadySubmittedInfo={alreadySubmittedInfo}
          submissionMessage={submissionMessage}
          onLogout={onLogout}
        />
      </MotionConfig>
    );
  }

  // ── Newly Recorded Ballot Receipt Screen
  if (voteSummary) {
    return (
      <MotionConfig reducedMotion="user">
        <VoterReceiptView
          variant="recorded"
          user={user}
          electionTitle={primaryElectionTitle}
          voteSummary={voteSummary}
          onLogout={onLogout}
        />
      </MotionConfig>
    );
  }

  // ── Focused Voting Booth & Dedicated Review Selections Views
  if (viewMode === "booth" || viewMode === "review") {
    const chosenCandidate = currentPosition?.candidates?.find((c) => c.id === currentSelection);
    const isReview = viewMode === "review";

    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
          <VoterHeader
            mode="booth"
            exitLabel={t("exitBooth")}
            onExitBooth={() => setViewMode("overview")}
            centerLabel={
              isReview
                ? `Review · ${pendingPositions.length} ${
                    pendingPositions.length === 1 ? t("positionSingular") : t("positionPlural")
                  }`
                : t("raceOf", { current: currentStep + 1, total: pendingPositions.length })
            }
            sessionExpiresAt={sessionExpiresAt}
            formattedTime={formatted}
            isClosingSoon={isClosingSoon}
            isExpired={sessionExpiredNow}
          />

          <VoterProgressStepper
            positions={pendingPositions}
            selectedCandidates={selectedCandidates}
            currentStep={currentStep}
            isReview={isReview}
            ballotComplete={ballotComplete}
            statusLabel={getEncouragement(selectedCount, pendingPositions.length, t)}
            onSelectStep={(index) => goToStep(index)}
            onGoToReview={openReview}
          />

          <main
            className={`flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 overflow-x-clip ${
              isReview ? "pb-12" : "pb-28 sm:pb-32"
            }`}
          >
            <AnimatePresence mode="wait" custom={stepDirection}>
              {isReview ? (
                <VoterReviewSection
                  key="review-section"
                  electionTitle={primaryElectionTitle}
                  selectedSummary={selectedSummary}
                  ballotComplete={ballotComplete}
                  isVoting={isVoting}
                  disabled={sessionExpiredNow || sessionLocked}
                  onEditPosition={(idx) => goToStep(idx)}
                  onBackToBallot={() => goToStep(Math.max(pendingPositions.length - 1, 0))}
                  onOpenConfirm={() => setShowConfirm(true)}
                />
              ) : (
                currentPosition && (
                  <motion.section
                    key={currentPosition.positionId}
                    custom={stepDirection}
                    initial={{ opacity: 0, x: stepDirection * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -stepDirection * 24 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-6 text-start"
                  >
                    {/* Colour-Accented Position Header */}
                    {(() => {
                      const posPalette = getAccentPalette(currentStep);
                      return (
                        <div
                          className={`rounded-[18px] border ${posPalette.border} ${posPalette.softBg} px-5 py-4.5 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                        >
                          <div className="space-y-1 max-w-2xl">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-[7px] bg-gradient-to-r ${posPalette.bar} text-white text-[11.5px] font-bold tabular-nums shadow-xs`}
                              >
                                {t("stepOfPickOne", {
                                  current: currentStep + 1,
                                  total: pendingPositions.length,
                                })}
                              </span>
                              {currentPosition.electionTitle ? (
                                <span className={`text-[12.5px] font-semibold ${posPalette.softText}`}>
                                  {currentPosition.electionTitle}
                                </span>
                              ) : null}
                            </div>
                            <h1 className="text-[25px] sm:text-[31px] font-bold tracking-[-0.025em] text-[var(--sv-text)] leading-tight [text-wrap:balance]">
                              {currentPosition.title}
                            </h1>
                            {currentPosition.description && (
                              <p className="text-[14px] text-[var(--sv-text-secondary)] leading-relaxed pt-0.5">
                                {currentPosition.description}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0 self-start sm:self-center px-3.5 py-2 rounded-[11px] bg-white/80 dark:bg-slate-900/50 border border-[var(--sv-border)] text-center">
                            <p className={`text-[18px] font-bold leading-none tabular-nums ${posPalette.softText}`}>
                              {(currentPosition.candidates || []).length}
                            </p>
                            <p className="text-[11px] font-semibold text-[var(--sv-text-muted)] mt-0.5">
                              {(currentPosition.candidates || []).length === 1 ? "candidate" : "candidates"}
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Candidates Grid */}
                    <div
                      className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch"
                      role="radiogroup"
                      aria-label={currentPosition.title}
                    >
                      {(currentPosition.candidates || []).map((candidate, cIdx) => (
                        <CandidateCard
                          key={candidate.id}
                          candidate={candidate}
                          positionTitle={currentPosition.title}
                          colorIndex={currentStep + cIdx}
                          shortcutKey={cIdx < 9 ? cIdx + 1 : null}
                          selected={selectedCandidates[currentPosition.positionId] === candidate.id}
                          onSelect={() =>
                            handleSelectCandidate(currentPosition.positionId, candidate.id)
                          }
                        />
                      ))}
                    </div>

                    <p className="hidden sm:block text-[12px] text-[var(--sv-text-muted)]">
                      {t("tipKeys", { count: (currentPosition.candidates || []).length })}
                    </p>
                  </motion.section>
                )
              )}
            </AnimatePresence>
          </main>

          {/* Sticky Bottom Navigation Bar (only while selecting candidates) */}
          {!isReview && (
            <footer className="fixed bottom-0 inset-x-0 z-30 bg-[var(--sv-surface)]/95 backdrop-blur-md border-t border-[var(--sv-border)]">
              <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0 text-start hidden sm:flex items-center gap-3">
                  {chosenCandidate ? (
                    <>
                      <CandidateAvatar
                        src={chosenCandidate.photoUrl}
                        name={chosenCandidate.name}
                        size="sm"
                        variant="accent"
                        colorIndex={currentStep}
                      />
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Selected for {currentPosition?.title}
                        </p>
                        <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                          {chosenCandidate.name}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-medium text-[var(--sv-text-muted)]">
                        {currentPosition?.title}
                      </p>
                      <p className="text-[13.5px] font-semibold text-[var(--sv-text-secondary)]">
                        {t("tapCandidateAbove")}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end">
                  <Button
                    variant="secondary"
                    disabled={currentStep === 0}
                    onClick={() => goToStep(currentStep - 1)}
                    className="h-11 px-4"
                  >
                    <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                    {t("back")}
                  </Button>

                  {isLastStep ? (
                    <Button
                      variant="primary"
                      disabled={!ballotComplete || isVoting}
                      onClick={openReview}
                      className="h-11 px-5"
                    >
                      Review selections
                      <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button
                      disabled={!canAdvance}
                      onClick={() => goToStep(currentStep + 1)}
                      className="h-11 px-5"
                    >
                      {t("nextPosition")}
                      <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            </footer>
          )}

          {/* Professional Final Confirmation Dialog */}
          <VoterConfirmationModal
            open={showConfirm}
            submissionState={submissionState}
            submissionMessage={submissionMessage}
            submissionCanRetry={submissionCanRetry}
            isVoting={isVoting}
            verifyingStatus={verifyingStatus}
            ballotComplete={ballotComplete}
            selectedSummary={selectedSummary}
            onClose={handleCloseConfirm}
            onConfirmSubmit={() => submitBallot()}
            onVerifyStatus={() => verifySubmissionStatus({ maxAttempts: 1 })}
            onEditPosition={handleEditFromConfirm}
          />
        </div>
      </MotionConfig>
    );
  }

  // ── Main Voter Portal Overview
  const readyPct = pendingPositions.length
    ? Math.round((selectedCount / pendingPositions.length) * 100)
    : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
        <VoterHeader
          mode="default"
          user={user}
          electionTitle={primaryElectionTitle}
          sessionExpiresAt={sessionExpiresAt}
          formattedTime={formatted}
          isClosingSoon={isClosingSoon}
          isExpired={sessionExpiredNow}
          onLogout={onLogout}
        />

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9 space-y-7 text-start">
          {/* Colour-Accented Election Header Card */}
          <section className="rounded-[20px] border border-indigo-200/80 dark:border-indigo-500/30 bg-gradient-to-br from-indigo-50/85 via-[var(--sv-surface)] to-cyan-50/55 dark:from-indigo-500/[0.14] dark:via-[#121830] dark:to-cyan-500/[0.08] p-6 sm:p-8 shadow-[0_6px_24px_-14px_rgba(79,70,229,0.22)]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <div className="flex items-center gap-3">
                  <BrandLogo size="md" />
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {t("verifiedVoterBadge")}
                    </p>
                    <p className="text-[13px] font-medium text-[var(--sv-text-muted)] truncate">
                      {primaryElectionTitle || "SecureVote Official Ballot"}
                    </p>
                  </div>
                </div>

                <h1 className="text-[26px] sm:text-[32px] font-bold tracking-[-0.025em] text-[var(--sv-text)] leading-tight [text-wrap:balance]">
                  {primaryElectionTitle || `${t("welcome")}, ${user?.name}`}
                </h1>

                <p className="text-[14.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                  {loadingPositions
                    ? "Loading your active ballot positions..."
                    : pendingPositions.length > 0
                      ? `Welcome, ${user?.name}. ${t("openPositionsReady", {
                          count: pendingPositions.length,
                          positionsWord:
                            pendingPositions.length === 1
                              ? t("positionSingular")
                              : t("positionPlural"),
                        })}`
                      : positions.length > 0
                        ? t("allBallotsCompleted")
                        : "There are currently no open elections assigned to your voter profile."}
                </p>

                {/* Unboxed Inline Election Metadata */}
                {!loadingPositions && positions.length > 0 && (
                  <p className="text-[13px] font-medium text-[var(--sv-text-muted)] flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums pt-0.5">
                    <span>
                      {positions.length}{" "}
                      {positions.length === 1 ? t("positionSingular") : t("positionPlural")}
                    </span>
                    {earliestEndTime && (
                      <>
                        <span aria-hidden="true">&middot;</span>
                        <span>Closes {earliestEndTime}</span>
                      </>
                    )}
                    <span aria-hidden="true">&middot;</span>
                    <span>Private ballot</span>
                  </p>
                )}
              </div>

              {pendingPositions.length > 0 && !loadingPositions && (
                <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0">
                  <Button
                    size="lg"
                    variant={ballotComplete ? "success" : "primary"}
                    disabled={sessionLocked || sessionExpiredNow}
                    onClick={() => (ballotComplete ? openReview() : openBallot(0))}
                    className="justify-center whitespace-nowrap"
                  >
                    {ballotComplete
                      ? "Review & submit ballot"
                      : selectedCount > 0
                        ? t("continueMyBallot")
                        : "Start voting"}
                    <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                  </Button>

                  {selectedCount > 0 && !ballotComplete && (
                    <button
                      type="button"
                      onClick={openReview}
                      className="text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline text-center cursor-pointer"
                    >
                      View current selections
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Inline Progress Bar when voting is underway */}
            {pendingPositions.length > 0 && selectedCount > 0 && (
              <div className="mt-6 pt-5 border-t border-[var(--sv-border)] space-y-2">
                <div className="flex items-center justify-between gap-3 text-[12.5px]">
                  <span className="font-semibold text-[var(--sv-text-secondary)]">
                    {getEncouragement(selectedCount, pendingPositions.length, t)}
                  </span>
                  <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                    {selectedCount} of {pendingPositions.length} selected &middot; {readyPct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <motion.div
                    initial={false}
                    animate={{ width: `${readyPct}%` }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                    className={`h-full rounded-full ${
                      readyPct === 100
                        ? "bg-emerald-600 dark:bg-emerald-500"
                        : "bg-indigo-600 dark:bg-indigo-500"
                    }`}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Colour-Accented Summary Strip */}
          {!loadingPositions && positions.length > 0 && (
            <section
              aria-label="Ballot summary"
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <div className="rounded-[16px] border border-indigo-200/75 dark:border-indigo-500/30 bg-indigo-50/55 dark:bg-indigo-500/[0.09] p-5 space-y-1">
                <p className="text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                  Positions remaining
                </p>
                <p className="text-[28px] font-bold tracking-[-0.02em] text-[var(--sv-text)] tabular-nums">
                  {pendingPositions.length}
                </p>
                <p className="text-[12.5px] text-[var(--sv-text-secondary)]">
                  {pendingPositions.length > 0 ? t("readyForVote") : t("allCaughtUp")}
                </p>
              </div>
              <div className="rounded-[16px] border border-emerald-200/75 dark:border-emerald-500/30 bg-emerald-50/55 dark:bg-emerald-500/[0.09] p-5 space-y-1">
                <p className="text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {t("votesCast")}
                </p>
                <p className="text-[28px] font-bold tracking-[-0.02em] text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {completedCount}
                </p>
                <p className="text-[12.5px] text-[var(--sv-text-secondary)]">
                  {t("recordedThisCycle")}
                </p>
              </div>
              <div className="rounded-[16px] border border-cyan-200/75 dark:border-cyan-500/30 bg-cyan-50/55 dark:bg-cyan-500/[0.09] p-5 space-y-1">
                <p className="text-[12.5px] font-semibold text-cyan-700 dark:text-cyan-300">
                  Selections drafted
                </p>
                <p className="text-[28px] font-bold tracking-[-0.02em] text-cyan-700 dark:text-cyan-300 tabular-nums">
                  {selectedCount}
                </p>
                <p className="text-[12.5px] text-[var(--sv-text-secondary)]">
                  {isClosingSoon ? t("closingSoonHint") : "Ready to review before submitting"}
                </p>
              </div>
            </section>
          )}

          {/* Positions Section */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[18px] font-bold tracking-[-0.015em] text-[var(--sv-text)]">
                Ballot positions
              </h2>
              {selectedCount > 0 && pendingPositions.length > 0 && (
                <span className="text-[13px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                  {t("selectedOf", { selected: selectedCount, total: pendingPositions.length })}
                </span>
              )}
            </div>

            {loadingPositions ? (
              <div className="space-y-4">
                <Skeleton className="h-32 w-full rounded-[16px]" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Skeleton className="h-44 w-full rounded-[16px]" />
                  <Skeleton className="h-44 w-full rounded-[16px]" />
                </div>
              </div>
            ) : loadError ? (
              <div className="rounded-[16px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-8">
                <EmptyState
                  icon={AlertCircle}
                  title={deviceBlocked ? "Access Denied" : t("unableToLoadPositions")}
                  description={loadError}
                  action={
                    <Button variant="secondary" onClick={loadPositions}>
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      {t("retry")}
                    </Button>
                  }
                />
              </div>
            ) : positions.length === 0 ? (
              <div className="rounded-[16px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-8">
                <EmptyState
                  icon={Vote}
                  title={t("noActiveElectionsTitle")}
                  description={t("noActiveElectionsDesc")}
                  action={
                    <Button variant="secondary" onClick={loadPositions}>
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      Refresh
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {positions.map((position, idx) => {
                  const palette = getAccentPalette(idx);
                  const pendingIndex = pendingPositions.findIndex(
                    (item) => item.positionId === position.positionId
                  );
                  const chosen = (position.candidates || []).find(
                    (c) => c.id === selectedCandidates[position.positionId]
                  );

                  const statusText = position.hasVoted
                    ? t("voted")
                    : chosen
                      ? "Selected"
                      : isClosingSoon
                        ? t("closingSoon")
                        : t("openNow");

                  const statusColor = position.hasVoted || chosen
                    ? "text-emerald-700 dark:text-emerald-300"
                    : isClosingSoon
                      ? "text-[var(--sv-warning-text)]"
                      : palette.softText;

                  return (
                    <article
                      key={position.positionId}
                      className={`rounded-[18px] border overflow-hidden flex flex-col justify-between transition-all shadow-[0_2px_10px_-4px_rgba(15,23,42,0.07)] hover:shadow-[0_10px_24px_-10px_rgba(15,23,42,0.12)] ${
                        chosen && !position.hasVoted
                          ? `${palette.selectedBorder} bg-[var(--sv-surface)]`
                          : "border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-slate-300 dark:hover:border-slate-600"
                      }`}
                    >
                      <div className={`h-1.5 w-full bg-gradient-to-r ${palette.bar}`} aria-hidden="true" />
                      <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-6.5 h-6.5 rounded-[8px] bg-gradient-to-br ${palette.bar} text-white text-[11.5px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums shadow-xs`}
                              >
                                {idx + 1}
                              </span>
                              <h3 className="text-[17px] font-bold text-[var(--sv-text)] leading-snug truncate">
                                {position.title}
                              </h3>
                            </div>
                            <span
                              className={`text-[12px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${statusColor}`}
                            >
                              {(position.hasVoted || chosen) && (
                                <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                              )}
                              {statusText}
                            </span>
                          </div>

                          {position.description && (
                            <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed line-clamp-2">
                              {position.description}
                            </p>
                          )}

                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-[var(--sv-text-muted)] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5" aria-hidden="true" />
                              {t("candidatesCount", { count: (position.candidates || []).length })}
                            </span>
                            {position.electionTitle && (
                              <>
                                <span aria-hidden="true">&middot;</span>
                                <span className="truncate">{position.electionTitle}</span>
                              </>
                            )}
                          </p>

                          {/* Tinted preview of drafted selection */}
                          {chosen && !position.hasVoted && (
                            <div className={`p-3 rounded-[12px] border ${palette.softBg} ${palette.border} flex items-center gap-3`}>
                              <CandidateAvatar
                                src={chosen.photoUrl}
                                name={chosen.name}
                                size="sm"
                                variant="accent"
                                colorIndex={idx}
                              />
                              <div className="min-w-0">
                                <p className={`text-[11px] font-semibold ${palette.softText}`}>
                                  {t("yourCurrentPick")}
                                </p>
                                <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                                  {chosen.name}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-3 pt-3.5 border-t border-[var(--sv-border)]">
                          {position.hasVoted ? (
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                              {t("submitted")}
                            </span>
                          ) : (
                            <>
                              <span className="text-[12.5px] text-[var(--sv-text-muted)] truncate">
                                {chosen ? t("tapToSwapPick") : t("stepInAndPick")}
                              </span>
                              <Button
                                size="sm"
                                variant={chosen ? "secondary" : "primary"}
                                disabled={sessionLocked || sessionExpiredNow}
                                onClick={() => openBallot(Math.max(pendingIndex, 0))}
                                className="h-9.5 px-3.5 shrink-0"
                              >
                                {chosen ? t("changePick") : t("chooseCandidate")}
                                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Prominent Bottom Review Prompt when all positions are drafted */}
          {ballotComplete && !loadingPositions && (
            <section className="rounded-[16px] border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[15px] font-bold text-emerald-900 dark:text-emerald-200">
                  All {pendingPositions.length} selections are complete
                </p>
                <p className="text-[13.5px] text-emerald-800/85 dark:text-emerald-300/85">
                  Review your choices carefully before submitting your final ballot.
                </p>
              </div>
              <Button
                variant="success"
                size="lg"
                disabled={sessionLocked || sessionExpiredNow}
                onClick={openReview}
                className="justify-center shrink-0"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                Review &amp; submit
              </Button>
            </section>
          )}

          {/* Subtle Security Footer Note */}
          <footer className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--sv-text-muted)] pt-1 pb-4">
            <Lock className="w-3.5 h-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span>{t("privacyNote")}</span>
          </footer>
        </main>
      </div>
    </MotionConfig>
  );
};

export default VoterDashboard;
