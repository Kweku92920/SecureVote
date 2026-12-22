import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, ArrowDown, Crown, X, Sparkles } from "lucide-react";
import RollingNumber from "./RollingNumber";
import { CandidateAvatar } from "../ui";

const RankDelta = ({ delta = 0 }) => {
  if (!delta) return null;
  if (delta > 0) {
    return (
      <motion.span
        initial={{ scale: 0.6, y: 6 }}
        animate={{ scale: 1, y: 0 }}
        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] bg-emerald-500 text-white font-mono text-[11px] font-bold tabular-nums shadow-sm"
      >
        <ArrowUp className="w-3 h-3 stroke-[3]" aria-hidden="true" />
        {delta}
      </motion.span>
    );
  }
  return (
    <motion.span
      initial={{ scale: 0.6, y: -6 }}
      animate={{ scale: 1, y: 0 }}
      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] bg-rose-500 text-white font-mono text-[11px] font-bold tabular-nums shadow-sm"
    >
      <ArrowDown className="w-3 h-3 stroke-[3]" aria-hidden="true" />
      {Math.abs(delta)}
    </motion.span>
  );
};

export const LivePodium = ({
  contenders = [],
  totalVotes = 0,
  selectedCandidateId = null,
  onSelectCandidate = () => {},
}) => {
  const topThree = contenders.slice(0, 3);
  const maxVotes = Math.max(...topThree.map((c) => c.votes || 0), 1);
  const awaitingVotes = totalVotes === 0;
  const selected = topThree.find((c) => c.id === selectedCandidateId) || null;
  const leaderColor = !awaitingVotes && topThree[0] ? topThree[0].studioColor : "#2563EB";

  // Classic broadcast podium order: 2nd | 1st | 3rd
  const getOrderClass = (rank) => {
    if (rank === 1) return "order-2";
    if (rank === 2) return "order-1";
    return "order-3";
  };

  const getRankHeightPct = (candidate, rank) => {
    if (awaitingVotes) {
      return rank === 1 ? 46 : rank === 2 ? 38 : 31;
    }
    const ratio = (candidate.votes || 0) / maxVotes;
    return Math.round(Math.max(28, Math.min(96, 28 + ratio * 68)));
  };

  return (
    <div
      className="relative w-full h-full flex flex-col justify-between min-h-[390px] rounded-[20px] border border-white/[0.12] bg-[#10162B] overflow-hidden px-4 sm:px-8 pt-5 pb-0 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)]"
      style={{
        backgroundImage: `radial-gradient(ellipse 70% 55% at 50% 100%, ${leaderColor}38, transparent 70%)`,
      }}
    >
      {/* Top Spotlight Inspection Strip */}
      <div className="relative z-20 flex items-center justify-between gap-4 min-h-[34px] pb-3 border-b border-white/[0.09]">
        {selected ? (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] min-w-0">
            <span
              className="w-3 h-3 rounded-[3px] shrink-0 shadow-sm"
              style={{ backgroundColor: selected.studioBright || selected.studioColor }}
              aria-hidden="true"
            />
            <span className="font-extrabold text-white truncate">{selected.name}</span>
            <span className="text-slate-300 truncate">{selected.party || "Independent"}</span>
            <span className="text-white/30" aria-hidden="true">·</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {(selected.votes || 0).toLocaleString()} votes ({selected.sharePct}%)
            </span>
            {!awaitingVotes && (
              <>
                <span className="text-white/30" aria-hidden="true">·</span>
                <span className="font-mono text-[12px] font-bold text-amber-300 tabular-nums">
                  {selected.rank === 1
                    ? "Currently in the lead!"
                    : `${selected.behindLeader.toLocaleString()} votes behind #1`}
                </span>
              </>
            )}
          </div>
        ) : (
          <p className="text-[13px] font-semibold text-slate-200 flex items-center gap-2 truncate">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            {awaitingVotes
              ? "Stage set & live! First ballot launches the race."
              : "Tap any podium block to spotlight a contender live"}
          </p>
        )}

        {selected ? (
          <button
            type="button"
            onClick={() => onSelectCandidate(null)}
            aria-label="Clear spotlight"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-white/10 hover:bg-white/20 text-[12px] font-bold text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Clear
          </button>
        ) : (
          <span className="hidden sm:inline font-mono text-[11.5px] font-bold text-slate-300 tabular-nums shrink-0">
            Top {topThree.length} · {contenders.length} running
          </span>
        )}
      </div>

      {/* Stage Area with Colorful Full-Body Eurovision/F1 Columns */}
      <div className="relative flex-1 flex items-end justify-center gap-3.5 sm:gap-7 lg:gap-10 pt-10">
        {/* Subtle horizontal scoreboard tick markers */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 top-10 flex flex-col justify-between"
        >
          {[100, 75, 50, 25].map((pct) => (
            <div key={pct} className="w-full flex items-center gap-3">
              <span className="hidden sm:inline-block w-9 text-right font-mono text-[10.5px] font-bold text-white/30 tabular-nums">
                {awaitingVotes ? "" : `${pct}%`}
              </span>
              <div className="flex-1 border-t border-white/[0.06]" />
            </div>
          ))}
          <div className="w-full border-t-2 border-white/[0.18]" />
        </div>

        {topThree.length === 0 ? (
          <div className="self-center text-center text-slate-300 text-[15px] font-semibold pb-16">
            No candidates registered in this race.
          </div>
        ) : (
          topThree.map((candidate) => {
            const rank = Math.min(Math.max(candidate.rank || 1, 1), 3);
            const isFirst = rank === 1 && !awaitingVotes;
            const isSelected = selectedCandidateId === candidate.id;
            const isDimmed = Boolean(selectedCandidateId) && !isSelected;
            const columnHeightPct = getRankHeightPct(candidate, rank);
            const base = candidate.studioColor || "#2563EB";
            const bright = candidate.studioBright || "#3B82F6";
            const deep = candidate.studioDeep || "#1D4ED8";

            return (
              <motion.button
                key={candidate.id}
                type="button"
                layout
                onClick={() => onSelectCandidate(isSelected ? null : candidate.id)}
                whileHover={{ y: -3 }}
                transition={{
                  layout: { type: "spring", stiffness: 190, damping: 23, mass: 0.85 },
                }}
                className={`group relative flex-1 max-w-[270px] h-full flex flex-col justify-end text-left cursor-pointer focus-visible:outline-none transition-opacity duration-200 ${getOrderClass(
                  rank
                )} ${isDimmed ? "opacity-45 hover:opacity-85" : "opacity-100"}`}
              >
                {/* Floating +N Vote Burst Badge */}
                <AnimatePresence>
                  {candidate.voteGain > 0 && (
                    <motion.span
                      key={`gain-${candidate.id}-${candidate.votes}`}
                      initial={{ opacity: 0, y: 12, scale: 0.7 }}
                      animate={{ opacity: 1, y: -10, scale: 1 }}
                      exit={{ opacity: 0, y: -34 }}
                      transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute -top-2 left-1/2 -translate-x-1/2 z-30 px-2.5 py-1 rounded-[7px] bg-amber-400 text-slate-950 font-mono text-[12px] font-black shadow-lg whitespace-nowrap"
                    >
                      +{candidate.voteGain} VOTE{candidate.voteGain === 1 ? "" : "S"}!
                    </motion.span>
                  )}
                </AnimatePresence>

                {/* Candidate Identity Header */}
                <motion.div
                  layout="position"
                  className="flex flex-col items-center text-center mb-3.5 px-1"
                >
                  {isFirst && (
                    <motion.div
                      animate={{ y: [0, -5, 0] }}
                      transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                      className="mb-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[6px] bg-amber-400 text-slate-950 text-[10.5px] font-black tracking-[0.08em] uppercase shadow-md"
                    >
                      <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                      Leader
                    </motion.div>
                  )}

                  <div className="relative mb-2">
                    <div
                      className="rounded-[18px] p-[3px] shadow-xl transition-transform duration-200 group-hover:scale-[1.04]"
                      style={{
                        background: `linear-gradient(135deg, ${bright}, ${isFirst ? "#FACC15" : base})`,
                      }}
                    >
                      <CandidateAvatar
                        src={candidate.photoUrl}
                        name={candidate.name}
                        size={rank === 1 ? "lg" : "md"}
                        colorIndex={candidate.colorIndex ?? rank - 1}
                        className={
                          rank === 1
                            ? "!w-15 !h-15 sm:!w-[78px] sm:!h-[78px] !rounded-[14px] !ring-2 !ring-[#10162B]"
                            : "!w-12 !h-12 sm:!w-16 sm:!h-16 !rounded-[14px] !ring-2 !ring-[#10162B]"
                        }
                      />
                    </div>

                    <span
                      className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-[6px] font-mono text-[10.5px] font-black text-white shadow-md whitespace-nowrap"
                      style={{ backgroundColor: isFirst ? "#D97706" : deep }}
                    >
                      {awaitingVotes ? "READY" : `#${rank}`}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-center gap-1.5 max-w-full">
                    <h2
                      className={`font-extrabold text-white tracking-[-0.02em] truncate ${
                        rank === 1 ? "text-[17px] sm:text-[21px]" : "text-[14.5px] sm:text-[17.5px]"
                      }`}
                    >
                      {candidate.name}
                    </h2>
                    <RankDelta delta={candidate.rankDelta} />
                  </div>

                  <p className="text-[12px] font-bold truncate max-w-full mt-0.5 text-slate-300">
                    {candidate.party || "Independent"}
                  </p>
                </motion.div>

                {/* Full-Color Broadcast Scoreboard Column */}
                <motion.div
                  animate={{ height: `${columnHeightPct}%` }}
                  transition={{ type: "spring", stiffness: 120, damping: 19, mass: 0.9 }}
                  className="relative w-full min-h-[126px] max-h-[340px] rounded-t-[16px] overflow-hidden flex flex-col justify-between p-3.5 sm:p-5 border-2 border-b-0 shadow-[0_-12px_36px_-10px_rgba(0,0,0,0.45)]"
                  style={{
                    background: `linear-gradient(180deg, ${bright} 0%, ${base} 52%, ${deep} 100%)`,
                    borderColor: isSelected ? "#FACC15" : "rgba(255,255,255,0.28)",
                  }}
                >
                  {/* Crisp top highlight edge */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-1.5 bg-white/45"
                  />

                  {/* Subtle diagonal broadcast sheen sweep on the leader column */}
                  {isFirst && (
                    <motion.div
                      aria-hidden="true"
                      animate={{ x: ["-130%", "230%"] }}
                      transition={{ duration: 3.4, repeat: Infinity, repeatDelay: 1.5, ease: "easeInOut" }}
                      className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                    />
                  )}

                  {/* Big Bold Rank Watermark Number inside Corner (tasteful typographic craft) */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 -bottom-4 font-mono font-black text-[72px] sm:text-[96px] leading-none text-white/10 select-none"
                  >
                    {awaitingVotes ? "" : rank}
                  </span>

                  <div className="relative z-10 pt-1">
                    <p
                      className={`font-mono font-black tracking-[-0.03em] text-white leading-none drop-shadow-sm ${
                        rank === 1 ? "text-[30px] sm:text-[42px] lg:text-[50px]" : "text-[24px] sm:text-[34px] lg:text-[38px]"
                      }`}
                    >
                      <RollingNumber value={candidate.votes || 0} />
                    </p>
                    <p className="text-[11px] sm:text-[12px] font-extrabold uppercase tracking-[0.1em] text-white/80 mt-1.5">
                      votes
                    </p>
                  </div>

                  <div className="relative z-10 flex items-center justify-between gap-2 pt-3 border-t border-white/25">
                    <span className="font-mono font-black text-[17px] sm:text-[23px] text-white leading-none tabular-nums">
                      <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                    </span>
                    <span className="hidden sm:inline px-2 py-0.5 rounded-[5px] bg-black/25 font-mono text-[11px] font-bold text-white tabular-nums">
                      {awaitingVotes
                        ? "Standby"
                        : rank === 1
                          ? "1st"
                          : `−${candidate.behindLeader.toLocaleString()}`}
                    </span>
                  </div>
                </motion.div>
              </motion.button>
            );
          })
        )}
      </div>
    </div>
  );
};

export default LivePodium;
