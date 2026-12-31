import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  ChevronDown,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Sun,
  Vote,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { useTheme } from "../context/ThemeContext";
import useBroadcastStream from "../hooks/useBroadcastStream";
import LivePodium from "../components/broadcast/LivePodium";
import BroadcastTicker from "../components/broadcast/BroadcastTicker";
import BroadcastCountdown from "../components/broadcast/BroadcastCountdown";
import TurnoutTracker from "../components/broadcast/TurnoutTracker";
import LiveAlertBanner from "../components/broadcast/LiveAlertBanner";
import RollingNumber from "../components/broadcast/RollingNumber";
import ConfidentialBroadcastView from "../components/broadcast/ConfidentialBroadcastView";
import { ConfettiBurst } from "../components/ui";

const LiveBroadcastDashboard = ({ user }) => {
  const navigate = useNavigate();
  const { isDark, toggleTheme } = useTheme();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.role === "Super Admin");

  const {
    races,
    activeRace,
    activeRaceId,
    setActiveRaceId,
    broadcastVisibilityMode,
    isConfidential,
    participation,
    participationQuery,
    setParticipationQuery,
    switchingMode,
    switchBroadcastMode,
    loading,
    isPaused,
    togglePause,
    connectionState,
    velocity,
    alert,
    dismissAlert,
    confettiKey,
    refreshNow,
  } = useBroadcastStream();

  const handleModeChange = async (nextMode) => {
    if (!isSuperAdmin || switchingMode || nextMode === broadcastVisibilityMode) return;
    try {
      await switchBroadcastMode(nextMode);
      toast.success(
        nextMode === "confidential"
          ? "Confidential Voting Mode enabled."
          : "Live Election Results Mode enabled."
      );
    } catch (error) {
      toast.error(error?.message || "Could not change broadcast visibility mode.");
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        navigate("/admin/results");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Fullscreen may be blocked inside embedded frames
    }
  };

  const confidentialElection = participation?.election || null;
  const contenders = isConfidential ? [] : activeRace?.rankings || [];
  const hasFieldStandings = !isConfidential && contenders.length > 3;
  const maxVotes = Math.max(...contenders.map((c) => c.votes || 0), 1);
  const isRaceEnded = isConfidential
    ? confidentialElection?.status === "ended"
    : activeRace?.status === "ended";

  const statusTone = isRaceEnded
    ? "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/45"
    : connectionState === "live"
      ? "bg-rose-600 text-white border-rose-600 dark:bg-rose-600 dark:text-white dark:border-rose-500 shadow-[0_6px_18px_-6px_rgba(225,29,72,0.55)]"
      : connectionState === "reconnecting"
        ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/45"
        : "bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";

  const statusLabel = isRaceEnded
    ? "ENDED"
    : connectionState === "live"
      ? "LIVE"
      : connectionState === "reconnecting"
        ? "RECONNECTING"
        : "PAUSED";

  const leadHeadline = isRaceEnded
    ? activeRace?.leadSummary?.status === "tied"
      ? "Final results · Tied at the top"
      : activeRace?.rankings?.[0]?.votes > 0
        ? `Final results · ${activeRace.rankings[0].name} leads`
        : "Final results"
    : activeRace?.leadSummary?.headline || "Live coverage";

  const leadDetail = isRaceEnded
    ? activeRace?.leadSummary?.status === "leading"
      ? `${activeRace.leadSummary.detail} · Voting closed`
      : "Voting is closed"
    : activeRace?.leadSummary?.detail || "";

  const controlButtonClass =
    "h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-white/80 hover:bg-white border border-slate-200/90 text-slate-700 hover:text-slate-950 dark:bg-white/[0.06] dark:hover:bg-white/14 dark:border-white/12 dark:text-slate-200 dark:hover:text-white flex items-center justify-center transition-colors duration-150 shrink-0";

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans fixed inset-0 w-full h-[100dvh] bg-[#f4f6fc] dark:bg-[#060914] text-slate-900 dark:text-white overflow-x-hidden overflow-y-auto flex flex-col select-none transition-colors duration-200">
        {/* Studio Backdrop — clean daylight newsroom (light) & deep stage control room (dark) */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[1100px] h-[540px] rounded-full bg-indigo-400/15 dark:bg-indigo-600/20 blur-[130px]" />
          <div className="absolute top-20 -right-40 w-[560px] h-[440px] rounded-full bg-amber-300/15 dark:bg-amber-500/10 blur-[120px]" />
          <div className="absolute bottom-[-160px] -left-24 w-[620px] h-[420px] rounded-full bg-sky-300/15 dark:bg-cyan-500/12 blur-[120px]" />
          <div
            className="absolute inset-0 opacity-[0.045] dark:opacity-[0.06]"
            style={{
              backgroundImage:
                "linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)",
              backgroundSize: "64px 64px",
            }}
          />
          <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-slate-200/55 dark:from-black/50 to-transparent" />
        </div>

        {/* Celebratory Confetti Overlay (never shown in Confidential Voting Mode) */}
        {!isConfidential && confettiKey > 0 && <ConfettiBurst key={confettiKey} active count={44} />}

        {/* Dynamic Lead-Change / Milestone / Close-Race Alert Banner (never shown in Confidential Voting Mode) */}
        {!isConfidential && <LiveAlertBanner alert={alert} onDismiss={dismissAlert} />}

        {/* Top Broadcast Header */}
        <header className="relative z-20 px-3 sm:px-6 lg:px-10 pt-2.5 sm:pt-3.5 pb-2 border-b border-slate-200/80 dark:border-white/10 bg-white/75 dark:bg-[#070b18]/80 backdrop-blur-xl shrink-0">
          <div className="max-w-[1440px] mx-auto w-full flex flex-wrap items-center justify-between gap-2 sm:gap-4">
            {/* Left: Status + live velocity (live results only) */}
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <span
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg text-[11.5px] font-bold tracking-[0.12em] uppercase border whitespace-nowrap ${statusTone}`}
              >
                {!isRaceEnded && connectionState === "live" ? (
                  <span className="relative flex h-2 w-2 text-white sv-live-pulse" aria-hidden="true">
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
                  </span>
                ) : (
                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {statusLabel}
              </span>

              {!isConfidential && !isRaceEnded && (
                <div className="hidden sm:flex items-center gap-1.5 text-[13px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  <Activity className="w-4 h-4 text-indigo-600 dark:text-cyan-400" aria-hidden="true" />
                  <span className="text-slate-900 dark:text-white font-bold">
                    <RollingNumber value={velocity} />
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">votes/min</span>
                </div>
              )}
            </div>

            {/* Center: Election title & race switcher */}
            <div className="order-3 lg:order-2 w-full lg:w-auto lg:flex-1 flex flex-col items-center text-center min-w-0">
              {isConfidential ? (
                <h1 className="text-[18px] sm:text-[22px] lg:text-[26px] font-bold tracking-[-0.025em] text-slate-950 dark:text-white truncate max-w-full">
                  {confidentialElection?.title || "SecureVote Election"}
                </h1>
              ) : (
                <>
                  <p className="text-[11.5px] sm:text-[12px] font-semibold tracking-[0.08em] uppercase text-indigo-700 dark:text-indigo-300 truncate max-w-full">
                    {activeRace?.electionTitle || "SecureVote Election Broadcast"}
                  </p>
                  {races.length > 0 && (
                    <div className="relative inline-flex items-center max-w-full mt-0.5">
                      <select
                        aria-label="Select broadcast race"
                        value={activeRaceId}
                        onChange={(e) => setActiveRaceId(e.target.value)}
                        className="appearance-none font-sans bg-transparent text-slate-950 dark:text-white text-[17px] sm:text-[21px] lg:text-[24px] font-bold tracking-[-0.025em] pr-6 pl-2 cursor-pointer focus:outline-none text-center max-w-[calc(100vw-48px)] sm:max-w-[520px] truncate"
                      >
                        {races.map((r) => (
                          <option
                            key={r.positionId}
                            value={r.positionId}
                            className="font-sans bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-[15px]"
                          >
                            {r.title}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-4 h-4 text-slate-500 dark:text-slate-300 absolute right-1 pointer-events-none"
                        aria-hidden="true"
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right: Broadcast utility controls */}
            <div className="order-2 lg:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isSuperAdmin && (
                <div
                  role="group"
                  aria-label="Broadcast visibility mode"
                  className="inline-flex items-center p-0.5 rounded-xl bg-slate-200/75 dark:bg-white/[0.07] border border-slate-300/70 dark:border-white/12 mr-0.5"
                >
                  <button
                    type="button"
                    disabled={switchingMode}
                    onClick={() => handleModeChange("live_results")}
                    title="Live Election Results Mode"
                    aria-pressed={!isConfidential}
                    className={`inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[9px] text-[11.5px] font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                      !isConfidential
                        ? "bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-300 enabled:hover:text-slate-950 dark:enabled:hover:text-white"
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden md:inline">Results</span>
                  </button>
                  <button
                    type="button"
                    disabled={switchingMode}
                    onClick={() => handleModeChange("confidential")}
                    title="Confidential Voting Mode"
                    aria-pressed={isConfidential}
                    className={`inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[9px] text-[11.5px] font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                      isConfidential
                        ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-300 enabled:hover:text-slate-950 dark:enabled:hover:text-white"
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden md:inline">Confidential</span>
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                title={isDark ? "Switch to light mode" : "Switch to dark mode"}
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                className={controlButtonClass}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={refreshNow}
                title="Refresh live counts"
                aria-label="Refresh live counts"
                className={controlButtonClass}
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={togglePause}
                title={isPaused ? "Resume live updates" : "Pause live updates"}
                aria-label={isPaused ? "Resume live updates" : "Pause live updates"}
                className={controlButtonClass}
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                className={`hidden sm:flex ${controlButtonClass}`}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => navigate("/admin/results")}
                title="Exit broadcast mode"
                aria-label="Exit broadcast mode"
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-slate-900/5 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:bg-white/[0.08] dark:hover:bg-rose-500/25 dark:hover:text-rose-200 dark:hover:border-rose-400/45 border border-slate-200/90 dark:border-white/15 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Broadcast Content */}
        {loading ? (
          <main className="relative z-10 flex-1 flex items-center justify-center px-6">
            <div className="text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-full border-2 border-indigo-200 border-t-indigo-600 dark:border-cyan-400/25 dark:border-t-cyan-400 animate-spin" />
              <p className="text-[14px] font-semibold text-slate-600 dark:text-slate-300">
                Connecting to election broadcast...
              </p>
            </div>
          </main>
        ) : isConfidential ? (
          <>
            {/* Election Countdown Strip */}
            {confidentialElection && (
              <div className="relative z-10 px-3 sm:px-6 lg:px-10 pt-3 pb-1 shrink-0">
                <div className="max-w-[1440px] mx-auto w-full flex items-center justify-center">
                  <BroadcastCountdown
                    endTime={confidentialElection.endTime}
                    status={confidentialElection.status}
                    serverTime={participation?.serverTime}
                    onExpired={refreshNow}
                  />
                </div>
              </div>
            )}

            <main className="relative z-10 flex-1 px-3 sm:px-6 lg:px-10 py-3 sm:py-4">
              <div className="max-w-[1440px] mx-auto w-full">
                <ConfidentialBroadcastView
                  participation={participation}
                  variant="broadcast"
                  query={participationQuery}
                  onQueryChange={setParticipationQuery}
                />
              </div>
            </main>
          </>
        ) : !activeRace ? (
          <main className="relative z-10 flex-1 flex items-center justify-center px-6">
            <div className="max-w-md text-center space-y-4 p-8 rounded-[24px] border border-slate-200 dark:border-white/12 bg-white/90 dark:bg-slate-950/75 backdrop-blur-xl shadow-lg">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-400/30 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                <Vote className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-[22px] font-bold text-slate-900 dark:text-white tracking-tight">
                  No active or concluded elections
                </h1>
                <p className="text-[14px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Broadcast mode displays live election results and final standings once voting begins. Activate an election in the console to start coverage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/admin/results")}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-[12px] bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-[13.5px] font-semibold shadow-[0_8px_20px_-8px_rgba(79,70,229,0.55)] transition-all duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to results
              </button>
            </div>
          </main>
        ) : (
          <>
            {/* Race Callout + Prominent Live Countdown Strip */}
            <div className="relative z-10 px-3 sm:px-6 lg:px-10 pt-2.5 sm:pt-3 pb-1 shrink-0">
              <div className="max-w-[1440px] mx-auto w-full flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
                <div className="min-w-0 text-center md:text-left">
                  <p className="text-[14.5px] sm:text-[16px] lg:text-[18px] font-bold text-slate-900 dark:text-white tracking-[-0.015em] break-words sm:truncate">
                    {leadHeadline}
                  </p>
                  {leadDetail && (
                    <p className="text-[12px] sm:text-[13px] font-medium text-slate-600 dark:text-slate-300/85 break-words sm:truncate tabular-nums">
                      {leadDetail}
                    </p>
                  )}
                </div>

                <BroadcastCountdown
                  endTime={activeRace.electionEndTime}
                  status={activeRace.status}
                  serverTime={activeRace.serverTime}
                  onExpired={refreshNow}
                />
              </div>
            </div>

            {/* Center Stage: Balanced Results Podium + Optional Field Standings */}
            <main className="relative z-10 flex-1 w-full px-3 sm:px-6 lg:px-10 py-3 sm:py-5 flex flex-col justify-center">
              <div
                className={`w-full max-w-[1440px] mx-auto grid grid-cols-1 gap-5 lg:gap-7 ${
                  hasFieldStandings ? "lg:grid-cols-12 lg:items-end" : "lg:grid-cols-1 items-center"
                }`}
              >
                <section
                  className={`w-full min-w-0 flex flex-col justify-end ${
                    hasFieldStandings ? "lg:col-span-8 xl:col-span-9" : "lg:col-span-1"
                  }`}
                >
                  <LivePodium
                    contenders={contenders}
                    isEnded={isRaceEnded}
                    fullWidth={!hasFieldStandings}
                  />
                </section>

                {hasFieldStandings && (
                  <div className="lg:col-span-4 xl:col-span-3 w-full min-w-0 max-h-[360px] lg:h-[372px] lg:max-h-[372px] flex flex-col">
                    <BroadcastTicker contenders={contenders} maxVotes={maxVotes} />
                  </div>
                )}
              </div>
            </main>

            {/* Lower-Third Voter Turnout Broadcast Bar */}
            <footer className="relative z-20 px-3 sm:px-6 lg:px-10 pb-3 sm:pb-4 pt-1 shrink-0">
              <div className="max-w-[1440px] mx-auto w-full">
                <TurnoutTracker
                  totalVoters={activeRace.totalVoters ?? 0}
                  votesCast={activeRace.votesCast ?? 0}
                  remainingVotes={activeRace.remainingVotes ?? 0}
                  turnoutPct={activeRace.turnoutPct ?? 0}
                />
              </div>
            </footer>
          </>
        )}
      </div>
    </MotionConfig>
  );
};

export default LiveBroadcastDashboard;
