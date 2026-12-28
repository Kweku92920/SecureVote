import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { toast } from "react-toastify";
import {
  Clock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Vote,
  AlertCircle,
  Lock,
  CalendarClock,
  Users,
  PartyPopper,
  Pencil,
  ArrowRight,
  MessageSquare,
  ShieldCheck,
  Loader2,
  RotateCcw,
  RefreshCw,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import useTimer from "../hooks/useTimer";
import { api } from "../lib/api";
import StatCard from "../components/StatCard";
import {
  Badge,
  Button,
  CandidateAvatar,
  CandidateCard,
  Card,
  ConfettiBurst,
  EmptyState,
  Modal,
  Select,
  Skeleton,
  getAccentPalette,
} from "../components/ui";
import BrandLogo from "../components/BrandLogo";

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

const VoterDashboard = ({ user, onLogout }) => {
  const { language, setLanguage, languages, t } = useLanguage();

  const [positions, setPositions] = useState([]);
  const [loadingPositions, setLoadingPositions] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [deviceBlocked, setDeviceBlocked] = useState(false);
  const [deviceBlockedMessage, setDeviceBlockedMessage] = useState("");
  const [selectedCandidates, setSelectedCandidates] = useState({});
  const [profileOpen, setProfileOpen] = useState(false);
  const [ballotOpen, setBallotOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [stepDirection, setStepDirection] = useState(1);
  const [pickBurstKey, setPickBurstKey] = useState(0);
  const [isVoting, setIsVoting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sessionLocked, setSessionLocked] = useState(false);
  const [voteSummary, setVoteSummary] = useState(null);
  const [submissionState, setSubmissionState] = useState("idle"); // idle | processing | recorded | already_submitted | failed_retryable
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [submissionCanRetry, setSubmissionCanRetry] = useState(true);
  const [verifyingStatus, setVerifyingStatus] = useState(false);
  const [alreadySubmittedInfo, setAlreadySubmittedInfo] = useState(null);
  const profileRef = useRef(null);
  const submissionIdRef = useRef(null);
  const submittingRef = useRef(false);

  const voterId = user?.id;
  const sessionExpiresAt = user?.sessionExpiresAt;

  const electionClockOffsetRef = useRef(0);
  const expiredPositionsSyncRef = useRef(new Set());

  const loadPositions = useCallback(async ({ silent = false } = {}) => {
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
  }, [voterId]);

  useEffect(() => {
    loadPositions();
  }, [loadPositions]);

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
        setBallotOpen(false);
        loadPositions({ silent: true });
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [voterId, positions, voteSummary, submissionState, loadPositions]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const handleOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) setProfileOpen(false);
    };
    const handleEsc = (event) => {
      if (event.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [profileOpen]);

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
            setBallotOpen(false);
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
            setSubmissionMessage(check.message || "Your ballot has already been submitted and recorded.");
            setShowConfirm(false);
            setBallotOpen(false);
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
            setBallotOpen(false);
            setVerifyingStatus(false);
            setIsVoting(false);
            submittingRef.current = false;
            return "unauthorized_device";
          }
          // Still unreachable — retry up to maxAttempts, then stay safely in "processing".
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
      setSubmissionMessage("Submitting your ballot securely. Please do not close or refresh this page.");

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
        setBallotOpen(false);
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
          setBallotOpen(false);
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
          setBallotOpen(false);
          submittingRef.current = false;
          setIsVoting(false);
          return;
        }

        // Network drop, timeout, or 5xx error: NEVER assume failed — verify with server first!
        if (!error?.status || error.status === 0 || error.status >= 500) {
          await verifySubmissionStatus({ maxAttempts: 3 });
          return;
        }

        // Explicit pre-commit client/validation rejection: guaranteed NOT recorded.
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

  const openBallot = (startIndex = 0) => {
    if (sessionLocked || isExpired) {
      toast.error("Your voting session has expired.");
      return;
    }
    setStepDirection(1);
    setCurrentStep(Math.min(Math.max(startIndex, 0), Math.max(pendingPositions.length - 1, 0)));
    setBallotOpen(true);
  };

  const currentPosition = pendingPositions[currentStep] || null;
  const currentSelection = currentPosition ? selectedCandidates[currentPosition.positionId] : "";
  const canAdvance = Boolean(currentSelection);
  const isLastStep = currentStep >= pendingPositions.length - 1;

  const goToStep = useCallback(
    (nextIdx) => {
      if (nextIdx < 0 || nextIdx >= pendingPositions.length || nextIdx === currentStep) return;
      setStepDirection(nextIdx > currentStep ? 1 : -1);
      setCurrentStep(nextIdx);
    },
    [pendingPositions.length, currentStep]
  );

  const handleSelectCandidate = useCallback(
    (positionId, candidateId) => {
      const wasSame = selectedCandidates[positionId] === candidateId;
      setSelectedCandidates((current) => ({
        ...current,
        [positionId]: candidateId,
      }));
      if (!wasSame) {
        setPickBurstKey((k) => k + 1);
      }
    },
    [selectedCandidates]
  );

  // Keyboard shortcuts while inside the ballot for snappy, joyful voting
  useEffect(() => {
    if (!ballotOpen || showConfirm || !currentPosition) return undefined;
    const onKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") {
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
          setShowConfirm(true);
        } else if (canAdvance && !isLastStep) {
          goToStep(currentStep + 1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    ballotOpen,
    showConfirm,
    currentPosition,
    currentStep,
    canAdvance,
    isLastStep,
    ballotComplete,
    handleSelectCandidate,
    goToStep,
  ]);

  // Immediate lock-out if device access is revoked during an active voting session
  if (deviceBlocked) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
          <header className="h-15 border-b border-[var(--sv-border)] bg-[var(--sv-surface)] px-4 sm:px-8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] font-extrabold tracking-[-0.025em]">
              <BrandLogo size="sm" />
              <span>SecureVote</span>
            </div>
            <Badge tone="danger">Access Denied</Badge>
          </header>
          <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
            <Card className="w-full max-w-[460px] p-6 sm:p-8 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)] text-[var(--sv-danger-text)] flex items-center justify-center">
                <AlertCircle className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h1 className="text-[20px] font-bold text-[var(--sv-text)]">Access Denied</h1>
                <p className="text-[13.5px] text-[var(--sv-danger-text)] leading-relaxed">
                  {deviceBlockedMessage ||
                    "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator."}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                <Button variant="secondary" onClick={loadPositions}>
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  Check access again
                </Button>
                <Button onClick={onLogout}>Return to sign-in</Button>
              </div>
            </Card>
          </main>
        </div>
      </MotionConfig>
    );
  }

  // Explicit "Vote Already Submitted" screen (distinct from fresh recording)
  if (submissionState === "already_submitted") {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] sv-hero-mesh text-[var(--sv-text)] flex flex-col">
          <header className="h-15 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]/90 backdrop-blur-md px-3.5 sm:px-8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] sm:text-[16px] font-extrabold tracking-[-0.025em] min-w-0 truncate">
              <BrandLogo size="sm" />
              <span className="truncate">SecureVote</span>
            </div>
            <Badge tone="accent">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Already submitted
            </Badge>
          </header>

          <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
            <Card className="w-full max-w-[540px] overflow-hidden shadow-[var(--sv-shadow-float)]">
              <div className="bg-gradient-to-br from-indigo-600 via-blue-600 to-cyan-600 px-6 sm:px-8 py-8 text-white text-center space-y-3">
                <div className="w-16 h-16 mx-auto rounded-full bg-white text-indigo-600 flex items-center justify-center shadow-lg">
                  <ShieldCheck className="w-8 h-8" aria-hidden="true" />
                </div>
                <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-[-0.03em] leading-tight">
                  Vote already submitted
                </h1>
                <p className="text-[14px] text-white/90 max-w-md mx-auto">
                  {submissionMessage || "Your ballot is already safely recorded in the system. No duplicate vote was created."}
                </p>
              </div>
              <div className="p-6 sm:p-8 space-y-5 text-start">
                <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-4 space-y-2 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--sv-text-muted)]">Ballot status</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">Recorded once</span>
                  </div>
                  {alreadySubmittedInfo?.positionsSubmitted > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--sv-text-muted)]">Positions counted</span>
                      <span className="font-bold text-[var(--sv-text)] tabular-nums">
                        {alreadySubmittedInfo.positionsSubmitted}
                      </span>
                    </div>
                  )}
                  {alreadySubmittedInfo?.recordedAt && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--sv-text-muted)]">Recorded at</span>
                      <span className="font-semibold text-[var(--sv-text)] tabular-nums">
                        {new Date(alreadySubmittedInfo.recordedAt).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  )}
                  {alreadySubmittedInfo?.smsVerification?.code && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--sv-border)]">
                      <span className="text-[var(--sv-text-muted)]">Verification code</span>
                      <span className="font-mono font-bold px-2 py-0.5 rounded-[6px] bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text)]">
                        {alreadySubmittedInfo.smsVerification.code}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex justify-end">
                  <Button onClick={onLogout} className="w-full sm:w-auto justify-center">
                    {t("doneAndSignOut")}
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </Card>
          </main>
        </div>
      </MotionConfig>
    );
  }

  // Celebratory Post-Vote Summary (Vote successfully recorded)
  if (voteSummary) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] sv-hero-mesh text-[var(--sv-text)] flex flex-col">
          <ConfettiBurst active count={56} />

          <header className="h-15 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]/90 backdrop-blur-md px-3.5 sm:px-8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] sm:text-[16px] font-extrabold tracking-[-0.025em] min-w-0 truncate">
              <BrandLogo size="sm" />
              <span className="truncate">SecureVote</span>
            </div>
            <Badge tone="success">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t("ballotComplete")}
            </Badge>
          </header>

          <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 24 }}
              className="w-full max-w-[600px]"
            >
              <Card className="overflow-hidden shadow-[var(--sv-shadow-float)]">
                {/* Celebratory Sticker Banner */}
                <div className="bg-gradient-to-br from-indigo-600 via-violet-600 to-emerald-500 px-6 sm:px-8 py-9 text-white text-center space-y-3.5 relative overflow-hidden">
                  <motion.div
                    initial={{ scale: 0, rotate: -18 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 320, damping: 16, delay: 0.08 }}
                    className="w-20 h-20 mx-auto rounded-full bg-white text-emerald-600 flex items-center justify-center shadow-xl"
                  >
                    <svg
                      className="w-10 h-10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path className="sv-check-stroke" d="M5 13l4 4L19 7" />
                    </svg>
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.18 }}
                    className="space-y-2"
                  >
                    <p className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-amber-200">
                      <PartyPopper className="w-4 h-4" aria-hidden="true" />
                      {t("iVotedToday")}
                    </p>
                    <h1 className="text-[30px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-tight">
                      {t("woohooVoted", { name: user?.name?.split(" ")[0] || "" })}
                    </h1>
                    <p className="text-[14.5px] text-white/90 max-w-md mx-auto">
                      {t("thankYouVoted")}
                    </p>
                  </motion.div>
                </div>

                {/* Positions & Voted Candidates Summary */}
                <div className="p-6 sm:p-8 space-y-6 text-start">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <h2 className="text-[15px] font-extrabold text-[var(--sv-text)] tracking-[-0.015em]">
                      {t("yourVotingSummary")}
                    </h2>
                    <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--sv-text-muted)] tabular-nums">
                      <span>
                        {voteSummary.positionsSubmitted}{" "}
                        {voteSummary.positionsSubmitted === 1 ? t("positionSingular") : t("positionPlural")}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(voteSummary.submittedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                  </div>

                  <ul className="space-y-3">
                    {voteSummary.selections.map((item, idx) => {
                      const p = getAccentPalette(item.colorIndex ?? idx);
                      return (
                        <motion.li
                          key={item.positionId}
                          initial={{ opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.2 + idx * 0.07, duration: 0.25 }}
                          className={`p-3.5 sm:p-4 rounded-[16px] border flex flex-wrap items-center justify-between gap-3 sm:gap-4 ${p.softBg} ${p.border}`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <CandidateAvatar
                              src={item.candidatePhotoUrl}
                              name={item.candidateName}
                              size="md"
                              colorIndex={item.colorIndex ?? idx}
                            />
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-[12px] font-semibold text-[var(--sv-text-muted)] truncate">
                                {item.positionTitle}
                              </p>
                              <p className="text-[15.5px] font-extrabold text-[var(--sv-text)] truncate">
                                {item.candidateName}
                              </p>
                              {item.party ? (
                                <p className={`text-[12px] font-bold truncate ${p.softText}`}>
                                  {item.party}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                            <Check className="w-4 h-4 stroke-[2.8]" aria-hidden="true" />
                            {t("recorded")}
                          </span>
                        </motion.li>
                      );
                    })}
                  </ul>

                  {voteSummary.smsVerification && (
                    <div
                      className={`p-4 rounded-[14px] border flex items-start gap-3 ${
                        voteSummary.smsVerification.status === "sent" ||
                        voteSummary.smsVerification.status === "queued"
                          ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30"
                          : "bg-[var(--sv-surface-hover)] border-[var(--sv-border)]"
                      }`}
                    >
                      <MessageSquare
                        className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${
                          voteSummary.smsVerification.status === "sent" ||
                          voteSummary.smsVerification.status === "queued"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-[var(--sv-text-muted)]"
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <p className="text-[13px] font-bold text-[var(--sv-text)]">
                          {voteSummary.smsVerification.status === "sent"
                            ? `SMS verification sent to ${user?.phone}`
                            : voteSummary.smsVerification.status === "queued"
                              ? `SMS confirmation queued for ${user?.phone}`
                              : "SMS verification reference recorded"}
                        </p>
                        <p className="text-[12.5px] text-[var(--sv-text-secondary)]">
                          {voteSummary.smsVerification.status === "sent"
                            ? "A confirmation text has been sent to your registered phone number."
                            : voteSummary.smsVerification.status === "queued"
                              ? "Your ballot is safely recorded. Your confirmation SMS is being sent in the background—you can keep this code for your records."
                              : voteSummary.smsVerification.status === "not_configured"
                                ? "Live SMS delivery is not yet enabled by the administrator. Keep this reference code for your records."
                                : "We could not deliver the text message right now, but your vote is safely recorded."}
                        </p>
                        {voteSummary.smsVerification.code && (
                          <p className="text-[12px] font-semibold text-[var(--sv-text)] pt-0.5">
                            Verification code:{" "}
                            <span className="font-mono font-bold px-2 py-0.5 rounded-[6px] bg-[var(--sv-surface)] border border-[var(--sv-border)]">
                              {voteSummary.smsVerification.code}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex justify-end">
                    <Button onClick={onLogout} className="w-full sm:w-auto justify-center">
                      {t("doneAndSignOut")}
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </Card>
            </motion.div>
          </main>
        </div>
      </MotionConfig>
    );
  }

  // Distraction-Free, Joyful Interactive Ballot Booth
  if (ballotOpen) {
    const progressPct = pendingPositions.length
      ? Math.round((selectedCount / pendingPositions.length) * 100)
      : 0;
    const stepPalette = getAccentPalette(currentStep);
    const chosenCandidate = currentPosition?.candidates?.find((c) => c.id === currentSelection);

    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
          {/* Mini celebration burst when a candidate is tapped */}
          {pickBurstKey > 0 && <ConfettiBurst key={pickBurstKey} active count={18} />}

          <header className="sticky top-0 z-30 h-15 bg-[var(--sv-surface)]/95 backdrop-blur-md border-b border-[var(--sv-border)] px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
            <button
              type="button"
              onClick={() => setBallotOpen(false)}
              className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--sv-text-secondary)] hover:text-[var(--sv-indigo)] transition-colors whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
              {t("exitBooth")}
            </button>

            <p className="text-[13px] font-bold text-[var(--sv-text)] tabular-nums hidden sm:block">
              {t("raceOf", { current: currentStep + 1, total: pendingPositions.length })}
            </p>

            <div className="flex items-center gap-2 shrink-0">
              {sessionExpiresAt && (
                <Badge tone={isLocked || isExpired ? "danger" : isClosingSoon ? "warning" : "cyan"}>
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="tabular-nums font-mono text-[12px] font-bold">
                    {isLocked || isExpired ? t("expired") : formatted}
                  </span>
                </Badge>
              )}
            </div>
          </header>

          {/* Interactive Step Progress Deck */}
          <div className="bg-[var(--sv-surface)] border-b border-[var(--sv-border)]">
            <div className="max-w-4xl mx-auto px-4 sm:px-8 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3 text-[12.5px]">
                <span className="font-semibold text-[var(--sv-text-secondary)] truncate">
                  {getEncouragement(selectedCount, pendingPositions.length, t)}
                </span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums shrink-0">
                  {t("pickedOf", { selected: selectedCount, total: pendingPositions.length, pct: progressPct })}
                </span>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="Ballot positions">
                {pendingPositions.map((position, index) => {
                  const answeredCandidate = (position.candidates || []).find(
                    (c) => c.id === selectedCandidates[position.positionId]
                  );
                  const active = index === currentStep;
                  const p = getAccentPalette(index);
                  return (
                    <button
                      key={position.positionId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => goToStep(index)}
                      className={`group flex-1 min-w-[28px] sm:min-w-0 flex flex-col gap-1.5 text-left transition-opacity ${
                        active ? "opacity-100" : "opacity-75 hover:opacity-100"
                      }`}
                    >
                      <span
                        className={`block h-2.5 w-full rounded-full transition-all duration-200 ${
                          answeredCandidate
                            ? "bg-gradient-to-r from-emerald-400 to-teal-500"
                            : active
                              ? `bg-gradient-to-r ${p.bar}`
                              : "bg-[var(--sv-surface-subtle)] group-hover:bg-[var(--sv-border-strong)]"
                        }`}
                      />
                      <span className="hidden sm:flex items-center gap-1 text-[11.5px] font-semibold truncate text-[var(--sv-text-muted)]">
                        {answeredCandidate ? (
                          <Check className="w-3 h-3 text-emerald-500 shrink-0" aria-hidden="true" />
                        ) : null}
                        <span className={active ? "text-[var(--sv-text)] font-bold truncate" : "truncate"}>
                          {position.title}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Animated Candidate Deck */}
          <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-8 py-6 sm:py-8 pb-28 sm:pb-32 overflow-x-clip">
            <AnimatePresence mode="wait" custom={stepDirection}>
              {currentPosition && (
                <motion.section
                  key={currentPosition.positionId}
                  custom={stepDirection}
                  initial={{ opacity: 0, x: stepDirection * 32 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -stepDirection * 32 }}
                  transition={{ type: "spring", stiffness: 320, damping: 30 }}
                  className="space-y-6 text-left"
                >
                  <div className="space-y-2">
                    <p className={`text-[12.5px] font-bold ${stepPalette.softText}`}>
                      {t("stepOfPickOne", { current: currentStep + 1, total: pendingPositions.length })}
                    </p>
                    <h1 className="text-[28px] sm:text-[36px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] leading-tight">
                      {currentPosition.title}
                    </h1>
                    {currentPosition.description && (
                      <p className="text-[15px] text-[var(--sv-text-secondary)] max-w-2xl leading-relaxed">
                        {currentPosition.description}
                      </p>
                    )}
                  </div>

                  <div
                    className="grid grid-cols-1 md:grid-cols-2 gap-4"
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
              )}
            </AnimatePresence>
          </main>

          {/* Sticky Bottom Selection Summary Bar */}
          <footer className="fixed bottom-0 inset-x-0 z-30 bg-[var(--sv-surface)]/95 backdrop-blur-md border-t border-[var(--sv-border)] shadow-[0_-8px_28px_-14px_rgba(15,23,42,0.16)]">
            <div className="max-w-4xl mx-auto px-3.5 sm:px-8 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 text-left hidden sm:flex items-center gap-3">
                {chosenCandidate ? (
                  <>
                    <CandidateAvatar
                      src={chosenCandidate.photoUrl}
                      name={chosenCandidate.name}
                      size="sm"
                      colorIndex={currentStep}
                    />
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {t("pickedFor", { position: currentPosition?.title || "" })}
                      </p>
                      <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                        {chosenCandidate.name}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-semibold text-[var(--sv-text-muted)]">
                      {currentPosition?.title}
                    </p>
                    <p className="text-[14px] font-semibold text-[var(--sv-text-secondary)]">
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
                >
                  <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                  {t("back")}
                </Button>

                {isLastStep ? (
                  <Button
                    variant="success"
                    disabled={!ballotComplete || isVoting}
                    onClick={() => setShowConfirm(true)}
                  >
                    {t("reviewAndCast")}
                    <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    disabled={!canAdvance}
                    onClick={() => goToStep(currentStep + 1)}
                  >
                    {t("nextPosition")}
                    <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          </footer>

          {/* Review & Confirm Modal — shows every position & candidate clearly with quick Change link */}
          <Modal
            open={showConfirm}
            onClose={() => {
              if (submissionState === "processing") return;
              setShowConfirm(false);
              if (submissionState === "failed_retryable") {
                setSubmissionState("idle");
                setSubmissionMessage("");
              }
            }}
            title={
              submissionState === "processing"
                ? "Vote still processing"
                : submissionState === "failed_retryable"
                  ? "Vote not recorded"
                  : t("reviewYourPicks")
            }
            description={
              submissionState === "processing"
                ? "Please wait while we confirm your ballot with the server."
                : submissionState === "failed_retryable"
                  ? "Your selections are still saved below."
                  : t("reviewDesc")
            }
            size="md"
            zIndex="z-[120]"
            footer={
              submissionState === "processing" ? (
                <>
                  {!isVoting && !verifyingStatus ? (
                    <Button
                      variant="primary"
                      onClick={() => verifySubmissionStatus({ maxAttempts: 1 })}
                    >
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      Check ballot status
                    </Button>
                  ) : (
                    <Button variant="success" loading disabled>
                      {verifyingStatus ? "Checking status..." : t("castingBallot")}
                    </Button>
                  )}
                </>
              ) : submissionState === "failed_retryable" ? (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setShowConfirm(false);
                      setSubmissionState("idle");
                      setSubmissionMessage("");
                    }}
                  >
                    Review selections
                  </Button>
                  {submissionCanRetry && (
                    <Button variant="success" onClick={() => submitBallot()}>
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      Retry submission
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button variant="secondary" disabled={isVoting} onClick={() => setShowConfirm(false)}>
                    {t("keepEditing")}
                  </Button>
                  <Button
                    variant="success"
                    loading={isVoting}
                    disabled={isVoting || !ballotComplete}
                    onClick={() => submitBallot()}
                  >
                    {isVoting ? t("castingBallot") : t("castMyBallot")}
                  </Button>
                </>
              )
            }
          >
            <div className="space-y-3">
              {submissionState === "processing" && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-4 rounded-[14px] border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 flex items-start gap-3 text-left"
                >
                  <Loader2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-[13.5px] font-bold text-[var(--sv-text)]">
                      Vote still processing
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
                  className="p-4 rounded-[14px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] flex items-start gap-3 text-left"
                >
                  <AlertCircle className="w-5 h-5 text-[var(--sv-danger-text)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-[13.5px] font-bold text-[var(--sv-danger-text)]">
                      {submissionCanRetry
                        ? "Vote failed — safe to retry"
                        : "Vote could not be submitted"}
                    </p>
                    <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                      {submissionMessage}
                    </p>
                  </div>
                </div>
              )}

              <ul className="space-y-2.5">
              {selectedSummary.map(({ position, candidate, colorIndex }, idx) => {
                const p = getAccentPalette(colorIndex);
                return (
                  <li
                    key={position.positionId}
                    className={`p-3.5 rounded-[14px] border flex items-center justify-between gap-3 text-left ${p.softBg} ${p.border}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CandidateAvatar
                        src={candidate?.photoUrl}
                        name={candidate?.name}
                        size="sm"
                        colorIndex={colorIndex}
                      />
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-semibold text-[var(--sv-text-muted)] truncate">
                          {position.title}
                        </p>
                        <p className="text-[14.5px] font-bold text-[var(--sv-text)] truncate">
                          {candidate?.name || "—"}
                        </p>
                        {candidate?.party ? (
                          <p className={`text-[11.5px] font-semibold truncate ${p.softText}`}>
                            {candidate.party}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={submissionState === "processing"}
                      onClick={() => {
                        setShowConfirm(false);
                        setSubmissionState("idle");
                        goToStep(idx);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold text-[var(--sv-text-secondary)] hover:bg-white/70 dark:hover:bg-white/10 transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      {t("change")}
                    </button>
                  </li>
                );
              })}
              </ul>
            </div>
          </Modal>
        </div>
      </MotionConfig>
    );
  }

  // Main Joyful Voter Dashboard
  const readyPct = pendingPositions.length
    ? Math.round((selectedCount / pendingPositions.length) * 100)
    : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
        {/* Voter-Only Header */}
        <header className="sticky top-0 z-30 h-15 bg-[var(--sv-surface)]/95 backdrop-blur-md border-b border-[var(--sv-border)]">
          <div className="max-w-5xl mx-auto h-full px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 text-[16px] font-extrabold tracking-[-0.025em] shrink-0 whitespace-nowrap">
              <BrandLogo size="sm" />
              <span className="hidden sm:inline">SecureVote</span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
              {sessionExpiresAt && (
                <Badge tone={isLocked || isExpired ? "danger" : isClosingSoon ? "warning" : "cyan"}>
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="font-mono text-[11.5px] sm:text-[12px] font-bold tabular-nums">
                    {isLocked || isExpired ? t("expired") : formatted}
                  </span>
                </Badge>
              )}

              <Select
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
                aria-label={t("language")}
                className="h-9 text-[12px] sm:text-[12.5px] w-auto max-w-[92px] sm:max-w-none pr-6 sm:pr-7"
              >
                {languages.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
                  </option>
                ))}
              </Select>

              <div className="relative" ref={profileRef}>
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  aria-expanded={profileOpen}
                  className="flex items-center gap-2 h-9 px-1.5 sm:px-2.5 rounded-full hover:bg-[var(--sv-surface-subtle)] transition-colors"
                >
                  <span className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center text-[11.5px] font-bold shadow-sm">
                    {(user?.name || "V").charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline text-[13px] font-semibold text-[var(--sv-text)] max-w-[140px] truncate">
                    {user?.name}
                  </span>
                </button>

                {profileOpen && (
                  <div
                    className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[16px] overflow-hidden z-40 sv-animate-modal"
                    style={{ boxShadow: "var(--sv-shadow-popover)" }}
                  >
                    <div className="px-4 py-3 border-b border-[var(--sv-border)] text-left">
                      <p className="text-[13.5px] font-bold text-[var(--sv-text)] truncate">{user?.name}</p>
                      <p className="text-[12px] text-[var(--sv-text-muted)] tabular-nums mt-0.5">{user?.phone}</p>
                    </div>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="w-full flex items-center gap-2 px-4 py-3 text-[13px] font-semibold text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] transition-colors"
                    >
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      {t("signOut")}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 space-y-8 text-left">
          {/* Energetic Welcome Hero */}
          <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 text-white p-6 sm:p-9 shadow-[0_18px_40px_-16px_rgba(79,70,229,0.5)]">
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <p className="text-[12.5px] font-semibold text-indigo-100">
                  {t("verifiedVoterBadge")}
                </p>
                <h1 className="text-[28px] sm:text-[36px] font-extrabold tracking-[-0.03em] leading-tight">
                  {t("welcome")}, {user?.name}!
                </h1>
                <p className="text-[14.5px] sm:text-[15.5px] text-indigo-50/95 leading-relaxed">
                  {pendingPositions.length > 0
                    ? t("openPositionsReady", {
                        count: pendingPositions.length,
                        positionsWord: pendingPositions.length === 1 ? t("positionSingular") : t("positionPlural"),
                      })
                    : t("allBallotsCompleted")}
                </p>
              </div>

              {pendingPositions.length > 0 && (
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  disabled={sessionLocked || isExpired}
                  onClick={() => openBallot(0)}
                  className="h-12 px-6 rounded-[14px] bg-white text-indigo-700 text-[14.5px] font-bold hover:bg-indigo-50 transition-colors inline-flex items-center justify-center gap-2 shrink-0 shadow-lg disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {ballotComplete
                    ? t("reviewAndCast")
                    : selectedCount > 0
                      ? t("continueMyBallot")
                      : t("enterVotingBooth")}
                  <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                </motion.button>
              )}
            </div>

            {pendingPositions.length > 0 && selectedCount > 0 && (
              <div className="relative z-10 mt-6 pt-5 border-t border-white/20 space-y-2">
                <div className="flex items-center justify-between text-[12.5px] font-semibold text-indigo-50 tabular-nums">
                  <span>{getEncouragement(selectedCount, pendingPositions.length, t)}</span>
                  <span>
                    {t("pickedOf", { selected: selectedCount, total: pendingPositions.length, pct: readyPct })}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/20 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${readyPct}%` }}
                    transition={{ type: "spring", stiffness: 160, damping: 24 }}
                    className="h-full rounded-full bg-emerald-300"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label={t("openElections")}
              value={pendingPositions.length}
              tone={pendingPositions.length > 0 ? "indigo" : "success"}
              icon={Vote}
              hint={pendingPositions.length > 0 ? t("readyForVote") : t("allCaughtUp")}
            />
            <StatCard
              label={t("votesCast")}
              value={completedCount}
              tone="success"
              icon={CheckCircle2}
              hint={t("recordedThisCycle")}
            />
            <StatCard
              label={t("ballotPositions")}
              value={positions.length}
              tone={isClosingSoon ? "warning" : "cyan"}
              icon={CalendarClock}
              hint={isClosingSoon ? t("closingSoonHint") : t("eligibleRaces")}
            />
          </div>

          {/* Open Position Cards */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[19px] font-extrabold text-[var(--sv-text)] tracking-[-0.02em]">
                {t("activeElections")}
              </h2>
              {selectedCount > 0 && pendingPositions.length > 0 && (
                <span className="text-[13px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {t("selectedOf", { selected: selectedCount, total: pendingPositions.length })}
                </span>
              )}
            </div>

            {loadingPositions ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[0, 1].map((i) => (
                  <Skeleton key={i} className="h-44 w-full" />
                ))}
              </div>
            ) : loadError ? (
              <EmptyState
                icon={AlertCircle}
                title={deviceBlocked ? "Access Denied" : t("unableToLoadPositions")}
                description={loadError}
                action={<Button variant="secondary" onClick={loadPositions}>{t("retry")}</Button>}
              />
            ) : positions.length === 0 ? (
              <EmptyState
                icon={Vote}
                title={t("noActiveElectionsTitle")}
                description={t("noActiveElectionsDesc")}
              />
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

                  return (
                    <Card
                      key={position.positionId}
                      interactive={!position.hasVoted}
                      className="overflow-hidden flex flex-col justify-between"
                    >
                      <div className={`h-1.5 w-full bg-gradient-to-r ${palette.bar}`} aria-hidden="true" />
                      <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="text-[17px] font-bold text-[var(--sv-text)] leading-snug">
                              {position.title}
                            </h3>
                            <span
                              className={`text-[12px] font-bold whitespace-nowrap shrink-0 ${
                                position.hasVoted
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : isClosingSoon
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-cyan-700 dark:text-cyan-400"
                              }`}
                            >
                              {position.hasVoted
                                ? t("voted")
                                : isClosingSoon
                                  ? t("closingSoon")
                                  : t("openNow")}
                            </span>
                          </div>

                          <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed line-clamp-2">
                            {position.description}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-[var(--sv-text-muted)] tabular-nums pt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5" aria-hidden="true" />
                              {t("candidatesCount", { count: (position.candidates || []).length })}
                            </span>
                            {position.electionTitle && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{position.electionTitle}</span>
                              </>
                            )}
                          </div>

                          {chosen && !position.hasVoted && (
                            <div className={`mt-2 p-2.5 rounded-[12px] border flex items-center gap-2.5 ${palette.softBg} ${palette.border}`}>
                              <CandidateAvatar
                                src={chosen.photoUrl}
                                name={chosen.name}
                                size="sm"
                                colorIndex={idx}
                              />
                              <div className="min-w-0">
                                <p className={`text-[11px] font-bold ${palette.softText}`}>{t("yourCurrentPick")}</p>
                                <p className="text-[13.5px] font-bold text-[var(--sv-text)] truncate">{chosen.name}</p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-[var(--sv-border)]">
                          {position.hasVoted ? (
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                              {t("submitted")}
                            </span>
                          ) : (
                            <>
                              <span className="text-[12px] font-medium text-[var(--sv-text-muted)]">
                                {chosen ? t("tapToSwapPick") : t("stepInAndPick")}
                              </span>
                              <Button
                                size="sm"
                                variant={chosen ? "secondary" : "primary"}
                                disabled={sessionLocked || isExpired}
                                onClick={() => openBallot(Math.max(pendingIndex, 0))}
                              >
                                {chosen ? t("changePick") : t("chooseCandidate")}
                                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--sv-text-muted)]">
            <Lock className="w-3.5 h-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
            <span>{t("privacyNote")}</span>
          </div>
        </main>
      </div>
    </MotionConfig>
  );
};

export default VoterDashboard;
