import React from "react";
import { Loader2 } from "lucide-react";

const variantStyles = {
  primary:
    "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white border border-transparent shadow-[0_8px_20px_-8px_rgba(79,70,229,0.55)] hover:shadow-[0_12px_26px_-8px_rgba(79,70,229,0.65)]",
  accent:
    "bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white border border-transparent shadow-[0_8px_20px_-8px_rgba(6,182,212,0.55)]",
  dark:
    "bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-500 border border-transparent shadow-[0_8px_20px_-10px_rgba(15,23,42,0.5)]",
  success:
    "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white border border-transparent shadow-[0_8px_20px_-8px_rgba(16,185,129,0.55)]",
  secondary:
    "bg-[var(--sv-surface)] text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-strong)] shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
  ghost:
    "bg-transparent text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)] hover:text-[var(--sv-text)] border border-transparent",
  danger:
    "bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-400 hover:to-red-500 text-white border border-transparent shadow-[0_8px_18px_-8px_rgba(225,29,72,0.45)]",
  dangerGhost:
    "bg-transparent text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] border border-transparent",
};

const sizeStyles = {
  sm: "h-8.5 px-3.5 text-[13px] gap-1.5 rounded-[10px]",
  md: "h-10 px-4.5 text-[13.5px] gap-2 rounded-[12px]",
  lg: "h-12 px-6 text-[14.5px] gap-2.5 rounded-[14px]",
  icon: "h-9 w-9 rounded-[10px] p-0",
};

export const Button = React.forwardRef(
  (
    {
      variant = "primary",
      size = "md",
      loading = false,
      disabled = false,
      className = "",
      type = "button",
      children,
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || loading;
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={`inline-flex items-center justify-center font-semibold whitespace-nowrap shrink-0 transition-all duration-150 ease-out active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none select-none ${
          variantStyles[variant] || variantStyles.primary
        } ${sizeStyles[size] || sizeStyles.md} ${className}`}
        {...props}
      >
        {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";
export default Button;
