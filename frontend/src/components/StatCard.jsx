import React from "react";
import { getCardTone } from "./ui/status";

const StatCard = ({ title, value, label, hint, trend, tone = "indigo", icon: Icon }) => {
  const styles = getCardTone(tone);

  return (
    <div
      aria-label={title || label}
      className={`rounded-[18px] border-[1.5px] p-5 flex flex-col justify-between gap-6 text-left shadow-[var(--sv-shadow-card)] hover:shadow-[var(--sv-shadow-card-hover)] hover:-translate-y-0.5 transition-all duration-200 ease-out ${styles.surface} ${styles.border} ${styles.hoverBorder}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {Icon && (
          <span
            className={`w-9.5 h-9.5 rounded-[11px] flex items-center justify-center shrink-0 ${styles.iconBox}`}
          >
            <Icon className="w-4.5 h-4.5" strokeWidth={2.2} aria-hidden="true" />
          </span>
        )}
        <p className={`text-[13.5px] font-semibold leading-snug truncate ${styles.label}`}>
          {label || title}
        </p>
      </div>

      <div className="space-y-1.5 min-w-0">
        <div className="flex items-baseline justify-between gap-2 min-w-0">
          <p className={`text-[30px] sm:text-[32px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${styles.value}`}>
            {value}
          </p>
          {trend && (
            <span className={`px-2 py-0.5 rounded-[8px] text-[11.5px] font-bold tabular-nums whitespace-nowrap border ${styles.borderSoft} ${styles.accentText} bg-white/60 dark:bg-black/20`}>
              {trend}
            </span>
          )}
        </div>

        {hint && (
          <p className={`text-[13px] font-medium leading-snug truncate ${styles.hint}`} title={typeof hint === "string" ? hint : undefined}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
};

export default StatCard;
