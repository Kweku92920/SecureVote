import React from "react";
import { motion } from "framer-motion";
import { Users, CheckCircle2, Clock, Activity } from "lucide-react";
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
      icon: Users,
      accent: "text-indigo-300",
      iconBg: "bg-indigo-500/20 text-indigo-300",
    },
    {
      label: "Votes Cast",
      value: votesCast,
      icon: CheckCircle2,
      accent: "text-emerald-300",
      iconBg: "bg-emerald-500/20 text-emerald-300",
    },
    {
      label: "Remaining",
      value: remainingVotes,
      icon: Clock,
      accent: "text-amber-300",
      iconBg: "bg-amber-500/20 text-amber-300",
    },
  ];

  return (
    <section
      aria-label="Live voter turnout tracker"
      className="rounded-[20px] border border-white/12 bg-slate-950/80 backdrop-blur-xl px-4 sm:px-6 py-3.5 shadow-[0_-10px_40px_-14px_rgba(0,0,0,0.8)]"
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-7">
        {/* 3 Numeric Rollers */}
        <div className="grid grid-cols-3 gap-2 sm:gap-6 shrink-0">
          {metrics.map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <span
                  className={`hidden sm:flex w-8 h-8 rounded-[10px] items-center justify-center shrink-0 ${m.iconBg}`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-[0.06em] sm:tracking-[0.08em] text-slate-400 truncate">
                    {m.label}
                  </p>
                  <p className={`text-[15px] sm:text-[22px] font-black leading-tight truncate ${m.accent}`}>
                    <RollingNumber value={m.value} />
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Turnout Pulsing Animated Progress Bar */}
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-[0.08em] text-cyan-300">
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              Live Voter Turnout
            </span>
            <span className="text-[18px] sm:text-[22px] font-black text-white leading-none">
              <RollingNumber value={clamped} decimals={1} suffix="%" />
            </span>
          </div>

          <div className="relative h-3.5 rounded-full bg-white/10 overflow-hidden p-[2px]">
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
