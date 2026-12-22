import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Crown, Flame, Zap, X } from "lucide-react";

const ALERT_STYLES = {
  LEAD_CHANGE: {
    icon: Crown,
    wrapper: "bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 text-white",
    badge: "bg-black/25 text-white",
    kicker: "New leader!",
  },
  CLOSE_RACE: {
    icon: Flame,
    wrapper: "bg-gradient-to-r from-rose-500 via-pink-500 to-orange-500 text-white",
    badge: "bg-black/25 text-white",
    kicker: "Photo finish!",
  },
  MILESTONE: {
    icon: Zap,
    wrapper: "bg-gradient-to-r from-blue-600 via-cyan-500 to-emerald-500 text-white",
    badge: "bg-black/25 text-white",
    kicker: "Vote surge!",
  },
};

export const LiveAlertBanner = ({ alert, onDismiss }) => {
  const style = (alert && ALERT_STYLES[alert.type]) || ALERT_STYLES.MILESTONE;
  const Icon = style.icon;

  return (
    <div className="pointer-events-none fixed top-[68px] inset-x-0 z-40 flex justify-center px-4">
      <AnimatePresence mode="wait">
        {alert && (
          <motion.div
            key={alert.id}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -20, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 360, damping: 24 }}
            className={`pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-[14px] border border-white/30 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.65)] max-w-full ${style.wrapper}`}
          >
            <span className={`w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 ${style.badge}`}>
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <span className="font-mono text-[11px] font-black uppercase tracking-[0.08em] text-amber-100 whitespace-nowrap">
                {style.kicker}
              </span>
              <span className="text-[14px] font-black text-white whitespace-nowrap">
                {alert.title}
              </span>
              <span className="text-[13px] font-semibold text-white/95 truncate max-w-[380px]">
                {alert.subtitle}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss alert"
              className="p-1 rounded-md text-white/80 hover:text-white hover:bg-black/20 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default LiveAlertBanner;
