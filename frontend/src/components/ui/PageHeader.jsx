import React from "react";
import { getCardTone } from "./status";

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
  <div aria-hidden="true" className={`sv-skeleton rounded-[16px] ${className}`} />
);

export const EmptyState = ({
  icon: Icon,
  title,
  description,
  action,
  tone = "indigo",
  className = "",
}) => {
  const palette = getCardTone(tone);

  return (
    <div
      className={`flex flex-col items-center justify-center text-center py-14 px-6 border-[1.5px] rounded-[18px] shadow-[var(--sv-shadow-card)] ${palette.surfaceSoft} ${palette.borderSoft} ${className}`}
    >
      {Icon && (
        <div
          className={`w-13 h-13 rounded-[14px] flex items-center justify-center mb-4 ${palette.iconBox}`}
        >
          <Icon className="w-6 h-6" aria-hidden="true" />
        </div>
      )}
      <h3 className={`text-[17px] font-bold ${palette.label}`}>{title}</h3>
      {description && (
        <p className={`text-[14px] mt-1.5 max-w-sm leading-relaxed ${palette.hint}`}>
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
};

export default PageHeader;
