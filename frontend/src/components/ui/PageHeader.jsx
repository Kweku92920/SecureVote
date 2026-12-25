import React from "react";

export const PageHeader = ({ title, description, badge, actions, className = "" }) => (
  <div className={`flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 ${className}`}>
    <div className="min-w-0 space-y-1.5">
      {badge && <div className="mb-1">{badge}</div>}
      <h1 className="text-[24px] sm:text-[28px] font-extrabold text-[var(--sv-text)] leading-tight tracking-[-0.03em]">
        {title}
      </h1>
      {description && (
        <p className="text-[14px] sm:text-[14.5px] text-[var(--sv-text-secondary)] leading-relaxed max-w-2xl">
          {description}
        </p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto sm:shrink-0">{actions}</div>}
  </div>
);

export const Skeleton = ({ className = "" }) => (
  <div aria-hidden="true" className={`sv-skeleton rounded-[14px] ${className}`} />
);

export const EmptyState = ({
  icon: Icon,
  title,
  description,
  action,
  tone = "indigo",
  className = "",
}) => {
  const iconTone =
    tone === "cyan"
      ? "bg-cyan-50 dark:bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-200 dark:border-cyan-500/30"
      : tone === "emerald"
        ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30"
        : "bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30";

  return (
    <div
      className={`flex flex-col items-center justify-center text-center py-14 px-6 bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[20px] shadow-[var(--sv-shadow-card)] ${className}`}
    >
      {Icon && (
        <div
          className={`w-14 h-14 rounded-[18px] border flex items-center justify-center mb-4 ${iconTone}`}
        >
          <Icon className="w-7 h-7" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-[17px] font-bold text-[var(--sv-text)]">{title}</h3>
      {description && (
        <p className="text-[14px] text-[var(--sv-text-muted)] mt-1.5 max-w-sm leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
};

export default PageHeader;
