import React from "react";
import { motion } from "framer-motion";
import { UserCheck, Vote, Hourglass, Gauge } from "lucide-react";
import RollingNumber from "./RollingNumber";

export const TurnoutTracker = ({
  totalVoters = 0,
  votesCast = 0,
  remainingVotes = 0,
  turnoutPct = 0,
}) => {
  const clamped = Math.min(Math.max(Number(turnoutPct) || 0, 0), 100);

  const metrics = [
    {
      label: "Eligible Voters",
      value: totalVoters,
      icon: UserCheck,
      valueColor: "text-indigo-200",
      labelColor: "text-indigo-100",
      iconBox: "bg-indigo-500/25 border-indigo-400/50 text-indigo-200",
    },
    {
      label: "Votes Cast",
      value: votesCast,
      icon: Vote,
      valueColor: "text-emerald-200",
      labelColor: "text-emerald-100",
      iconBox: "bg-emerald-500/25 border-emerald-400/50 text-emerald-200",
    },
    {
      label: "Remaining",
      value: remainingVotes,
      icon: Hourglass,
      valueColor: "text-amber-200",
      labelColor: "text-amber-100",
      iconBox: "bg-amber-500/25 border-amber-400/50 text-amber-200",
    },
  ];

  return (
    <section
      aria-label="Live voter turnout tracker"
      className="font-sans rounded-[22px] border border-white/20 bg-slate-950/90 backdrop-blur-xl px-4 sm:px-6 py-4 shadow-[0_-10px_40px_-14px_rgba(0,0,0,0.85)]"
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-8">
        {/* 3 High-Visibility Numeric Rollers */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 shrink-0">
          {metrics.map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex w-10 h-10 sm:w-11 sm:h-11 rounded-[12px] border items-center justify-center shrink-0 ${m.iconBox}`}
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p
                    className={`text-[12px] sm:text-[13px] font-extrabold uppercase tracking-[0.07em] leading-tight whitespace-nowrap ${m.labelColor}`}
                  >
                    {m.label}
                  </p>
                  <p
                    className={`text-[22px] sm:text-[26px] font-extrabold leading-tight tracking-[-0.02em] ${m.valueColor}`}
                  >
                    <RollingNumber value={m.value} />
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Turnout Animated Progress Bar */}
        <div className="flex-1 min-w-0 space-y-2 lg:border-l lg:border-white/15 lg:pl-7">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2.5 text-[12.5px] sm:text-[14px] font-extrabold uppercase tracking-[0.07em] text-cyan-100">
              <span className="w-8 h-8 rounded-[10px] border border-cyan-400/50 bg-cyan-500/25 text-cyan-200 flex items-center justify-center shrink-0">
                <Gauge className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
              Live Voter Turnout
            </span>
            <span className="text-[22px] sm:text-[28px] font-extrabold text-white leading-none tracking-[-0.02em]">
              <RollingNumber value={clamped} decimals={1} suffix="%" />
            </span>
          </div>

          <div className="relative h-4 rounded-full bg-white/15 overflow-hidden p-[2px]">
            <motion.div
              animate={{ width: `${clamped}%` }}
              transition={{ type: "spring", stiffness: 100, damping: 20 }}
              className="relative h-full rounded-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400 overflow-hidden"
            >
              {/* Luminous broadcast sweep shimmer */}
              <motion.div
                aria-hidden="true"
                animate={{ x: ["-100%", "200%"] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: "linear" }}
                className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent"
              />
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default TurnoutTracker;
