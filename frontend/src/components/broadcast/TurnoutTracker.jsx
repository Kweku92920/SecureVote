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
      valueColor: "text-[#3F29B5] dark:text-violet-200",
      labelColor: "text-[#3B268F] dark:text-violet-300/85",
      iconBox: "bg-[#6552F0] dark:bg-violet-500 text-white shadow-[0_6px_14px_-6px_rgba(101,82,240,0.5)]",
    },
    {
      label: "Ballots Cast",
      value: votesCast,
      icon: Vote,
      valueColor: "text-[#057A55] dark:text-emerald-200",
      labelColor: "text-[#0B4F39] dark:text-emerald-300/85",
      iconBox: "bg-[#0F9367] dark:bg-emerald-500 text-white shadow-[0_6px_14px_-6px_rgba(15,147,103,0.5)]",
    },
    {
      label: "Remaining",
      value: remainingVotes,
      icon: Hourglass,
      valueColor: "text-[#C24A06] dark:text-orange-200",
      labelColor: "text-[#7A3006] dark:text-orange-300/85",
      iconBox: "bg-[#E25E10] dark:bg-orange-500 text-white shadow-[0_6px_14px_-6px_rgba(226,94,16,0.5)]",
    },
  ];

  return (
    <section
      aria-label="Live voter turnout tracker"
      className="font-sans rounded-[18px] border-[1.5px] border-[#0D7EC1]/50 dark:border-sky-400/35 bg-[#F2F9FF]/95 dark:bg-[#0b1021]/92 backdrop-blur-xl px-3.5 sm:px-5 lg:px-6 py-3 shadow-[var(--sv-shadow-card)]"
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 sm:gap-4 lg:gap-7">
        <div className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-1.5 min-[400px]:gap-2.5 sm:gap-5 lg:gap-6 shrink-0">
          {metrics.map((m) => {
            const Icon = m.icon;
            return (
              <div
                key={m.label}
                className="flex items-center justify-between min-[400px]:justify-start gap-2 sm:gap-2.5 min-w-0"
              >
                <span
                  className={`hidden md:flex w-9 h-9 rounded-[11px] items-center justify-center shrink-0 ${m.iconBox}`}
                >
                  <Icon className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
                </span>
                <div className="w-full min-[400px]:w-auto flex items-baseline justify-between min-[400px]:block min-w-0 gap-2">
                  <p
                    className={`text-[10.5px] sm:text-[11px] font-bold uppercase tracking-[0.06em] sm:tracking-[0.08em] leading-tight whitespace-nowrap ${m.labelColor}`}
                  >
                    {m.label}
                  </p>
                  <p
                    className={`text-[16px] min-[400px]:text-[17px] sm:text-[21px] lg:text-[24px] font-bold leading-tight tracking-[-0.025em] tabular-nums ${m.valueColor}`}
                  >
                    <RollingNumber value={m.value} />
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5 lg:border-l lg:border-slate-200 dark:lg:border-white/12 lg:pl-6">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 sm:gap-2 text-[10.5px] sm:text-[12px] font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-200">
              <Gauge className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-600 dark:text-cyan-400" aria-hidden="true" />
              Voter Turnout
            </span>
            <span className="text-[18px] sm:text-[22px] lg:text-[24px] font-bold text-slate-950 dark:text-white leading-none tracking-[-0.025em] tabular-nums">
              <RollingNumber value={clamped} decimals={1} suffix="%" />
            </span>
          </div>

          <div className="relative h-2.5 rounded-full bg-slate-200/85 dark:bg-white/12 overflow-hidden">
            <motion.div
              initial={false}
              animate={{ width: `${clamped}%` }}
              transition={{ type: "spring", stiffness: 110, damping: 22 }}
              className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-sky-500 to-emerald-500 dark:from-cyan-400 dark:via-indigo-500 dark:to-emerald-400"
            />
          </div>
        </div>
      </div>
    </section>
  );
};

export default TurnoutTracker;
