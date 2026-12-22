import React from "react";

export const Card = ({ className = "", interactive = false, children, ...props }) => (
  <div
    className={`bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[var(--sv-radius-lg)] shadow-[var(--sv-shadow-card)] ${
      interactive
        ? "transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[var(--sv-shadow-card-hover)] hover:border-[var(--sv-border-strong)]"
        : ""
    } ${className}`}
    {...props}
  >
    {children}
  </div>
);

export const CardHeader = ({ className = "", children }) => (
  <div className={`px-5 py-4 border-b border-[var(--sv-border)] ${className}`}>{children}</div>
);

export const CardBody = ({ className = "", children }) => (
  <div className={`p-5 ${className}`}>{children}</div>
);

export const CardFooter = ({ className = "", children }) => (
  <div
    className={`px-5 py-3.5 border-t border-[var(--sv-border)] bg-[var(--sv-surface-hover)] rounded-b-[var(--sv-radius-lg)] ${className}`}
  >
    {children}
  </div>
);

export default Card;
