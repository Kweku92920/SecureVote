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
      valueColor: "text-slate-900 dark:text-indigo-200",
      labelColor: "text-slate-500 dark:text-indigo-200/75",
      iconBox:
        "bg-indigo-50 border-indigo-200 text-indigo-600 dark:bg-indigo-500/20 dark:border-indigo-400/40 dark:text-indigo-200",
    },
    {
      label: "Ballots Cast",
      value: votesCast,
      icon: Vote,
      valueColor: "text-slate-900 dark:text-emerald-200",
      labelColor: "text-slate-500 dark:text-emerald-200/75",
      iconBox:
        "bg-emerald-50 border-emerald-200 text-emerald-600 dark:bg-emerald-500/20 dark:border-emerald-400/40 dark:text-emerald-200",
    },
    {
      label: "Remaining",
      value: remainingVotes,
      icon: Hourglass,
      valueColor: "text-slate-900 dark:text-amber-200",
      labelColor: "text-slate-500 dark:text-amber-200/75",
      iconBox:
        "bg-amber-50 border-amber-200 text-amber-600 dark:bg-amber-500/20 dark:border-amber-400/40 dark:text-amber-200",
    },
  ];

  return (
    <section
      aria-label="Live voter turnout tracker"
      className="font-sans rounded-[18px] border border-slate-200/90 dark:border-white/12 bg-white/90 dark:bg-[#0b1021]/90 backdrop-blur-xl px-3.5 sm:px-5 lg:px-6 py-3 shadow-[0_10px_30px_-16px_rgba(15,23,42,0.14)] dark:shadow-[0_-8px_34px_-14px_rgba(0,0,0,0.75)]"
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
                  className={`hidden md:flex w-9 h-9 rounded-xl border items-center justify-center shrink-0 ${m.iconBox}`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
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
