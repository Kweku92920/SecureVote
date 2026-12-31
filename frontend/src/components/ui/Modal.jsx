import React, { useEffect } from "react";
import { X } from "lucide-react";

const maxWidthBySize = {
  sm: "max-w-[420px]",
  md: "max-w-[540px]",
  lg: "max-w-[700px]",
  xl: "max-w-[940px]",
};

export const Modal = ({
  open,
  onClose,
  title,
  description,
  size = "md",
  children,
  footer,
  closeLabel = "Close dialog",
  zIndex = "z-50",
}) => {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndex} flex items-center justify-center p-3 sm:p-4 bg-indigo-950/45 backdrop-blur-[4px] sv-animate-fade`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? "sv-modal-title" : undefined}
    >
      <div
        className={`w-full ${maxWidthBySize[size] || maxWidthBySize.md} max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[20px] overflow-hidden sv-animate-modal`}
        style={{ boxShadow: "var(--sv-shadow-float)" }}
      >
        {(title || onClose) && (
          <div className="px-4 sm:px-6 py-4 sm:py-4.5 border-b border-[var(--sv-border)] flex items-start justify-between gap-3 sm:gap-4 shrink-0">
            <div className="min-w-0">
              {title && (
                <h2 id="sv-modal-title" className="text-[18px] font-bold text-[var(--sv-text)] leading-snug">
                  {title}
                </h2>
              )}
              {description && (
                <p className="text-[13.5px] text-[var(--sv-text-muted)] mt-1 leading-relaxed">
                  {description}
                </p>
              )}
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="h-8 w-8 -mr-1.5 -mt-0.5 inline-flex items-center justify-center rounded-[10px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        <div className="px-4 sm:px-6 py-4 sm:py-5 overflow-y-auto flex-1 min-h-0">{children}</div>

        {footer && (
          <div className="px-4 sm:px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-4 border-t border-[var(--sv-border)] bg-[var(--sv-surface-hover)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export const Drawer = ({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  zIndex = "z-50",
}) => {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndex} flex justify-end bg-indigo-950/40 backdrop-blur-[3px] sv-animate-fade`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-[470px] h-full flex flex-col bg-[var(--sv-surface)] border-l border-[var(--sv-border)] sv-animate-modal"
        style={{ boxShadow: "var(--sv-shadow-float)" }}
      >
        <div className="px-4 sm:px-6 py-4 sm:py-4.5 border-b border-[var(--sv-border)] flex items-start justify-between gap-3 sm:gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold text-[var(--sv-text)] leading-snug">{title}</h2>
            {description && (
              <p className="text-[13.5px] text-[var(--sv-text-muted)] mt-1 leading-relaxed">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="h-8 w-8 -mr-1.5 inline-flex items-center justify-center rounded-[10px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-4 sm:px-6 py-4 sm:py-5 overflow-y-auto flex-1 min-h-0">{children}</div>
        {footer && (
          <div className="px-4 sm:px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-4 border-t border-[var(--sv-border)] bg-[var(--sv-surface-hover)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export default Modal;
