import React from "react";

const toneStyles = {
  neutral:
    "bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-slate-700",
  success:
    "bg-[var(--sv-success-soft)] text-[var(--sv-success-text)] border-[var(--sv-success-border)]",
  warning:
    "bg-[var(--sv-warning-soft)] text-[var(--sv-warning-text)] border-[var(--sv-warning-border)]",
  danger:
    "bg-[var(--sv-danger-soft)] text-[var(--sv-danger-text)] border-[var(--sv-danger-border)]",
  accent:
    "bg-[var(--sv-accent-soft)] text-[var(--sv-accent)] border-[var(--sv-accent-border)]",
  cyan:
    "bg-[var(--sv-cyan-soft)] text-[var(--sv-cyan-text)] border-[var(--sv-cyan-border)]",
  violet:
    "bg-[var(--sv-violet-soft)] text-[var(--sv-violet-text)] border-[var(--sv-violet-border)]",
  live:
    "bg-[var(--sv-cyan-soft)] text-[var(--sv-cyan-text)] border-[var(--sv-cyan-border)] font-semibold",
};

export const Badge = ({ tone = "neutral", className = "", children }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[12px] font-semibold leading-tight border rounded-full whitespace-nowrap shrink-0 ${
      toneStyles[tone] || toneStyles.neutral
    } ${className}`}
  >
    {children}
  </span>
);

export default Badge;
