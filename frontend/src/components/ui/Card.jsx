import React from "react";
import { getCardTone } from "./status";

export const Card = ({
  className = "",
  interactive = false,
  tone = null,
  soft = false,
  children,
  ...props
}) => {
  const palette = tone ? getCardTone(tone) : null;
  const surfaceClasses = palette
    ? `${soft ? palette.surfaceSoft : palette.surface} ${soft ? palette.borderSoft : palette.border} border-[1.5px]`
    : "bg-[var(--sv-surface)] border border-[var(--sv-border)]";
  const hoverClasses = interactive
    ? palette
      ? `transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[var(--sv-shadow-card-hover)] ${palette.hoverBorder}`
      : "transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[var(--sv-shadow-card-hover)] hover:border-[var(--sv-border-strong)]"
    : "";

  return (
    <div
      className={`${surfaceClasses} rounded-[18px] shadow-[var(--sv-shadow-card)] ${hoverClasses} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

export const CardHeader = ({
  className = "",
  title,
  description,
  action,
  icon: Icon,
  tone = null,
  children,
}) => {
  const palette = tone ? getCardTone(tone) : null;
  const dividerClass = palette ? palette.divider : "border-[var(--sv-border)]";
  const hasStructuredProps = title !== undefined || description !== undefined || action !== undefined || Icon;

  return (
    <div className={`px-5 py-4 border-b ${dividerClass} ${className}`}>
      {hasStructuredProps ? (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {Icon && (
              <span
                className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 mt-0.5 ${
                  palette ? palette.iconBox : "bg-[#6552F0] dark:bg-violet-500 text-white"
                }`}
              >
                <Icon className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2
                  className={`text-[15.5px] font-bold leading-snug ${
                    palette ? palette.label : "text-[var(--sv-text)]"
                  }`}
                >
                  {title}
                </h2>
              )}
              {description && (
                <p
                  className={`text-[13px] mt-0.5 leading-snug ${
                    palette ? palette.hint : "text-[var(--sv-text-muted)]"
                  }`}
                >
                  {description}
                </p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      ) : null}
      {children}
    </div>
  );
};

export const CardBody = ({ className = "", children }) => (
  <div className={`p-5 ${className}`}>{children}</div>
);

export const CardFooter = ({ className = "", tone = null, children }) => {
  const palette = tone ? getCardTone(tone) : null;
  const borderClass = palette ? `${palette.divider} bg-transparent` : "border-[var(--sv-border)] bg-[var(--sv-surface-hover)]";
  return (
    <div
      className={`px-5 py-3.5 border-t rounded-b-[18px] ${borderClass} ${className}`}
    >
      {children}
    </div>
  );
};

export default Card;
