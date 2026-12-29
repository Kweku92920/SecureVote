import React from "react";
import { Check, Globe, Moon, Sun, X } from "lucide-react";
import { languages, useLanguage } from "../context/LanguageContext";
import { useTheme } from "../context/ThemeContext";
import BrandLogo from "./BrandLogo";

/**
 * Shared centered authentication shell for both Administrator and Voter login pages.
 * Pairs a clean floating rounded card (light & dark theme aware) with a softly blurred
 * architectural backdrop and minimal top utilities.
 */
const AuthCardShell = ({
  backdropImage = "/images/admin-portal-hero.jpg",
  backdropAlt = "",
  icon: Icon = Check,
  iconTone = "success",
  title,
  description,
  onClose,
  closeLabel = "Close",
  footerText,
  children,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const { isDark, toggleTheme } = useTheme();
  const currentYear = new Date().getFullYear();

  const iconToneClasses =
    iconTone === "danger"
      ? "bg-[#fef2f2] text-[#dc2626] dark:bg-rose-500/15 dark:text-rose-400 dark:border dark:border-rose-500/25"
      : "bg-[#e8faf1] text-[#16a34a] dark:bg-emerald-500/15 dark:text-emerald-400 dark:border dark:border-emerald-500/25";

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col overflow-x-clip bg-[#0f172a] text-white">
      {/* Blurred Architectural Backdrop */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <img
          src={backdropImage}
          alt={backdropAlt}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center scale-105 opacity-55 dark:opacity-35 blur-[6px]"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#0f1b33]/72 via-[#152440]/62 to-[#0b1326]/78 dark:from-[#060a16]/85 dark:via-[#0b1124]/80 dark:to-[#050812]/90" />
      </div>

      {/* Minimal Top Utility Bar */}
      <header className="relative z-10 w-full px-4 sm:px-8 h-16 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size="sm" className="border-white/20 shadow-md" />
          <span className="text-[15.5px] font-bold tracking-[-0.02em] text-white whitespace-nowrap shrink-0">
            SecureVote
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex items-center">
            <Globe
              className="w-3.5 h-3.5 text-slate-200/80 absolute start-2.5 pointer-events-none"
              aria-hidden="true"
            />
            <select
              aria-label={t("language")}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-9 ps-8 pe-7 rounded-[10px] bg-white/10 hover:bg-white/16 border border-white/15 text-white text-[12.5px] font-medium backdrop-blur-md transition-colors focus:outline-none focus:ring-2 focus:ring-blue-400/70 [&>option]:text-slate-900 [&>option]:bg-white dark:[&>option]:text-slate-100 dark:[&>option]:bg-slate-900 cursor-pointer"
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
            title={isDark ? t("lightMode") : t("darkMode")}
            className="w-9 h-9 rounded-[10px] bg-white/10 hover:bg-white/16 border border-white/15 text-white/90 hover:text-white backdrop-blur-md inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 shrink-0"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Centered Floating Auth Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <section
          aria-labelledby="auth-card-title"
          className="relative w-full max-w-[464px] rounded-[24px] bg-white dark:bg-[#11182c] text-[#0f172a] dark:text-[#f3f5ff] border border-white/80 dark:border-white/10 shadow-[0_28px_64px_-16px_rgba(6,12,28,0.48),0_6px_20px_-6px_rgba(6,12,28,0.2)] dark:shadow-[0_32px_72px_-16px_rgba(0,0,0,0.75),0_8px_24px_-8px_rgba(0,0,0,0.45)] px-6 py-9 sm:px-11 sm:py-11 sv-animate-modal"
        >
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="absolute top-4 end-4 w-9 h-9 rounded-full inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-500 dark:hover:text-slate-200 dark:hover:bg-white/8 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
            >
              <X className="w-4.5 h-4.5 stroke-[2]" />
            </button>
          )}

          <div className="flex flex-col items-center text-center">
            <div
              className={`w-14 h-14 rounded-full flex items-center justify-center mb-5 shrink-0 ${iconToneClasses}`}
              aria-hidden="true"
            >
              <Icon className="w-6 h-6 stroke-[2.2]" />
            </div>

            <h1
              id="auth-card-title"
              className="text-[26px] sm:text-[30px] font-bold tracking-[-0.028em] leading-[1.16] text-[#0c1527] dark:text-[#f8fafc] [text-wrap:balance]"
            >
              {title}
            </h1>

            {description && (
              <p className="mt-3 text-[14.5px] leading-[1.58] text-[#64748b] dark:text-slate-400 max-w-[348px]">
                {description}
              </p>
            )}
          </div>

          <div className="mt-7">{children}</div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 w-full px-4 sm:px-8 py-4 flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2.5 text-[12.5px] text-slate-200/75 text-center shrink-0">
        <span>&copy; {currentYear} SecureVote</span>
        {footerText && (
          <>
            <span className="hidden sm:inline text-white/35" aria-hidden="true">
              &middot;
            </span>
            <span>{footerText}</span>
          </>
        )}
      </footer>
    </div>
  );
};

export default AuthCardShell;
