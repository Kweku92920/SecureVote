import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, WifiOff } from "lucide-react";

export const LiveStatusPill = ({ isLive = true, isReconnecting = false, onToggle, lastUpdated }) => {
  const timeLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : null;

  if (isReconnecting) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-semibold bg-[var(--sv-warning-soft)] text-[var(--sv-warning-text)] border border-[var(--sv-warning-border)] whitespace-nowrap"
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Reconnecting...
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-2 flex-wrap">
      <button
        type="button"
        onClick={onToggle}
        title={isLive ? "Pause live updates" : "Resume live updates"}
        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[12px] font-bold tracking-[0.02em] border transition-colors whitespace-nowrap ${
          isLive
            ? "bg-[var(--sv-cyan-soft)] text-[var(--sv-cyan-text)] border-[var(--sv-cyan-border)] hover:brightness-95"
            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
        }`}
      >
        {isLive ? (
          <span className="relative flex h-2 w-2 text-cyan-500 sv-live-pulse" aria-hidden="true">
            <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-500" />
          </span>
        ) : (
          <RefreshCw className="w-3 h-3" aria-hidden="true" />
        )}
        <span>{isLive ? "LIVE • Updating" : "Updates paused"}</span>
      </button>
      {timeLabel && (
        <span className="text-[12px] text-[var(--sv-text-muted)] tabular-nums whitespace-nowrap">
          Updated {timeLabel}
        </span>
      )}
    </div>
  );
};

export const AnimatedNumber = ({ value = 0, suffix = "", decimals = 0, className = "" }) => {
  const numeric = Number(value) || 0;
  const [display, setDisplay] = useState(numeric);
  const prevRef = useRef(numeric);

  useEffect(() => {
    const start = prevRef.current;
    const end = numeric;
    if (start === end) return undefined;

    const duration = 450;
    const startedAt = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const progress = Math.min((now - startedAt) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(start + (end - start) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
        setDisplay(end);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [numeric]);

  const formatted =
    decimals > 0 ? display.toFixed(decimals) : Math.round(display).toLocaleString();

  return (
    <span className={`tabular-nums ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
};

export const TurnoutRing = ({
  percentage = 0,
  size = 112,
  strokeWidth = 10,
  color = "url(#svTurnoutGrad)",
  label = "Turnout",
}) => {
  const clamped = Math.min(Math.max(Number(percentage) || 0, 0), 100);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="svTurnoutGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#06b6d4" />
            <stop offset="50%" stopColor="#4f46e5" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--sv-surface-subtle)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 600ms cubic-bezier(0.16, 1, 0.3, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
        <span className="text-[20px] font-extrabold text-[var(--sv-text)] tabular-nums tracking-tight">
          <AnimatedNumber value={clamped} decimals={clamped % 1 ? 1 : 0} suffix="%" />
        </span>
        <span className="text-[11px] font-medium text-[var(--sv-text-muted)] mt-1">{label}</span>
      </div>
    </div>
  );
};

export default LiveStatusPill;
