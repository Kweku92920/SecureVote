import React from "react";

const controlBase =
  "w-full bg-[var(--sv-surface)] border border-[var(--sv-border-strong)] text-[var(--sv-text)] placeholder:text-[var(--sv-text-muted)] text-[14px] rounded-[12px] transition-all duration-150 focus:outline-none focus:border-[var(--sv-indigo)] focus:ring-4 focus:ring-indigo-500/15 disabled:opacity-60 disabled:bg-[var(--sv-surface-subtle)]";

export const Label = ({ htmlFor, className = "", children }) => (
  <label
    htmlFor={htmlFor}
    className={`block text-[13px] font-semibold text-[var(--sv-text)] mb-1.5 ${className}`}
  >
    {children}
  </label>
);

export const FieldError = ({ className = "mt-1.5", children }) => {
  if (!children) return null;
  return (
    <p role="alert" className={`${className} text-[12.5px] font-semibold text-[var(--sv-danger-text)]`}>
      {children}
    </p>
  );
};

export const Input = React.forwardRef(({ className = "", invalid = false, ...props }, ref) => (
  <input
    ref={ref}
    aria-invalid={invalid || undefined}
    className={`${controlBase} h-10.5 px-3.5 ${
      invalid ? "border-[var(--sv-danger)] focus:border-[var(--sv-danger)] focus:ring-rose-500/15" : ""
    } ${className}`}
    {...props}
  />
));
Input.displayName = "Input";

export const Textarea = React.forwardRef(({ className = "", invalid = false, ...props }, ref) => (
  <textarea
    ref={ref}
    aria-invalid={invalid || undefined}
    className={`${controlBase} px-3.5 py-2.5 resize-y ${
      invalid ? "border-[var(--sv-danger)] focus:border-[var(--sv-danger)] focus:ring-rose-500/15" : ""
    } ${className}`}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const Select = React.forwardRef(({ className = "", invalid = false, children, ...props }, ref) => (
  <select
    ref={ref}
    aria-invalid={invalid || undefined}
    className={`${controlBase} h-10.5 px-3.5 pr-8 ${
      invalid ? "border-[var(--sv-danger)] focus:border-[var(--sv-danger)] focus:ring-rose-500/15" : ""
    } ${className}`}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";
