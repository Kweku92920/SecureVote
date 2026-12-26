import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MotionConfig, motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Volume2,
  VolumeX,
  Vote,
  X,
} from "lucide-react";
import useBroadcastStream from "../hooks/useBroadcastStream";
import LivePodium from "../components/broadcast/LivePodium";
import BroadcastTicker from "../components/broadcast/BroadcastTicker";
import TurnoutTracker from "../components/broadcast/TurnoutTracker";
import LiveAlertBanner from "../components/broadcast/LiveAlertBanner";
import RollingNumber from "../components/broadcast/RollingNumber";
import { ConfettiBurst } from "../components/ui";

const AUTO_CYCLE_MS = 12000;

const playLeadChangeChime = (audioCtxRef) => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      ctx.resume?.();
    }
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.0001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.09, now + i * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.4);
    });
  } catch {
    // Audio playback may be blocked by browser policy
  }
};

const LiveBroadcastDashboard = () => {
  const navigate = useNavigate();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoCycle, setAutoCycle] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [cycleTick, setCycleTick] = useState(0);
  const audioCtxRef = useRef(null);
  const lastPlayedAlertIdRef = useRef(null);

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
    activityLog,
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

  // Auto-cycle between open races every 12 seconds when enabled
  useEffect(() => {
    if (!autoCycle || races.length <= 1 || isPaused) return undefined;
    const id = setInterval(() => {
      setActiveRaceId((cur) => {
        const idx = races.findIndex((r) => r.positionId === cur);
        const nextIdx = idx >= 0 ? (idx + 1) % races.length : 0;
        return races[nextIdx]?.positionId || cur;
      });
      setCycleTick((t) => t + 1);
    }, AUTO_CYCLE_MS);
    return () => clearInterval(id);
  }, [autoCycle, races, isPaused, setActiveRaceId]);

  // Gentle audio chime when lead changes and sound is enabled
  useEffect(() => {
    if (
      soundEnabled &&
      alert &&
      alert.type === "LEAD_CHANGE" &&
      alert.id !== lastPlayedAlertIdRef.current
    ) {
      lastPlayedAlertIdRef.current = alert.id;
      playLeadChangeChime(audioCtxRef);
    }
  }, [alert, soundEnabled]);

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

  const stepRace = (dir) => {
    if (races.length <= 1) return;
    const idx = races.findIndex((r) => r.positionId === activeRaceId);
    const nextIdx = ((idx >= 0 ? idx : 0) + dir + races.length) % races.length;
    setActiveRaceId(races[nextIdx].positionId);
    setCycleTick((t) => t + 1);
  };

  const contenders = activeRace?.rankings || [];
  const maxVotes = Math.max(...contenders.map((c) => c.votes || 0), 1);
  const currentRaceIndex = Math.max(
    races.findIndex((r) => r.positionId === activeRaceId),
    0
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans fixed inset-0 w-full h-[100dvh] bg-[#071222] text-white overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col select-none">
        {/* Deep Navy-Slate Broadcast Studio Backdrop + Architectural Grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 overflow-hidden"
        >
          <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[1100px] h-[560px] rounded-full bg-[#133b6e]/45 blur-[130px]" />
          <div className="absolute bottom-[-160px] left-1/2 -translate-x-1/2 w-[900px] h-[360px] rounded-full bg-[#b88b26]/12 blur-[120px]" />
          <div
            className="absolute inset-0 opacity-[0.1]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(148,184,230,0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(148,184,230,0.3) 1px, transparent 1px)",
              backgroundSize: "52px 52px",
            }}
          />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_38%,rgba(3,9,18,0.82)_100%)]" />
        </div>

        {/* Celebratory Confetti Overlay */}
        {confettiKey > 0 && <ConfettiBurst key={confettiKey} active count={44} />}

        {/* Dynamic Lead-Change / Milestone / Close-Race Alert Banner */}
        <LiveAlertBanner alert={alert} onDismiss={dismissAlert} />

        {/* Broadcast Top Desk Header */}
        <header className="relative z-20 px-4 sm:px-6 lg:px-8 pt-3 pb-2 flex flex-wrap items-center justify-between gap-3 shrink-0 border-b border-white/10 bg-[#06101e]/75 backdrop-blur-md">
          {/* Left: LIVE status + Velocity */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-md text-[11.5px] font-extrabold tracking-[0.1em] uppercase border whitespace-nowrap ${
                connectionState === "live"
                  ? "bg-rose-600/25 text-rose-200 border-rose-500/60"
                  : connectionState === "reconnecting"
                    ? "bg-amber-500/20 text-amber-200 border-amber-400/50"
                    : "bg-slate-800 text-slate-300 border-slate-600"
              }`}
            >
              {connectionState === "live" ? (
                <span className="relative flex h-2 w-2 text-rose-500 sv-live-pulse" aria-hidden="true">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                </span>
              ) : (
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {connectionState === "live"
                ? "LIVE"
                : connectionState === "reconnecting"
                  ? "RECONNECTING"
                  : "PAUSED"}
            </span>

            <span className="hidden sm:inline-flex items-center text-[12px] font-semibold text-slate-300 whitespace-nowrap">
              Broadcast Mode
            </span>

            <span
              aria-hidden="true"
              className="hidden sm:inline-block h-3.5 w-[1px] bg-white/15"
            />

            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold text-sky-200 whitespace-nowrap tabular-nums">
              <Activity className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
              <RollingNumber value={velocity} />
              <span className="text-slate-300 font-semibold">votes/min</span>
            </span>
          </div>

          {/* Center: Framed Election & Race Switcher Plate */}
          <div className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-center min-w-0">
            <div className="relative flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-[12px] border border-[#e6be5a]/30 bg-[#0b1b32]/90 max-w-full overflow-hidden">
              {races.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepRace(-1)}
                  aria-label="Previous race"
                  title="Previous race"
                  className="h-7 w-7 rounded-md text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}

              <div className="flex flex-col items-center text-center min-w-0 px-1">
                <p className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#f0cc69] truncate max-w-[72vw] sm:max-w-[340px]">
                  {activeRace?.electionTitle || "Live Election Results"}
                  {races.length > 1 ? ` · ${currentRaceIndex + 1}/${races.length}` : ""}
                </p>
                {races.length > 0 && (
                  <div className="relative inline-flex items-center max-w-full">
                    <select
                      aria-label="Select open broadcast race"
                      value={activeRaceId}
                      onChange={(e) => {
                        setActiveRaceId(e.target.value);
                        setCycleTick((t) => t + 1);
                      }}
                      className="appearance-none font-sans bg-transparent text-white text-[17px] sm:text-[20px] lg:text-[22px] font-extrabold tracking-[-0.02em] pr-6 pl-1 cursor-pointer focus:outline-none text-center max-w-[68vw] sm:max-w-[340px] truncate"
                    >
                      {races.map((r) => (
                        <option
                          key={r.positionId}
                          value={r.positionId}
                          className="font-sans bg-[#0a1628] text-white text-[15px]"
                        >
                          {r.title}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="w-4 h-4 text-slate-300 absolute right-0 pointer-events-none"
                      aria-hidden="true"
                    />
                  </div>
                )}
              </div>

              {races.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepRace(1)}
                  aria-label="Next race"
                  title="Next race"
                  className="h-7 w-7 rounded-md text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              {/* Subtle Auto-Cycle progress rail along bottom of race plate */}
              {autoCycle && races.length > 1 && !isPaused && (
                <motion.div
                  key={`cycle-${activeRaceId}-${cycleTick}`}
                  aria-hidden="true"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: AUTO_CYCLE_MS / 1000, ease: "linear" }}
                  style={{ transformOrigin: "0% 50%" }}
                  className="absolute bottom-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#b58724] via-[#f4d87c] to-[#b58724]"
                />
              )}
            </div>
          </div>

          {/* Right: Broadcast Controls */}
          <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
            {races.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setAutoCycle((v) => !v);
                  setCycleTick((t) => t + 1);
                }}
                title={autoCycle ? "Stop auto-cycling races" : "Auto-cycle races every 12s"}
                aria-label={autoCycle ? "Stop auto-cycling races" : "Auto-cycle races"}
                aria-pressed={autoCycle}
                className={`h-8 px-2.5 rounded-md border text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  autoCycle
                    ? "bg-[#e6be5a]/20 border-[#e6be5a]/60 text-[#f6da85]"
                    : "bg-white/[0.06] border-white/12 text-slate-300 hover:text-white hover:bg-white/12"
                }`}
              >
                <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">Auto</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? "Mute lead-change chime" : "Enable lead-change chime"}
              aria-label={soundEnabled ? "Mute lead-change chime" : "Enable lead-change chime"}
              aria-pressed={soundEnabled}
              className={`h-8 w-8 rounded-md border flex items-center justify-center transition-colors ${
                soundEnabled
                  ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                  : "bg-white/[0.06] border-white/12 text-slate-300 hover:text-white hover:bg-white/12"
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={refreshNow}
              title="Refresh live counts"
              aria-label="Refresh live counts"
              className="h-8 w-8 rounded-md bg-white/[0.06] border border-white/12 text-slate-300 hover:text-white hover:bg-white/12 flex items-center justify-center transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={togglePause}
              title={isPaused ? "Resume live updates" : "Pause live updates"}
              aria-label={isPaused ? "Resume live updates" : "Pause live updates"}
              className="h-8 w-8 rounded-md bg-white/[0.06] border border-white/12 text-slate-300 hover:text-white hover:bg-white/12 flex items-center justify-center transition-colors"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              className="hidden sm:flex h-8 w-8 rounded-md bg-white/[0.06] border border-white/12 text-slate-300 hover:text-white hover:bg-white/12 items-center justify-center transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => navigate("/admin/results")}
              title="Exit broadcast mode"
              aria-label="Exit broadcast mode"
              className="h-8 w-8 rounded-md bg-white/[0.08] border border-white/18 text-slate-200 hover:text-white hover:bg-rose-500/30 hover:border-rose-400/50 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Broadcast Stage */}
        {loading ? (
          <main className="relative z-10 flex-1 flex items-center justify-center px-6">
            <div className="text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full border-2 border-[#e6be5a]/30 border-t-[#e6be5a] animate-spin" />
              <p className="text-[14px] font-semibold text-slate-300">
                Connecting to open elections...
              </p>
            </div>
          </main>
        ) : !activeRace ? (
          <main className="relative z-10 flex-1 flex items-center justify-center px-6">
            <div className="max-w-md text-center space-y-4 p-8 rounded-[18px] border border-white/12 bg-[#0a182d]/85 backdrop-blur-xl">
              <div className="w-14 h-14 mx-auto rounded-[14px] bg-[#e6be5a]/15 border border-[#e6be5a]/35 text-[#f0cc69] flex items-center justify-center">
                <Vote className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-[22px] font-extrabold text-white tracking-tight">
                  No open elections right now
                </h1>
                <p className="text-[14px] text-slate-300 leading-relaxed">
                  Broadcast mode only displays live open elections. Activate an election in the console to begin live coverage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/admin/results")}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-gradient-to-r from-[#b58724] via-[#e2bc57] to-[#b58724] text-[#231702] text-[13.5px] font-extrabold transition-all hover:brightness-110"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to results
              </button>
            </div>
          </main>
        ) : (
          <>
            <main className="relative z-10 flex-1 min-h-0 px-4 sm:px-6 lg:px-8 py-2 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch">
              <section className="lg:col-span-8 xl:col-span-9 min-h-[420px] lg:min-h-0 flex flex-col justify-end">
                <LivePodium
                  contenders={contenders}
                  celebrateKey={confettiKey}
                  electionStatus={activeRace.status}
                  leadSummary={activeRace.leadSummary}
                />
              </section>

              <div className="lg:col-span-4 xl:col-span-3 min-h-[260px] lg:min-h-0">
                <BroadcastTicker
                  contenders={contenders}
                  maxVotes={maxVotes}
                  activityLog={activityLog}
                />
              </div>
            </main>

            <footer className="relative z-20 px-4 sm:px-6 lg:px-8 pb-3.5 pt-1.5 shrink-0">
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
