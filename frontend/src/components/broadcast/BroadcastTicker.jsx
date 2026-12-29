import React from "react";
import { motion } from "framer-motion";
import { ArrowUp, ArrowDown, Minus } from "lucide-react";
import RollingNumber from "./RollingNumber";
import { CandidateAvatar, getAccentPalette } from "../ui";

const MovementIndicator = ({ delta = 0 }) => {
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-emerald-400 text-[12px] font-extrabold tabular-nums whitespace-nowrap">
        <ArrowUp className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
        +{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-rose-400 text-[12px] font-extrabold tabular-nums whitespace-nowrap">
        <ArrowDown className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center text-slate-500 text-[12px] font-semibold">
      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
    </span>
  );
};

export const BroadcastTicker = ({ contenders = [], maxVotes = 1 }) => {
  const trailing = contenders.slice(3);

  return (
    <aside
      aria-label="Trailing contenders leaderboard"
      className="h-full flex flex-col rounded-[22px] border border-white/10 bg-slate-950/70 backdrop-blur-xl overflow-hidden shadow-[0_18px_50px_-16px_rgba(0,0,0,0.75)]"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="text-[13.5px] font-extrabold uppercase tracking-[0.08em] text-white">
            Field Standings
          </h2>
          <p className="text-[11.5px] text-slate-400 mt-0.5">Ranks 4th &amp; beyond</p>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/10 text-[11px] font-bold text-cyan-300 tabular-nums">
          {trailing.length} active
        </span>
      </div>

      {trailing.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6 text-center text-[13px] text-slate-400">
          All contenders are currently displayed on the main podium.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {trailing.map((candidate) => {
            const palette = getAccentPalette(candidate.colorIndex ?? candidate.rank);
            const barWidth = Math.max(((candidate.votes || 0) / Math.max(maxVotes, 1)) * 100, 4);

            return (
              <motion.div
                key={candidate.id}
                layout
                transition={{
                  layout: { type: "spring", stiffness: 220, damping: 26 },
                }}
                className="p-3 rounded-[14px] border border-white/8 bg-white/[0.03] hover:bg-white/[0.06] transition-colors space-y-2"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-white/10 text-slate-200 text-[11.5px] font-extrabold flex items-center justify-center tabular-nums shrink-0">
                      {candidate.rank}
                    </span>
                    <CandidateAvatar
                      src={candidate.photoUrl}
                      name={candidate.name}
                      size="sm"
                      colorIndex={candidate.colorIndex ?? candidate.rank}
                      className="!w-8 !h-8 !text-[11px] !ring-white/15"
                    />
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold text-white truncate leading-tight">
                        {candidate.name}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {candidate.party || "Independent"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <MovementIndicator delta={candidate.rankDelta} />
                    <div className="text-right tabular-nums leading-tight">
                      <p className="text-[14px] font-extrabold text-white">
                        <RollingNumber value={candidate.votes || 0} />
                      </p>
                      <p className="text-[11px] font-bold text-cyan-300">
                        <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                      </p>
                    </div>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <motion.div
                    animate={{ width: `${barWidth}%` }}
                    transition={{ type: "spring", stiffness: 130, damping: 22 }}
                    className={`h-full rounded-full bg-gradient-to-r ${palette.bar}`}
                  />
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </aside>
  );
};

export default BroadcastTicker;
