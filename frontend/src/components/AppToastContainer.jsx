import React, { useEffect, useRef } from "react";
import { ToastContainer, cssTransition, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { Check, Info, Loader2, X } from "lucide-react";
import { useTheme } from "../context/ThemeContext";

const GlassToastTransition = cssTransition({
  enter: "sv-toast-enter",
  exit: "sv-toast-exit",
  appendPosition: false,
  collapse: true,
  collapseDuration: 200,
});

const ToastStatusIcon = ({ type, isLoading }) => {
  if (isLoading) {
    return (
      <span className="sv-toast-icon-badge sv-toast-icon-info" aria-hidden="true">
        <Loader2 className="sv-toast-icon-svg animate-spin" strokeWidth={2.4} />
      </span>
    );
  }

  switch (type) {
    case "success":
      return (
        <span className="sv-toast-icon-badge sv-toast-icon-success" aria-hidden="true">
          <Check className="sv-toast-icon-svg" strokeWidth={3} />
        </span>
      );
    case "error":
      return (
        <span className="sv-toast-icon-badge sv-toast-icon-error" aria-hidden="true">
          <X className="sv-toast-icon-svg" strokeWidth={2.8} />
        </span>
      );
    case "warning":
      return (
        <span className="sv-toast-icon-badge sv-toast-icon-warning" aria-hidden="true">
          <svg
            className="sv-toast-icon-svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="12" y1="6.8" x2="12" y2="13.2" />
            <circle cx="12" cy="17.4" r="0.65" fill="currentColor" />
          </svg>
        </span>
      );
    case "info":
    default:
      return (
        <span className="sv-toast-icon-badge sv-toast-icon-info" aria-hidden="true">
          <Info className="sv-toast-icon-svg" strokeWidth={2.5} />
        </span>
      );
  }
};

const ToastCloseButton = ({ closeToast, ariaLabel }) => (
  <button
    type="button"
    className="sv-toast-close-btn"
    aria-label={ariaLabel || "Dismiss notification"}
    onClick={(event) => {
      event.stopPropagation();
      closeToast?.(event);
    }}
  >
    <X className="w-3.5 h-3.5" strokeWidth={2.2} aria-hidden="true" />
  </button>
);

/**
 * Centralized frosted-glass toast container for SecureVote.
 * Preserves all existing react-toastify calls, options, callbacks, and types
 * while adapting transparency, backdrop blur, borders, icons, and shadows
 * to the active light or dark theme.
 */
const AppToastContainer = ({
  position = "top-right",
  autoClose = 2800,
  newestOnTop = true,
  hideProgressBar = true,
  closeOnClick = true,
  pauseOnHover = true,
  pauseOnFocusLoss = true,
  limit = 3,
}) => {
  const { isDark } = useTheme();
  const activeToastIdsRef = useRef([]);

  useEffect(() => {
    const unsubscribe = toast.onChange((item) => {
      if (item.status === "added") {
        activeToastIdsRef.current = [
          item.id,
          ...activeToastIdsRef.current.filter((id) => id !== item.id),
        ];
      } else if (item.status === "removed") {
        activeToastIdsRef.current = activeToastIdsRef.current.filter((id) => id !== item.id);
      }
    });

    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      const latestId = activeToastIdsRef.current[0];
      if (latestId === undefined) return;

      const focusedToast = document.activeElement?.closest?.(".Toastify__toast");
      if (focusedToast) {
        event.stopPropagation();
        toast.dismiss(latestId);
        return;
      }

      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) {
        return;
      }

      toast.dismiss(latestId);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      unsubscribe?.();
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <ToastContainer
      position={position}
      autoClose={autoClose}
      newestOnTop={newestOnTop}
      hideProgressBar={hideProgressBar}
      closeOnClick={closeOnClick}
      pauseOnHover={pauseOnHover}
      pauseOnFocusLoss={pauseOnFocusLoss}
      draggable
      draggablePercent={45}
      limit={limit}
      theme={isDark ? "dark" : "light"}
      transition={GlassToastTransition}
      aria-label="Notifications"
      icon={(props) => <ToastStatusIcon type={props.type} isLoading={props.isLoading} />}
      closeButton={(props) => (
        <ToastCloseButton closeToast={props.closeToast} ariaLabel={props.ariaLabel} />
      )}
      className="sv-toast-container"
      toastClassName={(ctx) => {
        const type = ctx?.type || "default";
        const base = ctx?.defaultClassName || "";
        return `${base} sv-toast-glass sv-toast-type-${type}`.trim();
      }}
    />
  );
};

export default AppToastContainer;
