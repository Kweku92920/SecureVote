import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Crown, Flame, Zap, X } from "lucide-react";

const ALERT_STYLES = {
  LEAD_CHANGE: {
    icon: Crown,
    wrapper:
      "bg-white/95 dark:bg-slate-900/95 border-amber-300 dark:border-amber-400/55 shadow-[0_14px_34px_-12px_rgba(217,119,6,0.35)]",
    badge: "bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950",
    title: "text-amber-800 dark:text-amber-300",
  },
  CLOSE_RACE: {
    icon: Flame,
    wrapper:
      "bg-white/95 dark:bg-slate-900/95 border-orange-300 dark:border-orange-400/55 shadow-[0_14px_34px_-12px_rgba(234,88,12,0.32)]",
    badge: "bg-gradient-to-r from-orange-500 to-rose-500 text-white",
    title: "text-orange-800 dark:text-orange-300",
  },
  MILESTONE: {
    icon: Zap,
    wrapper:
      "bg-white/95 dark:bg-slate-900/95 border-indigo-300 dark:border-cyan-400/55 shadow-[0_14px_34px_-12px_rgba(79,70,229,0.32)]",
    badge: "bg-gradient-to-r from-indigo-600 to-sky-500 text-white",
    title: "text-indigo-800 dark:text-cyan-300",
  },
};

export const LiveAlertBanner = ({ alert, onDismiss }) => {
  const style = (alert && ALERT_STYLES[alert.type]) || ALERT_STYLES.MILESTONE;
  const Icon = style.icon;

  return (
    <div className="pointer-events-none fixed top-[72px] sm:top-[78px] inset-x-0 z-40 flex justify-center px-4">
      <AnimatePresence mode="wait">
        {alert && (
          <motion.div
            key={alert.id}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className={`pointer-events-auto flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl border backdrop-blur-xl max-w-[calc(100vw-24px)] ${style.wrapper}`}
          >
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${style.badge}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <span
                className={`text-[11.5px] sm:text-[12px] font-bold tracking-[0.07em] uppercase whitespace-nowrap ${style.title}`}
              >
                {alert.title}
              </span>
              <span className="text-[12.5px] sm:text-[13px] font-semibold text-slate-700 dark:text-slate-100 break-words sm:truncate sm:max-w-[380px]">
                {alert.subtitle}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss alert"
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default LiveAlertBanner;
