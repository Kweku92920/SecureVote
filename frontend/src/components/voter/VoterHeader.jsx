import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, Clock, Globe, LogOut, Moon, Sun } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { useTheme } from "../../context/ThemeContext";
import BrandLogo from "../BrandLogo";

/**
 * Single-row sticky header dedicated exclusively to the Voter Portal.
 * Provides SecureVote branding, session timer, light/dark toggle, language selector,
 * and voter sign-out controls — never exposes any administrator links.
 */
const VoterHeader = ({
  mode = "default", // "default" | "booth" | "status"
  user,
  electionTitle,
  statusLabel,
  statusTone = "neutral", // "neutral" | "success" | "accent" | "danger"
  sessionExpiresAt,
  formattedTime,
  isClosingSoon = false,
  isExpired = false,
  onExitBooth,
  exitLabel,
  centerLabel,
  onLogout,
}) => {
  const { language, setLanguage, languages, t } = useLanguage();
  const { isDark, toggleTheme } = useTheme();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const handleOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    };
    const handleEsc = (event) => {
      if (event.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [profileOpen]);

  const timerClasses = isExpired
    ? "text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border-[var(--sv-danger-border)]"
    : isClosingSoon
      ? "text-[var(--sv-warning-text)] bg-[var(--sv-warning-soft)] border-[var(--sv-warning-border)]"
      : "text-[var(--sv-text-secondary)] bg-[var(--sv-surface-hover)] border-[var(--sv-border)]";

  const statusToneClass =
    statusTone === "success"
      ? "text-emerald-700 dark:text-emerald-400"
      : statusTone === "danger"
        ? "text-[var(--sv-danger-text)]"
        : statusTone === "accent"
          ? "text-indigo-700 dark:text-indigo-300"
          : "text-[var(--sv-text-muted)]";

  return (
    <header className="sticky top-0 z-30 h-15 bg-[var(--sv-surface)]/95 backdrop-blur-md border-b border-[var(--sv-border)]">
      <div className="max-w-5xl mx-auto h-full px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left Zone */}
        {mode === "booth" ? (
          <button
            type="button"
            onClick={onExitBooth}
            className="inline-flex items-center gap-1.5 h-10 px-2.5 -ms-2 rounded-[10px] text-[13.5px] font-semibold text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            <span>{exitLabel || t("exitBooth")}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size="sm" />
            <div className="min-w-0 flex items-center gap-2">
              <span className="text-[15.5px] font-bold tracking-[-0.025em] text-[var(--sv-text)] whitespace-nowrap">
                SecureVote
              </span>
              {electionTitle && (
                <>
                  <span className="hidden md:inline text-[var(--sv-border-strong)]" aria-hidden="true">
                    /
                  </span>
                  <span className="hidden md:inline text-[13px] font-medium text-[var(--sv-text-muted)] truncate max-w-[260px]">
                    {electionTitle}
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {/* Center Zone (Booth mode) */}
        {mode === "booth" && centerLabel && (
          <p className="hidden sm:block text-[13px] font-semibold text-[var(--sv-text-secondary)] tabular-nums truncate">
            {centerLabel}
          </p>
        )}

        {/* Right Zone */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {statusLabel && (
            <span className={`text-[12.5px] font-semibold whitespace-nowrap ${statusToneClass}`}>
              {statusLabel}
            </span>
          )}

          {sessionExpiresAt && (
            <div
              role="timer"
              aria-live="off"
              className={`inline-flex items-center gap-1.5 h-8.5 px-2.5 rounded-[9px] border text-[12px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${timerClasses}`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono">
                {isExpired ? t("expired") : formattedTime}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? t("lightMode") : t("darkMode")}
            title={isDark ? t("lightMode") : t("darkMode")}
            className="w-9 h-9 rounded-[9px] border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {mode === "default" && (
            <>
              <div className="relative hidden sm:flex items-center shrink-0">
                <Globe
                  className="w-3.5 h-3.5 text-[var(--sv-text-muted)] absolute start-2.5 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  value={language}
                  onChange={(event) => setLanguage(event.target.value)}
                  aria-label={t("language")}
                  className="h-9 ps-8 pe-7 rounded-[9px] border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-[var(--sv-border-strong)] text-[12.5px] font-medium text-[var(--sv-text)] focus:outline-none focus:ring-2 focus:ring-indigo-500/35 cursor-pointer"
                >
                  {languages.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>

              {user && (
                <div className="relative" ref={profileRef}>
                  <button
                    type="button"
                    onClick={() => setProfileOpen((v) => !v)}
                    aria-expanded={profileOpen}
                    aria-label="Voter account menu"
                    className="flex items-center gap-2 h-9 px-1.5 sm:px-2.5 rounded-[9px] border border-transparent hover:border-[var(--sv-border)] hover:bg-[var(--sv-surface-subtle)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                  >
                    <span className="w-7 h-7 rounded-[8px] bg-indigo-600 text-white flex items-center justify-center text-[11.5px] font-bold shrink-0">
                      {(user?.name || "V").charAt(0).toUpperCase()}
                    </span>
                    <span className="hidden sm:inline text-[13px] font-semibold text-[var(--sv-text)] max-w-[140px] truncate">
                      {user?.name}
                    </span>
                  </button>

                  {profileOpen && (
                    <div
                      className="absolute end-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[14px] overflow-hidden z-40 sv-animate-modal"
                      style={{ boxShadow: "var(--sv-shadow-popover)" }}
                    >
                      <div className="px-4 py-3 border-b border-[var(--sv-border)] text-start">
                        <p className="text-[13.5px] font-bold text-[var(--sv-text)] truncate">
                          {user?.name}
                        </p>
                        {user?.phone && (
                          <p className="text-[12px] text-[var(--sv-text-muted)] tabular-nums mt-0.5">
                            {user.phone}
                          </p>
                        )}
                      </div>

                      <div className="sm:hidden px-4 py-2.5 border-b border-[var(--sv-border)] flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-[var(--sv-text-muted)]">
                          {t("language")}
                        </span>
                        <select
                          value={language}
                          onChange={(event) => setLanguage(event.target.value)}
                          aria-label={t("language")}
                          className="h-8 px-2 rounded-[7px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] text-[12px] font-medium text-[var(--sv-text)] focus:outline-none"
                        >
                          {languages.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={onLogout}
                        className="w-full flex items-center gap-2 px-4 py-3 text-[13px] font-semibold text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" aria-hidden="true" />
                        {t("signOut")}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
};

export default VoterHeader;
