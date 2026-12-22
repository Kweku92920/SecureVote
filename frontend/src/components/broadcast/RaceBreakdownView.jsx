import React from "react";
import { motion } from "framer-motion";
import { ArrowUp, ArrowDown, Crown } from "lucide-react";
import RollingNumber from "./RollingNumber";
import { CandidateAvatar } from "../ui";

export const RaceBreakdownView = ({
  contenders = [],
  totalVotes = 0,
  selectedCandidateId = null,
  onSelectCandidate = () => {},
}) => {
  const maxVotes = Math.max(...contenders.map((c) => c.votes || 0), 1);
  const awaitingVotes = totalVotes === 0;
  const spotlight =
    contenders.find((c) => c.id === selectedCandidateId) || contenders[0] || null;
  const spotColor = spotlight?.studioColor || "#2563EB";
  const spotBright = spotlight?.studioBright || "#3B82F6";
  const spotDeep = spotlight?.studioDeep || "#1D4ED8";

  return (
    <div className="w-full h-full grid grid-cols-1 xl:grid-cols-12 gap-4 min-h-[390px]">
      {/* Left: Vivid Colorful Horizontal Scoreboard Bars */}
      <div className="xl:col-span-8 rounded-[20px] border border-white/[0.12] bg-[#10162B] p-5 sm:p-6 flex flex-col justify-between shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)]">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div>
            <h2 className="text-[17px] font-extrabold text-white tracking-[-0.02em]">
              Live race chart
            </h2>
            <p className="text-[12.5px] font-medium text-slate-300 mt-0.5">
              Tap any candidate to light up their head-to-head matchup card
            </p>
          </div>
          <span className="px-3 py-1 rounded-[7px] bg-white/10 font-mono text-[12px] font-bold text-white tabular-nums shrink-0">
            {totalVotes.toLocaleString()} votes
          </span>
        </div>

        <div className="flex-1 flex flex-col justify-center gap-3.5 py-5">
          {contenders.map((candidate) => {
            const isSelected = spotlight?.id === candidate.id;
            const barWidth = awaitingVotes
              ? 8
              : Math.max(((candidate.votes || 0) / maxVotes) * 100, 6);
            const base = candidate.studioColor || "#2563EB";
            const bright = candidate.studioBright || "#3B82F6";

            return (
              <motion.button
                key={candidate.id}
                type="button"
                layout
                onClick={() => onSelectCandidate(candidate.id)}
                whileHover={{ x: 2 }}
                transition={{ layout: { type: "spring", stiffness: 220, damping: 26 } }}
                className={`w-full text-left p-3.5 rounded-[14px] border-2 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-white/[0.08] border-white/35"
                    : "bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.06]"
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-7 h-7 rounded-[8px] font-mono text-[12px] font-black text-white flex items-center justify-center shrink-0 shadow-sm"
                      style={{ backgroundColor: base }}
                    >
                      {awaitingVotes ? "—" : candidate.rank}
                    </span>
                    <CandidateAvatar
                      src={candidate.photoUrl}
                      name={candidate.name}
                      size="sm"
                      colorIndex={candidate.colorIndex ?? candidate.rank}
                      className="!w-10 !h-10 !rounded-[10px] !ring-2 !ring-white/20"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[15.5px] font-extrabold text-white truncate">
                          {candidate.name}
                        </span>
                        {!awaitingVotes && candidate.rank === 1 && (
                          <Crown className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                        )}
                        {candidate.rankDelta > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-400 font-mono text-[11px] font-bold">
                            <ArrowUp className="w-3 h-3" />+{candidate.rankDelta}
                          </span>
                        )}
                        {candidate.rankDelta < 0 && (
                          <span className="inline-flex items-center gap-0.5 text-rose-400 font-mono text-[11px] font-bold">
                            <ArrowDown className="w-3 h-3" />{candidate.rankDelta}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] font-semibold text-slate-300 truncate">
                        {candidate.party || "Independent"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-4 shrink-0 font-mono tabular-nums">
                    <span className="text-[20px] font-black text-white">
                      <RollingNumber value={candidate.votes || 0} />
                    </span>
                    <span
                      className="w-15 text-right text-[15px] font-black"
                      style={{ color: awaitingVotes ? "#94A3B8" : bright }}
                    >
                      <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                    </span>
                  </div>
                </div>

                {/* Chunky Vivid Broadcast Bar */}
                <div className="h-4 rounded-[6px] bg-black/35 overflow-hidden">
                  <motion.div
                    animate={{ width: `${barWidth}%` }}
                    transition={{ type: "spring", stiffness: 120, damping: 20 }}
                    className="relative h-full rounded-[6px] overflow-hidden"
                    style={{
                      background: `linear-gradient(90deg, ${base}, ${bright})`,
                    }}
                  >
                    <div className="absolute inset-x-0 top-0 h-[35%] bg-white/25" aria-hidden="true" />
                    {!awaitingVotes && candidate.rank === 1 && (
                      <motion.div
                        aria-hidden="true"
                        animate={{ x: ["-120%", "220%"] }}
                        transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 1.2, ease: "easeInOut" }}
                        className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                      />
                    )}
                  </motion.div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Right: Bold Color-Drenched Spotlight Matchup Card */}
      <div
        className="xl:col-span-4 rounded-[20px] border-2 border-white/20 p-5 sm:p-6 flex flex-col justify-between gap-5 text-white shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)] transition-colors duration-300"
        style={{
          background: `linear-gradient(155deg, ${spotBright} 0%, ${spotColor} 48%, ${spotDeep} 100%)`,
        }}
      >
        {spotlight ? (
          <>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/25">
                <span className="text-[12px] font-extrabold uppercase tracking-[0.08em] text-white/85">
                  In the spotlight
                </span>
                <span className="px-2.5 py-0.5 rounded-[6px] bg-black/25 font-mono text-[12px] font-black tabular-nums">
                  {awaitingVotes ? "READY" : `#${spotlight.rank}`}
                </span>
              </div>

              <div className="flex items-center gap-4">
                <div className="rounded-[16px] p-[3px] bg-white/30 shadow-lg">
                  <CandidateAvatar
                    src={spotlight.photoUrl}
                    name={spotlight.name}
                    size="lg"
                    colorIndex={spotlight.colorIndex ?? 0}
                    className="!w-16 !h-16 !rounded-[13px] !ring-0"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[22px] font-black tracking-[-0.02em] truncate leading-tight">
                    {spotlight.name}
                  </h3>
                  <p className="text-[13.5px] font-bold text-white/85 truncate mt-0.5">
                    {spotlight.party || "Independent"}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-[12px] bg-black/25 border border-white/15">
                  <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/75">Votes</p>
                  <p className="font-mono text-[28px] font-black text-white mt-0.5 tabular-nums leading-none">
                    <RollingNumber value={spotlight.votes || 0} />
                  </p>
                </div>
                <div className="p-3.5 rounded-[12px] bg-black/25 border border-white/15">
                  <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/75">Share</p>
                  <p className="font-mono text-[28px] font-black text-amber-200 mt-0.5 tabular-nums leading-none">
                    <RollingNumber value={spotlight.sharePct || 0} decimals={1} suffix="%" />
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-4 border-t border-white/25">
              <p className="text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-white/80">
                Head-to-head margin
              </p>
              <div className="space-y-1.5">
                {contenders
                  .filter((c) => c.id !== spotlight.id)
                  .slice(0, 5)
                  .map((rival) => {
                    const diff = (spotlight.votes || 0) - (rival.votes || 0);
                    return (
                      <div
                        key={rival.id}
                        className="flex items-center justify-between gap-3 py-1.5 px-2.5 rounded-[8px] bg-black/20 text-[13px]"
                      >
                        <span className="font-semibold text-white truncate">vs {rival.name}</span>
                        <span className="font-mono font-black tabular-nums shrink-0 text-white">
                          {diff > 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          </>
        ) : (
          <p className="text-[14px] font-semibold">Select a candidate to spotlight.</p>
        )}
      </div>
    </div>
  );
};

export default RaceBreakdownView;
