import React from "react";
import { motion } from "framer-motion";
import RollingNumber from "./RollingNumber";

export const TurnoutTracker = ({
  totalVoters = 0,
  votesCast = 0,
  remainingVotes = 0,
  turnoutPct = 0,
  leadSummary = null,
}) => {
  const clamped = Math.min(Math.max(Number(turnoutPct) || 0, 0), 100);

  return (
    <section
      aria-label="Live voter turnout lower third"
      className="rounded-[16px] border border-white/[0.12] bg-[#10162B] px-4 sm:px-6 py-3.5 shadow-[0_-10px_40px_-14px_rgba(0,0,0,0.6)]"
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-8">
        {/* Punchy Color-Keyed Numeric Readouts */}
        <div className="grid grid-cols-3 gap-4 sm:gap-7 shrink-0">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-sky-300">Eligible</p>
            <p className="font-mono text-[22px] sm:text-[24px] font-black text-white leading-tight tabular-nums">
              <RollingNumber value={totalVoters} />
            </p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-emerald-300">Votes cast</p>
            <p className="font-mono text-[22px] sm:text-[24px] font-black text-emerald-400 leading-tight tabular-nums">
              <RollingNumber value={votesCast} />
            </p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-amber-300">Remaining</p>
            <p className="font-mono text-[22px] sm:text-[24px] font-black text-amber-300 leading-tight tabular-nums">
              <RollingNumber value={remainingVotes} />
            </p>
          </div>
        </div>

        {/* Vivid Animated Turnout Meter */}
        <div className="flex-1 min-w-0 space-y-2 lg:border-l lg:border-white/[0.1] lg:pl-8">
          <div className="flex items-baseline justify-between gap-4">
            <div className="min-w-0 flex flex-wrap items-baseline gap-x-2.5">
              <span className="text-[12.5px] font-extrabold uppercase tracking-[0.06em] text-white">
                Turnout
              </span>
              {leadSummary && (
                <span className="text-[12.5px] font-semibold text-amber-300 truncate">
                  {leadSummary.headline}
                  {leadSummary.status === "leading" && leadSummary.detail ? ` · ${leadSummary.detail}` : ""}
                </span>
              )}
            </div>
            <span className="font-mono text-[22px] sm:text-[24px] font-black text-white leading-none tabular-nums shrink-0">
              <RollingNumber value={clamped} decimals={1} suffix="%" />
            </span>
          </div>

          <div className="relative h-3.5 rounded-full bg-black/40 overflow-hidden p-[2px]">
            <motion.div
              animate={{ width: `${clamped}%` }}
              transition={{ type: "spring", stiffness: 110, damping: 20 }}
              className="relative h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-blue-500 overflow-hidden"
            >
              <motion.div
                aria-hidden="true"
                animate={{ x: ["-100%", "220%"] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
                className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/55 to-transparent"
              />
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default TurnoutTracker;
