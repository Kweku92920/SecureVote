import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Crown, Flame, Zap, X } from "lucide-react";

const ALERT_STYLES = {
  LEAD_CHANGE: {
    icon: Crown,
    wrapper:
      "from-amber-500/25 via-yellow-500/20 to-emerald-500/25 border-amber-400/60 shadow-[0_0_40px_-8px_rgba(245,158,11,0.65)]",
    badge: "bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950",
  },
  CLOSE_RACE: {
    icon: Flame,
    wrapper:
      "from-rose-500/25 via-orange-500/20 to-amber-500/25 border-orange-400/60 shadow-[0_0_36px_-8px_rgba(249,115,22,0.6)]",
    badge: "bg-gradient-to-r from-orange-500 to-rose-500 text-white",
  },
  MILESTONE: {
    icon: Zap,
    wrapper:
      "from-cyan-500/25 via-indigo-500/25 to-violet-500/25 border-cyan-400/60 shadow-[0_0_40px_-8px_rgba(6,182,212,0.65)]",
    badge: "bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950",
  },
};

export const LiveAlertBanner = ({ alert, onDismiss }) => {
  const style = (alert && ALERT_STYLES[alert.type]) || ALERT_STYLES.MILESTONE;
  const Icon = style.icon;

  return (
    <div className="pointer-events-none fixed top-16 sm:top-[72px] inset-x-0 z-40 flex justify-center px-4">
      <AnimatePresence mode="wait">
        {alert && (
          <motion.div
            key={alert.id}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -22, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 320, damping: 24 }}
            className={`pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-full border backdrop-blur-xl bg-gradient-to-r text-white max-w-full ${style.wrapper}`}
          >
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${style.badge}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
              <span className="text-[12.5px] font-extrabold tracking-[0.06em] uppercase whitespace-nowrap">
                {alert.title}
              </span>
              <span className="text-[13px] font-semibold text-white/90 truncate max-w-[360px]">
                {alert.subtitle}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss alert"
              className="p-1 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition-colors shrink-0"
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
