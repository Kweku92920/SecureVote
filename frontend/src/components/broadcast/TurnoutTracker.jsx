import React from "react";
import { motion } from "framer-motion";
import { Gauge, Hourglass, UserCheck, Vote } from "lucide-react";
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
      valueColor: "text-white",
      labelColor: "text-sky-200",
      iconBox: "bg-sky-500/20 border-sky-400/45 text-sky-200",
    },
    {
      label: "Votes Cast",
      value: votesCast,
      icon: Vote,
      valueColor: "text-emerald-200",
      labelColor: "text-emerald-200",
      iconBox: "bg-emerald-500/20 border-emerald-400/45 text-emerald-200",
    },
    {
      label: "Remaining",
      value: remainingVotes,
      icon: Hourglass,
      valueColor: "text-[#f7df91]",
      labelColor: "text-[#f0cc69]",
      iconBox: "bg-[#e6be5a]/18 border-[#e6be5a]/45 text-[#f0cc69]",
    },
  ];

  return (
    <section
      aria-label="Live voter turnout tracker"
      className="font-sans rounded-[16px] border border-white/18 bg-[#091628]/92 backdrop-blur-xl px-4 sm:px-6 py-3.5 shadow-[0_-10px_40px_-14px_rgba(0,0,0,0.85)]"
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-8">
        {/* 3 High-Visibility Numeric Rollers */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 shrink-0">
          {metrics.map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex w-10 h-10 sm:w-11 sm:h-11 rounded-[10px] border items-center justify-center shrink-0 ${m.iconBox}`}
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
                    className={`text-[22px] sm:text-[26px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums ${m.valueColor}`}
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
            <span className="inline-flex items-center gap-2.5 text-[12.5px] sm:text-[14px] font-extrabold uppercase tracking-[0.07em] text-slate-100">
              <span className="w-8 h-8 rounded-[8px] border border-[#e6be5a]/45 bg-[#e6be5a]/18 text-[#f2d06b] flex items-center justify-center shrink-0">
                <Gauge className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
              Live Voter Turnout
            </span>
            <span className="text-[22px] sm:text-[28px] font-extrabold text-white leading-none tracking-[-0.02em] tabular-nums">
              <RollingNumber value={clamped} decimals={1} suffix="%" />
            </span>
          </div>

          <div className="relative h-3.5 rounded-[5px] bg-[#050d1a] border border-white/15 overflow-hidden p-[2px]">
            <motion.div
              animate={{ width: `${clamped}%` }}
              transition={{ type: "spring", stiffness: 100, damping: 20 }}
              className="relative h-full rounded-[3px] bg-gradient-to-r from-[#b58420] via-[#e8c15d] to-emerald-400 overflow-hidden"
            >
              {/* Luminous broadcast sweep shimmer */}
              <motion.div
                aria-hidden="true"
                animate={{ x: ["-100%", "200%"] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: "linear" }}
                className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
              />
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default TurnoutTracker;
