import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "sv_sound_enabled";

const readInitialEnabled = () => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
};

export const useSoundFX = ({ defaultEnabled = null } = {}) => {
  const [enabled, setEnabled] = useState(() =>
    defaultEnabled !== null ? defaultEnabled : readInitialEnabled()
  );
  const ctxRef = useRef(null);

  useEffect(() => {
    return () => {
      if (ctxRef.current && ctxRef.current.state !== "closed") {
        ctxRef.current.close?.().catch(() => {});
      }
    };
  }, []);

  const ensureContext = useCallback(() => {
    if (!enabled) return null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctxRef.current) {
        ctxRef.current = new AudioCtx();
      }
      if (ctxRef.current.state === "suspended") {
        ctxRef.current.resume?.().catch(() => {});
      }
      return ctxRef.current;
    } catch {
      return null;
    }
  }, [enabled]);

  const playTone = useCallback((ctx, freq, startOffset, duration, type = "sine", peak = 0.08) => {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }, []);

  const playSelect = useCallback(() => {
    const ctx = ensureContext();
    if (!ctx) return;
    playTone(ctx, 523.25, 0, 0.12, "triangle", 0.09);
    playTone(ctx, 659.25, 0.045, 0.16, "sine", 0.07);
  }, [ensureContext, playTone]);

  const playAdvance = useCallback(() => {
    const ctx = ensureContext();
    if (!ctx) return;
    playTone(ctx, 587.33, 0, 0.12, "sine", 0.06);
    playTone(ctx, 783.99, 0.06, 0.18, "sine", 0.07);
  }, [ensureContext, playTone]);

  const playCelebrate = useCallback(() => {
    const ctx = ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      playTone(ctx, freq, i * 0.08, 0.42, "triangle", 0.075);
    });
    playTone(ctx, 1174.66, 0.34, 0.55, "sine", 0.055);
  }, [ensureContext, playTone]);

  const playLeadChange = useCallback(() => {
    const ctx = ensureContext();
    if (!ctx) return;
    playTone(ctx, 440, 0, 0.16, "triangle", 0.06);
    playTone(ctx, 659.25, 0.09, 0.24, "triangle", 0.07);
    playTone(ctx, 880, 0.2, 0.36, "sine", 0.06);
  }, [ensureContext, playTone]);

  const playTick = useCallback(() => {
    const ctx = ensureContext();
    if (!ctx) return;
    playTone(ctx, 740, 0, 0.08, "sine", 0.045);
  }, [ensureContext, playTone]);

  const toggleSound = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  return {
    soundEnabled: enabled,
    toggleSound,
    playSelect,
    playAdvance,
    playCelebrate,
    playLeadChange,
    playTick,
  };
};

export default useSoundFX;
