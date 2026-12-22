import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  BarChart3,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Vote,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  PartyPopper,
} from "lucide-react";
import useBroadcastStream from "../hooks/useBroadcastStream";
import useSoundFX from "../hooks/useSoundFX";
import LivePodium from "../components/broadcast/LivePodium";
import RaceBreakdownView from "../components/broadcast/RaceBreakdownView";
import MultiRaceWall from "../components/broadcast/MultiRaceWall";
import BroadcastTicker from "../components/broadcast/BroadcastTicker";
import TurnoutTracker from "../components/broadcast/TurnoutTracker";
import LiveAlertBanner from "../components/broadcast/LiveAlertBanner";
import RollingNumber from "../components/broadcast/RollingNumber";
import { ConfettiBurst } from "../components/ui";

const VIEW_MODES = [
  { id: "podium", label: "Podium", icon: Trophy, activeClass: "bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950" },
  { id: "breakdown", label: "Chart", icon: BarChart3, activeClass: "bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950" },
  { id: "wall", label: "All races", icon: LayoutGrid, activeClass: "bg-gradient-to-r from-emerald-400 to-teal-500 text-slate-950" },
];

const REACTIONS = ["👏", "🔥", "🎉", "🚀", "❤️"];
const AUTO_CYCLE_MS = 12_000;

const LiveBroadcastDashboard = () => {
  const navigate = useNavigate();
  const { soundEnabled, toggleSound, playLeadChange, playCelebrate, playTick } = useSoundFX({
    defaultEnabled: false,
  });

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMode, setViewMode] = useState("podium"); // "podium" | "breakdown" | "wall"
  const [autoCycle, setAutoCycle] = useState(false);
  const [cycleProgress, setCycleProgress] = useState(0);
  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const [manualConfettiKey, setManualConfettiKey] = useState(0);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  );
  const [floatingReactions, setFloatingReactions] = useState([]);
  const lastAlertIdRef = useRef(null);
  const lastPulseRef = useRef(0);
  const reactionSeqRef = useRef(0);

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
    votePulseKey,
    activityLog,
    refreshNow,
  } = useBroadcastStream();

  // Live studio wall clock
  useEffect(() => {
    const id = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Optional subtle studio audio cues
  useEffect(() => {
    if (alert?.id && alert.id !== lastAlertIdRef.current) {
      lastAlertIdRef.current = alert.id;
      if (alert.type === "LEAD_CHANGE" || alert.type === "MILESTONE") {
        playLeadChange();
      }
    }
  }, [alert, playLeadChange]);

  useEffect(() => {
    if (votePulseKey > 0 && votePulseKey !== lastPulseRef.current) {
      lastPulseRef.current = votePulseKey;
      playTick();
    }
  }, [votePulseKey, playTick]);

  // Clear candidate spotlight when switching races
  useEffect(() => {
    setSelectedCandidateId(null);
  }, [activeRaceId]);

  // Auto-cycle across open races (with colorful progress rail)
  useEffect(() => {
    if (!autoCycle || races.length < 2 || viewMode === "wall" || isPaused) {
      setCycleProgress(0);
      return undefined;
    }
    const tickMs = 200;
    let elapsed = 0;
    const id = setInterval(() => {
      elapsed += tickMs;
      if (elapsed >= AUTO_CYCLE_MS) {
        elapsed = 0;
        const idx = races.findIndex((r) => r.positionId === activeRaceId);
        const nextIdx = (idx + 1) % races.length;
        setActiveRaceId(races[nextIdx].positionId);
      }
      setCycleProgress(Math.min((elapsed / AUTO_CYCLE_MS) * 100, 100));
    }, tickMs);
    return () => clearInterval(id);
  }, [autoCycle, races, activeRaceId, viewMode, isPaused, setActiveRaceId]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Fullscreen may be blocked in embedded frames
    }
  }, []);

  const stepRace = useCallback(
    (dir) => {
      if (races.length < 2) return;
      const idx = races.findIndex((r) => r.positionId === activeRaceId);
      const nextIdx = (idx + dir + races.length) % races.length;
      setActiveRaceId(races[nextIdx].positionId);
    },
    [races, activeRaceId, setActiveRaceId]
  );

  // Studio keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") {
        return;
      }
      if (e.key === "Escape" && !document.fullscreenElement) {
        navigate("/admin/results");
      } else if (e.key === "ArrowRight") {
        stepRace(1);
      } else if (e.key === "ArrowLeft") {
        stepRace(-1);
      } else if (e.key.toLowerCase() === "v") {
        setViewMode((cur) => {
          const i = VIEW_MODES.findIndex((m) => m.id === cur);
          return VIEW_MODES[(i + 1) % VIEW_MODES.length].id;
        });
      } else if (e.key.toLowerCase() === "a") {
        setAutoCycle((v) => !v);
      } else if (e.key === " ") {
        e.preventDefault();
        togglePause();
      } else if (e.key.toLowerCase() === "f") {
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, stepRace, togglePause, toggleFullscreen]);

  // Fun floating audience reactions for watch parties
  const triggerReaction = (emoji) => {
    reactionSeqRef.current += 1;
    const seq = reactionSeqRef.current;
    const id = `rx-${seq}`;
    const drift = Math.sin(seq * 1.7) * 52;
    const rightOffset = 18 + (seq % 6) * 14;
    setFloatingReactions((prev) => [...prev.slice(-16), { id, emoji, drift, rightOffset }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 1600);
  };

  const triggerPartyBlast = () => {
    setManualConfettiKey((k) => k + 1);
    playCelebrate();
  };

  const contenders = activeRace?.rankings || [];
  const activeIdx = races.findIndex((r) => r.positionId === activeRaceId);
  const stageLeaderColor =
    activeRace && activeRace.votesCast > 0 && contenders[0]
      ? contenders[0].studioColor
      : "#2563EB";
  const combinedConfettiKey = confettiKey + manualConfettiKey;

  // Live newsroom crawl items derived strictly from real open races
  const marqueeItems = useMemo(() => {
    if (!races.length) return [];
    return races.flatMap((r) => {
      const top = r.rankings[0];
      const base = `${r.title}: ${r.leadSummary?.headline || "Open now"} · ${r.votesCast.toLocaleString()} / ${r.totalVoters.toLocaleString()} voted (${r.turnoutPct}%)`;
      const extra =
        r.votesCast > 0 && top
          ? `Leading ${r.title}: ${top.name} (${top.sharePct}%)`
          : `${r.electionTitle} is LIVE — ${r.rankings.length} contenders on the ballot`;
      return [base, extra];
    });
  }, [races]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="fixed inset-0 w-screen h-screen bg-[#080C1B] text-[#F8FAFC] overflow-y-auto lg:overflow-hidden flex flex-col transition-colors duration-700"
        style={{
          backgroundImage: `radial-gradient(ellipse 80% 42% at 50% 0%, ${stageLeaderColor}33, transparent 65%), linear-gradient(180deg, #080C1B 0%, #0B1126 100%)`,
        }}
      >
        {/* Celebratory Confetti Overlay */}
        {combinedConfettiKey > 0 && <ConfettiBurst key={combinedConfettiKey} active count={62} />}

        {/* Punchy Breaking Alert Banner */}
        <LiveAlertBanner alert={alert} onDismiss={dismissAlert} />

        {/* Floating Live Audience Reactions */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-30">
          <AnimatePresence>
            {floatingReactions.map((r) => (
              <motion.span
                key={r.id}
                initial={{ opacity: 1, y: 0, x: 0, scale: 0.7 }}
                animate={{ opacity: 0, y: -260, x: r.drift, scale: 1.5 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.45, ease: [0.16, 1, 0.3, 1] }}
                style={{ right: `${r.rightOffset}px`, bottom: "152px" }}
                className="fixed text-[32px] select-none drop-shadow-lg"
              >
                {r.emoji}
              </motion.span>
            ))}
          </AnimatePresence>
        </div>

        {/* Vibrant Broadcast Accent Ribbon at Very Top */}
        <div
          aria-hidden="true"
          className="h-[3px] w-full shrink-0 bg-gradient-to-r from-blue-500 via-emerald-400 via-amber-400 to-rose-500"
        />

        {/* Crisp Energetic Studio Header */}
        <header className="relative z-20 px-4 sm:px-6 lg:px-7 h-15 border-b border-white/[0.1] bg-[#0B1022]/90 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
          {/* Left: ON AIR status + clock + pace */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-[7px] font-mono text-[11.5px] font-black tracking-[0.08em] uppercase whitespace-nowrap ${
                connectionState === "live"
                  ? "bg-rose-600 text-white shadow-[0_0_18px_-2px_rgba(225,29,72,0.75)]"
                  : connectionState === "reconnecting"
                    ? "bg-amber-500 text-slate-950"
                    : "bg-slate-700 text-slate-200"
              }`}
            >
              <span
                className={`relative flex h-2 w-2 shrink-0 ${
                  connectionState === "live" ? "text-white sv-live-pulse" : ""
                }`}
                aria-hidden="true"
              >
                <span className="relative inline-flex rounded-full h-2 w-2 bg-current" />
              </span>
              {connectionState === "live"
                ? "On air"
                : connectionState === "reconnecting"
                  ? "Syncing"
                  : "Paused"}
            </div>

            <span className="hidden md:inline font-mono text-[12.5px] font-bold text-slate-300 tabular-nums whitespace-nowrap">
              {clockText}
            </span>

            <span className="hidden sm:inline-flex items-baseline gap-1 px-2.5 py-1 rounded-[7px] bg-white/[0.08] font-mono text-[12px] font-bold text-cyan-300 tabular-nums whitespace-nowrap">
              <RollingNumber value={velocity} />
              <span className="text-slate-300 font-sans text-[11.5px] font-semibold">votes/min</span>
            </span>
          </div>

          {/* Center: Colorful View Mode Switcher */}
          <div className="hidden sm:flex items-center gap-1 p-1 rounded-[10px] bg-black/40 border border-white/[0.08]">
            {VIEW_MODES.map((mode) => {
              const Icon = mode.icon;
              const active = viewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setViewMode(mode.id)}
                  className={`inline-flex items-center gap-1.5 h-7 px-3.5 rounded-[7px] text-[12px] font-extrabold transition-all whitespace-nowrap cursor-pointer ${
                    active ? `${mode.activeClass} shadow-sm` : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {mode.label}
                </button>
              );
            })}
          </div>

          {/* Right: Studio Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {races.length > 1 && viewMode !== "wall" && (
              <button
                type="button"
                onClick={() => setAutoCycle((v) => !v)}
                title={autoCycle ? "Stop auto-rotating races (A)" : "Auto-rotate open races (A)"}
                aria-label={autoCycle ? "Stop auto-rotating races" : "Auto-rotate open races"}
                className={`h-8 px-2.5 rounded-[8px] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  autoCycle
                    ? "bg-amber-400 text-slate-950"
                    : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Auto</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleSound}
              title={soundEnabled ? "Mute live audio cues" : "Enable live audio cues"}
              aria-label={soundEnabled ? "Mute live audio cues" : "Enable live audio cues"}
              className={`h-8 w-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
                soundEnabled
                  ? "text-emerald-300 bg-emerald-500/20"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={refreshNow}
              title="Refresh live counts"
              aria-label="Refresh live counts"
              className="h-8 w-8 rounded-[8px] text-slate-300 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={togglePause}
              title={isPaused ? "Resume live feed (Space)" : "Pause live feed (Space)"}
              aria-label={isPaused ? "Resume live feed" : "Pause live feed"}
              className="h-8 w-8 rounded-[8px] text-slate-300 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              className="hidden sm:flex h-8 w-8 rounded-[8px] text-slate-300 hover:text-white hover:bg-white/[0.08] items-center justify-center transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <span className="h-4 w-px bg-white/[0.12] mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => navigate("/admin/results")}
              title="Exit broadcast mode (Esc)"
              aria-label="Exit broadcast mode"
              className="h-8 px-2.5 rounded-[8px] bg-white/[0.08] text-[12px] font-bold text-white hover:bg-rose-600 inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Exit</span>
            </button>
          </div>
        </header>

        {/* Auto-Cycle Colorful Progress Rail */}
        {autoCycle && races.length > 1 && viewMode !== "wall" && !isPaused && (
          <div className="h-[3px] w-full bg-white/[0.08] shrink-0" aria-hidden="true">
            <div
              className="h-full bg-gradient-to-r from-amber-400 via-orange-400 to-rose-500 transition-[width] duration-200 ease-linear"
              style={{ width: `${cycleProgress}%` }}
            />
          </div>
        )}

        {/* Loading / Empty / Live Studio Stage */}
        {loading ? (
          <main className="flex-1 flex items-center justify-center px-6">
            <div className="text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full border-3 border-white/15 border-t-amber-400 animate-spin" />
              <p className="text-[14px] font-bold text-slate-200">
                Tuning into live open elections...
              </p>
            </div>
          </main>
        ) : !activeRace ? (
          <main className="flex-1 flex items-center justify-center px-6">
            <div className="max-w-md text-center space-y-5 p-8 rounded-[20px] border border-white/[0.14] bg-[#10162B] shadow-2xl">
              <div className="w-14 h-14 mx-auto rounded-[16px] bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shadow-lg">
                <Vote className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-[24px] font-black text-white tracking-[-0.02em]">
                  No open elections right now
                </h1>
                <p className="text-[14px] text-slate-300 leading-relaxed">
                  Broadcast mode only displays live open elections. Activate an election in the admin console to start the show!
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/admin/results")}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-[11px] bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 hover:from-amber-300 hover:to-orange-400 text-[14px] font-black transition-all cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to results
              </button>
            </div>
          </main>
        ) : (
          <>
            {/* Catchy Race Headline + Colorful Race Switcher */}
            <div className="px-4 sm:px-6 lg:px-7 pt-3.5 pb-2.5 flex flex-col md:flex-row md:items-end justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-amber-300 truncate">
                  {viewMode === "wall"
                    ? `Live coverage · ${races.length} open ${races.length === 1 ? "race" : "races"}`
                    : `${activeRace.electionTitle} · Race ${activeIdx + 1} of ${races.length}`}
                </p>
                <h1 className="text-[26px] sm:text-[32px] font-black text-white tracking-[-0.03em] leading-tight truncate mt-0.5">
                  {viewMode === "wall" ? "All open races live" : activeRace.title}
                </h1>
              </div>

              {/* Mobile view switcher */}
              <div className="flex sm:hidden items-center gap-1 p-1 rounded-[10px] bg-black/40 border border-white/[0.08] self-start">
                {VIEW_MODES.map((mode) => {
                  const active = viewMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setViewMode(mode.id)}
                      className={`h-7 px-3 rounded-[7px] text-[12px] font-extrabold transition-colors ${
                        active ? mode.activeClass : "text-slate-300"
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {/* Interactive Open Race Switcher */}
              {races.length > 1 && viewMode !== "wall" && (
                <div className="flex items-center gap-2 shrink-0 overflow-x-auto max-w-full pb-0.5">
                  <button
                    type="button"
                    onClick={() => stepRace(-1)}
                    aria-label="Previous race"
                    className="h-8 w-8 rounded-[8px] border border-white/[0.12] bg-[#10162B] text-white hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#10162B] border border-white/[0.12]">
                    {races.map((r) => {
                      const active = r.positionId === activeRaceId;
                      return (
                        <button
                          key={r.positionId}
                          type="button"
                          onClick={() => setActiveRaceId(r.positionId)}
                          className={`h-7 px-3.5 rounded-[7px] text-[12px] font-extrabold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? "bg-white text-slate-950 shadow-sm"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {r.title}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => stepRace(1)}
                    aria-label="Next race"
                    className="h-8 w-8 rounded-[8px] border border-white/[0.12] bg-[#10162B] text-white hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Active Vivid Stage */}
            <main className="relative z-10 flex-1 min-h-0 px-4 sm:px-6 lg:px-7 pb-3">
              <AnimatePresence mode="wait">
                {viewMode === "wall" ? (
                  <motion.div
                    key="view-wall"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.22 }}
                    className="h-full"
                  >
                    <MultiRaceWall
                      races={races}
                      activeRaceId={activeRaceId}
                      onOpenRace={(id) => {
                        setActiveRaceId(id);
                        setViewMode("podium");
                      }}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key={`view-${viewMode}-${activeRace.positionId}`}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.22 }}
                    className="h-full grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
                  >
                    <section className="lg:col-span-8 xl:col-span-9 min-h-[390px] lg:min-h-0">
                      {viewMode === "breakdown" ? (
                        <RaceBreakdownView
                          contenders={contenders}
                          totalVotes={activeRace.votesCast ?? 0}
                          selectedCandidateId={selectedCandidateId}
                          onSelectCandidate={setSelectedCandidateId}
                        />
                      ) : (
                        <LivePodium
                          contenders={contenders}
                          totalVotes={activeRace.votesCast ?? 0}
                          selectedCandidateId={selectedCandidateId}
                          onSelectCandidate={setSelectedCandidateId}
                        />
                      )}
                    </section>

                    <div className="lg:col-span-4 xl:col-span-3 min-h-[260px] lg:min-h-0">
                      <BroadcastTicker
                        contenders={contenders}
                        totalVotes={activeRace.votesCast ?? 0}
                        activityLog={activityLog}
                        selectedCandidateId={selectedCandidateId}
                        onSelectCandidate={setSelectedCandidateId}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </main>

            {/* Lower-Third + Watch-Party Reactions & Confetti */}
            <footer className="relative z-20 px-4 sm:px-6 lg:px-7 pb-2.5 pt-1 flex items-end gap-3 shrink-0">
              <div className="flex-1 min-w-0">
                <TurnoutTracker
                  totalVoters={activeRace.totalVoters ?? 0}
                  votesCast={activeRace.votesCast ?? 0}
                  remainingVotes={activeRace.remainingVotes ?? 0}
                  turnoutPct={activeRace.turnoutPct ?? 0}
                  leadSummary={activeRace.leadSummary}
                />
              </div>

              <div
                className="hidden sm:flex items-center gap-1 p-1.5 rounded-[14px] border border-white/[0.12] bg-[#10162B] shrink-0 shadow-lg"
                aria-label="Live viewer reactions"
              >
                {REACTIONS.map((emoji) => (
                  <motion.button
                    key={emoji}
                    type="button"
                    whileTap={{ scale: 0.78 }}
                    whileHover={{ scale: 1.18 }}
                    onClick={() => triggerReaction(emoji)}
                    aria-label={`React with ${emoji}`}
                    className="w-9 h-9 rounded-[9px] hover:bg-white/10 flex items-center justify-center text-[19px] cursor-pointer"
                  >
                    {emoji}
                  </motion.button>
                ))}
                <span className="h-5 w-px bg-white/15 mx-0.5" aria-hidden="true" />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={triggerPartyBlast}
                  title="Launch confetti!"
                  aria-label="Launch confetti"
                  className="h-9 px-3 rounded-[9px] bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PartyPopper className="w-3.5 h-3.5" aria-hidden="true" />
                  Cheer
                </motion.button>
              </div>
            </footer>

            {/* Catchy TV-Style Live Scrolling Headline Ticker */}
            {marqueeItems.length > 0 && (
              <div
                aria-label="Live election headline crawl"
                className="relative z-20 h-8 bg-gradient-to-r from-blue-600 via-violet-600 to-rose-600 text-white flex items-center overflow-hidden shrink-0 border-t border-white/20"
              >
                <span className="relative z-10 h-full px-3.5 bg-slate-950 font-mono text-[10.5px] font-black uppercase tracking-[0.12em] flex items-center shrink-0">
                  Live updates
                </span>
                <div className="flex-1 overflow-hidden">
                  <div className="sv-marquee-track flex items-center gap-10 whitespace-nowrap font-bold text-[12.5px] tracking-[0.01em] pl-6">
                    {[...marqueeItems, ...marqueeItems].map((line, i) => (
                      <span key={i} className="inline-flex items-center gap-3">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" aria-hidden="true" />
                        {line}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </MotionConfig>
  );
};

export default LiveBroadcastDashboard;
