import React from "react";

const toneMap = {
  neutral: {
    iconBg: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300",
    value: "text-[var(--sv-text)]",
    bar: "from-slate-400 to-slate-500",
  },
  indigo: {
    iconBg: "bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300",
    value: "text-indigo-700 dark:text-indigo-300",
    bar: "from-indigo-500 to-violet-600",
  },
  cyan: {
    iconBg: "bg-cyan-100 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-300",
    value: "text-cyan-700 dark:text-cyan-300",
    bar: "from-cyan-500 to-blue-500",
  },
  success: {
    iconBg: "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300",
    value: "text-emerald-700 dark:text-emerald-300",
    bar: "from-emerald-400 to-teal-500",
  },
  warning: {
    iconBg: "bg-orange-100 dark:bg-orange-500/20 text-orange-600 dark:text-orange-300",
    value: "text-orange-600 dark:text-orange-300",
    bar: "from-amber-400 to-orange-500",
  },
  danger: {
    iconBg: "bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300",
    value: "text-rose-600 dark:text-rose-300",
    bar: "from-rose-500 to-pink-600",
  },
  violet: {
    iconBg: "bg-violet-100 dark:bg-violet-500/20 text-violet-600 dark:text-violet-300",
    value: "text-violet-700 dark:text-violet-300",
    bar: "from-violet-500 to-fuchsia-500",
  },
};

const StatCard = ({ title, value, label, hint, trend, tone = "indigo", icon: Icon }) => {
  const styles = toneMap[tone] || toneMap.indigo;

  return (
    <div
      aria-label={title || label}
      className="relative overflow-hidden bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[18px] shadow-[var(--sv-shadow-card)] hover:shadow-[var(--sv-shadow-card-hover)] hover:-translate-y-0.5 transition-all duration-200 flex flex-col text-left"
    >
      <div className={`h-1 w-full bg-gradient-to-r ${styles.bar}`} aria-hidden="true" />
      <div className="p-5 flex flex-col justify-between gap-3 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[13px] font-semibold text-[var(--sv-text-muted)]">
            {label || title}
          </p>
          {Icon && (
            <span
              className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${styles.iconBg}`}
            >
              <Icon className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <p className={`text-[30px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${styles.value}`}>
            {value}
          </p>
          {trend && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--sv-surface-subtle)] text-[11.5px] font-bold text-[var(--sv-text-secondary)] tabular-nums whitespace-nowrap">
              {trend}
            </span>
          )}
        </div>

        {hint && <p className="text-[12.5px] text-[var(--sv-text-muted)] leading-snug">{hint}</p>}
      </div>
    </div>
  );
};

export default StatCard;
