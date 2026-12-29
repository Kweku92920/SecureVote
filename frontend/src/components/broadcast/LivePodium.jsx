import React from "react";
import { motion } from "framer-motion";
import { Crown, TrendingUp, TrendingDown, Minus } from "lucide-react";
import RollingNumber from "./RollingNumber";
import { CandidateAvatar } from "../ui";

const RANK_VISUALS = {
  1: {
    orderClass: "order-2",
    medalLabel: "1ST",
    pillarGradient: "from-amber-400 via-yellow-500 to-orange-500",
    ringClass: "ring-amber-400/80 shadow-[0_0_40px_-4px_rgba(245,158,11,0.7)]",
    glowClass: "from-amber-400/30 via-emerald-400/15 to-transparent",
    cardBorder: "border-amber-400/60 bg-gradient-to-b from-amber-500/15 via-slate-900/90 to-slate-950/95",
    badgeClass: "bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950",
  },
  2: {
    orderClass: "order-1",
    medalLabel: "2ND",
    pillarGradient: "from-cyan-400 via-sky-500 to-indigo-500",
    ringClass: "ring-cyan-400/70 shadow-[0_0_28px_-6px_rgba(6,182,212,0.55)]",
    glowClass: "from-cyan-400/20 via-indigo-400/10 to-transparent",
    cardBorder: "border-cyan-400/40 bg-gradient-to-b from-cyan-500/12 via-slate-900/90 to-slate-950/95",
    badgeClass: "bg-gradient-to-r from-cyan-400 to-sky-500 text-slate-950",
  },
  3: {
    orderClass: "order-3",
    medalLabel: "3RD",
    pillarGradient: "from-violet-400 via-purple-500 to-fuchsia-500",
    ringClass: "ring-violet-400/70 shadow-[0_0_28px_-6px_rgba(139,92,246,0.55)]",
    glowClass: "from-violet-400/20 via-fuchsia-400/10 to-transparent",
    cardBorder: "border-violet-400/40 bg-gradient-to-b from-violet-500/12 via-slate-900/90 to-slate-950/95",
    badgeClass: "bg-gradient-to-r from-violet-400 to-fuchsia-500 text-white",
  },
};

const DeltaBadge = ({ delta = 0 }) => {
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold tabular-nums">
        <TrendingUp className="w-3 h-3" aria-hidden="true" />+{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[11px] font-bold tabular-nums">
        <TrendingDown className="w-3 h-3" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-white/5 text-slate-400 text-[11px] font-semibold">
      <Minus className="w-3 h-3" aria-hidden="true" />
    </span>
  );
};

export const LivePodium = ({ contenders = [], celebrateKey = 0 }) => {
  const topThree = contenders.slice(0, 3);
  const maxVotes = Math.max(...topThree.map((c) => c.votes || 0), 1);
  const minVotes = Math.min(...topThree.map((c) => c.votes || 0), 0);

  return (
    <div className="w-full h-full flex items-end justify-center gap-2 sm:gap-5 lg:gap-7 px-1 sm:px-4 pt-10 sm:pt-12 pb-1">
      {topThree.map((candidate) => {
        const rank = Math.min(Math.max(candidate.rank || 1, 1), 3);
        const visual = RANK_VISUALS[rank];
        const isFirst = rank === 1;

        const spread = Math.max(maxVotes - minVotes, maxVotes * 0.25, 1);
        const normalized = ((candidate.votes || 0) - minVotes) / spread;
        const dynamicHeightPct = Math.round(
          isFirst
            ? Math.max(84, Math.min(100, 86 + normalized * 14))
            : rank === 2
              ? Math.max(58, Math.min(82, 58 + normalized * 24))
              : Math.max(40, Math.min(64, 40 + normalized * 24))
        );

        return (
          <motion.div
            key={candidate.id}
            layout
            transition={{
              layout: { type: "spring", stiffness: 190, damping: 24, mass: 0.9 },
            }}
            className={`relative flex-1 min-w-0 max-w-[290px] h-full flex flex-col justify-end ${visual.orderClass}`}
          >
            {/* Ambient Spotlight Halo for #1 */}
            {isFirst && (
              <motion.div
                key={`halo-${celebrateKey}-${candidate.id}`}
                initial={{ opacity: 0.4, scale: 0.92 }}
                animate={{ opacity: [0.55, 0.95, 0.55], scale: [0.98, 1.06, 0.98] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 bottom-0 h-[85%] rounded-full bg-gradient-to-t ${visual.glowClass} blur-2xl -z-10`}
              />
            )}

            {/* Contender Card Floating Above Pillar */}
            <motion.div
              layout="position"
              className="flex flex-col items-center text-center mb-3 sm:mb-4 relative z-10"
            >
              {isFirst && (
                <motion.div
                  initial={{ y: -6, scale: 0.8 }}
                  animate={{ y: [0, -4, 0], scale: 1 }}
                  transition={{ y: { duration: 2.4, repeat: Infinity, ease: "easeInOut" } }}
                  className="mb-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 text-[10.5px] font-extrabold tracking-wider uppercase shadow-[0_0_20px_rgba(245,158,11,0.7)]"
                >
                  <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                  Leader
                </motion.div>
              )}

              <div className="relative mb-2">
                <div className={`rounded-[20px] p-1 ring-2 ${visual.ringClass}`}>
                  <CandidateAvatar
                    src={candidate.photoUrl}
                    name={candidate.name}
                    size={isFirst ? "lg" : "md"}
                    colorIndex={candidate.colorIndex ?? rank - 1}
                    className={
                      isFirst
                        ? "!w-12 !h-12 sm:!w-20 sm:!h-20 !text-[18px] sm:!text-[22px]"
                        : "!w-10 !h-10 sm:!w-16 sm:!h-16 !text-[15px] sm:!text-[18px]"
                    }
                  />
                </div>
                <span
                  className={`absolute -bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[10px] font-extrabold tracking-wider ${visual.badgeClass} shadow-md`}
                >
                  {visual.medalLabel}
                </span>
              </div>

              <div className="mt-2 space-y-0.5 max-w-full px-0.5 sm:px-1">
                <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
                  <h2
                    className={`font-extrabold text-white tracking-tight truncate max-w-full ${
                      isFirst ? "text-[13px] sm:text-[21px]" : "text-[12px] sm:text-[17px]"
                    }`}
                  >
                    {candidate.name}
                  </h2>
                  <DeltaBadge delta={candidate.rankDelta} />
                </div>
                <p className="text-[10px] sm:text-[12.5px] font-semibold text-slate-300/85 truncate">
                  {candidate.party || "Independent"}
                </p>
              </div>
            </motion.div>

            {/* Dynamic Height Animated Pillar */}
            <motion.div
              animate={{ height: `${dynamicHeightPct}%` }}
              transition={{ type: "spring", stiffness: 120, damping: 20, mass: 1 }}
              className={`relative w-full min-h-[104px] sm:min-h-[118px] max-h-[260px] sm:max-h-[360px] rounded-t-[18px] sm:rounded-t-[24px] border border-b-0 overflow-hidden backdrop-blur-md flex flex-col justify-between p-2 sm:p-5 ${visual.cardBorder}`}
            >
              {/* Luminous Top Cap */}
              <div
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-2 bg-gradient-to-r ${visual.pillarGradient} shadow-[0_0_24px_rgba(255,255,255,0.4)]`}
              />

              {/* Subtle Vertical Shine */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-white/[0.06] to-transparent"
              />

              <div className="relative z-10 text-center space-y-0.5 sm:space-y-1 pt-2">
                <p
                  className={`font-extrabold tracking-tight text-white leading-none ${
                    isFirst ? "text-[20px] sm:text-[38px] lg:text-[44px]" : "text-[17px] sm:text-[30px] lg:text-[34px]"
                  }`}
                >
                  <RollingNumber value={candidate.votes || 0} />
                </p>
                <p className="text-[10.5px] sm:text-[13px] font-extrabold uppercase tracking-[0.1em] sm:tracking-[0.12em] text-slate-200">
                  votes
                </p>
              </div>

              <div className="relative z-10 text-center pb-1">
                <div
                  className={`inline-flex items-center px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-white/10 border border-white/15 font-extrabold tabular-nums ${
                    isFirst ? "text-[12px] sm:text-[22px] text-amber-300" : "text-[11px] sm:text-[18px] text-cyan-200"
                  }`}
                >
                  <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                </div>
              </div>
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
};

export default LivePodium;
