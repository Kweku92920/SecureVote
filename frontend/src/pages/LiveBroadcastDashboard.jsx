import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import {
  Activity,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  X,
  ChevronDown,
  Vote,
  ArrowLeft,
} from "lucide-react";
import useBroadcastStream from "../hooks/useBroadcastStream";
import LivePodium from "../components/broadcast/LivePodium";
import BroadcastTicker from "../components/broadcast/BroadcastTicker";
import TurnoutTracker from "../components/broadcast/TurnoutTracker";
import LiveAlertBanner from "../components/broadcast/LiveAlertBanner";
import RollingNumber from "../components/broadcast/RollingNumber";
import { ConfettiBurst } from "../components/ui";

const LiveBroadcastDashboard = () => {
  const navigate = useNavigate();
  const [isFullscreen, setIsFullscreen] = useState(false);

  const {
    races,
    activeRace,
    activeRaceId,
    setActiveRaceId,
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

  const contenders = activeRace?.rankings || [];
  const maxVotes = Math.max(...contenders.map((c) => c.votes || 0), 1);

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans fixed inset-0 w-full h-[100dvh] bg-[#050814] text-white overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col select-none">
        {/* Dramatic Broadcast Stage Lighting Backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 overflow-hidden"
        >
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[900px] h-[520px] rounded-full bg-indigo-600/20 blur-[120px]" />
          <div className="absolute bottom-[-140px] left-[-100px] w-[520px] h-[420px] rounded-full bg-cyan-500/15 blur-[110px]" />
          <div className="absolute bottom-[-120px] right-[-80px] w-[520px] h-[420px] rounded-full bg-violet-600/15 blur-[110px]" />
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.22) 1px, transparent 1px)",
              backgroundSize: "56px 56px",
            }}
          />
        </div>

        {/* Celebratory Confetti Overlay */}
        {confettiKey > 0 && <ConfettiBurst key={confettiKey} active count={44} />}

        {/* Dynamic Lead-Change / Milestone / Close-Race Alert Banner */}
        <LiveAlertBanner alert={alert} onDismiss={dismissAlert} />

        {/* Minimal Broadcast Top Strip */}
        <header className="relative z-20 px-4 sm:px-6 lg:px-8 pt-3.5 pb-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Left: LIVE badge + Velocity */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11.5px] font-extrabold tracking-[0.1em] uppercase border whitespace-nowrap ${
                connectionState === "live"
                  ? "bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-[0_0_20px_-4px_rgba(244,63,94,0.75)]"
                  : connectionState === "reconnecting"
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/50"
                    : "bg-slate-800 text-slate-300 border-slate-700"
              }`}
            >
              {connectionState === "live" ? (
                <span className="relative flex h-2 w-2 text-rose-500 sv-live-pulse" aria-hidden="true">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                </span>
              ) : (
                <Radio className="w-3 h-3" aria-hidden="true" />
              )}
              {connectionState === "live"
                ? "LIVE"
                : connectionState === "reconnecting"
                  ? "RECONNECTING"
                  : "PAUSED"}
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[12px] font-bold text-cyan-300 whitespace-nowrap tabular-nums">
              <Activity className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              <RollingNumber value={velocity} />
              <span className="text-slate-300 font-semibold">votes/min</span>
            </span>
          </div>

          {/* Center: Open Race Title + Switcher */}
          <div className="order-3 lg:order-2 w-full lg:w-auto flex flex-col items-center text-center min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-indigo-200 truncate">
              {activeRace?.electionTitle || "SecureVote Live Broadcast"}
            </p>
            {races.length > 0 && (
              <div className="relative inline-flex items-center max-w-full">
                <select
                  aria-label="Select open broadcast race"
                  value={activeRaceId}
                  onChange={(e) => setActiveRaceId(e.target.value)}
                  className="appearance-none font-sans bg-transparent text-white text-[18px] sm:text-[22px] lg:text-[24px] font-extrabold tracking-[-0.025em] pr-7 pl-2 cursor-pointer focus:outline-none text-center max-w-[85vw] sm:max-w-full truncate"
                >
                  {races.map((r) => (
                    <option key={r.positionId} value={r.positionId} className="font-sans bg-slate-900 text-white text-[15px]">
                      {r.title}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-200 absolute right-1 pointer-events-none" aria-hidden="true" />
              </div>
            )}
          </div>

          {/* Right: Sleek Broadcast Utility Controls */}
          <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={refreshNow}
              title="Refresh live counts"
              aria-label="Refresh live counts"
              className="h-8 w-8 rounded-full bg-white/[0.06] border border-white/10 text-slate-300 hover:text-white hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={togglePause}
              title={isPaused ? "Resume live updates" : "Pause live updates"}
              aria-label={isPaused ? "Resume live updates" : "Pause live updates"}
              className="h-8 w-8 rounded-full bg-white/[0.06] border border-white/10 text-slate-300 hover:text-white hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              className="hidden sm:flex h-8 w-8 rounded-full bg-white/[0.06] border border-white/10 text-slate-300 hover:text-white hover:bg-white/15 items-center justify-center transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => navigate("/admin/results")}
              title="Exit broadcast mode"
              aria-label="Exit broadcast mode"
              className="h-8 w-8 rounded-full bg-white/[0.08] border border-white/15 text-slate-200 hover:text-white hover:bg-rose-500/30 hover:border-rose-400/50 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Broadcast Stage */}
        {loading ? (
          <main className="relative z-10 flex-1 flex items-center justify-center px-6">
            <div className="text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin" />
              <p className="text-[14px] font-semibold text-slate-300">
                Connecting to open elections...
              </p>
            </div>
          </main>
        ) : !activeRace ? (
          <main className="relative z-10 flex-1 flex items-center justify-center px-6">
            <div className="max-w-md text-center space-y-4 p-8 rounded-[24px] border border-white/10 bg-slate-950/70 backdrop-blur-xl">
              <div className="w-14 h-14 mx-auto rounded-[18px] bg-indigo-500/15 border border-indigo-400/30 text-indigo-300 flex items-center justify-center">
                <Vote className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-[22px] font-extrabold text-white tracking-tight">
                  No open elections right now
                </h1>
                <p className="text-[14px] text-slate-400 leading-relaxed">
                  Broadcast mode only displays live open elections. Activate an election in the console to begin live coverage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/admin/results")}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-[13.5px] font-bold transition-all"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to results
              </button>
            </div>
          </main>
        ) : (
          <>
            <main className="relative z-10 flex-1 min-h-0 px-4 sm:px-6 lg:px-8 py-2 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-stretch">
              <section className="lg:col-span-8 xl:col-span-9 min-h-[380px] lg:min-h-0 flex flex-col justify-end">
                <LivePodium contenders={contenders} celebrateKey={confettiKey} />
              </section>

              <div className="lg:col-span-4 xl:col-span-3 min-h-[260px] lg:min-h-0">
                <BroadcastTicker contenders={contenders} maxVotes={maxVotes} />
              </div>
            </main>

            <footer className="relative z-20 px-4 sm:px-6 lg:px-8 pb-4 pt-2 shrink-0">
              <TurnoutTracker
                totalVoters={activeRace.totalVoters ?? 0}
                votesCast={activeRace.votesCast ?? 0}
                remainingVotes={activeRace.remainingVotes ?? 0}
                turnoutPct={activeRace.turnoutPct ?? 0}
              />
            </footer>
          </>
        )}
      </div>
    </MotionConfig>
  );
};

export default LiveBroadcastDashboard;
