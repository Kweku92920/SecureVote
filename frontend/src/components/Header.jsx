import React, { useEffect, useRef, useState } from "react";
import { Menu, ChevronDown, LogOut, Sun, Moon, Globe } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { useTheme } from "../context/ThemeContext";
import { Badge } from "./ui";
import { getRoleTone } from "../lib/permissions";

const Header = ({ title = "Dashboard", user, onLogout, onMenuToggle, collapsed = false }) => {
  const [profileOpen, setProfileOpen] = useState(false);
  const menuRef = useRef(null);
  const { language, setLanguage, languages, t } = useLanguage();
  const { isDark, toggleTheme } = useTheme();

  useEffect(() => {
    if (!profileOpen) return undefined;
    const handleOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [profileOpen]);

  const displayName = user?.name || "Election Administrator";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <header
      className={`h-15 bg-[var(--sv-surface)]/90 backdrop-blur-md border-b border-[var(--sv-border)] fixed top-0 right-0 left-0 z-40 flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-7 transition-[left] duration-200 ease-out no-print ${
        collapsed ? "lg:left-[72px]" : "lg:left-64"
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onMenuToggle}
          className="lg:hidden h-9 w-9 -ml-1 inline-flex items-center justify-center rounded-[10px] text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)] hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] shrink-0"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h1 className="text-[15.5px] sm:text-[16.5px] font-bold tracking-[-0.02em] text-[var(--sv-text)] truncate">
          {title}
        </h1>
      </div>

      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <Globe className="w-3.5 h-3.5 text-[var(--sv-text-muted)] hidden sm:block shrink-0" aria-hidden="true" />
          <select
            aria-label={t("language")}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-8.5 rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] px-1.5 sm:px-2 text-[12px] font-semibold text-[var(--sv-text)] max-w-[92px] sm:max-w-none focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
          >
            {languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? t("lightMode") : t("darkMode")}
          className="h-9 w-9 rounded-[10px] inline-flex items-center justify-center text-[var(--sv-text-muted)] hover:text-[var(--sv-indigo)] hover:bg-[var(--sv-surface-subtle)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] shrink-0"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="w-px h-5 bg-[var(--sv-border)] mx-0.5 sm:mx-1" aria-hidden="true" />

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setProfileOpen((open) => !open)}
            aria-expanded={profileOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2.5 h-10 px-2 rounded-full hover:bg-[var(--sv-surface-subtle)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
          >
            <span className="w-7.5 h-7.5 rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center text-[11px] font-bold shrink-0 shadow-sm">
              {initials}
            </span>
            <span className="hidden sm:flex flex-col items-start leading-none max-w-[160px]">
              <span className="text-[13px] font-bold text-[var(--sv-text)] truncate w-full text-left">
                {displayName}
              </span>
              <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5 truncate w-full text-left">
                {user?.roleType || "Administrator"}
              </span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--sv-text-muted)] shrink-0" aria-hidden="true" />
          </button>

          {profileOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[16px] overflow-hidden z-50 sv-animate-modal"
              style={{ boxShadow: "var(--sv-shadow-popover)" }}
            >
              <div className="px-4 py-3 border-b border-[var(--sv-border)] space-y-1.5">
                <p className="text-[13.5px] font-bold text-[var(--sv-text)] truncate">{displayName}</p>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] text-[var(--sv-text-muted)] truncate font-mono">
                    @{user?.username || "admin"}
                  </p>
                  <Badge tone={getRoleTone(user?.roleType, user?.roleColor)}>
                    {user?.roleType || "Admin"}
                  </Badge>
                </div>
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileOpen(false);
                  onLogout?.();
                }}
                className="w-full flex items-center gap-2 px-4 py-3 text-[13px] font-semibold text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:bg-[var(--sv-danger-soft)]"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                {t("signOut")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
