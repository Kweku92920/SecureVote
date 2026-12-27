import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  KeyRound,
  Globe,
  Eye,
  EyeOff,
  ShieldAlert,
  RefreshCw,
} from "lucide-react";
import { languages, useLanguage } from "../context/LanguageContext";
import { api } from "../lib/api";
import { Button, FieldError, Input, Label, Select } from "../components/ui";
import BrandLogo from "../components/BrandLogo";

/**
 * Dedicated Voter-only sign-in page (/login, /login/voter).
 * Intentionally kept completely separate from Administrator authentication.
 */
const VoterLoginPage = ({ onLogin }) => {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();
  const [secretCode, setSecretCode] = useState("");
  const [showCode, setShowCode] = useState(true);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [accessBlockedMessage, setAccessBlockedMessage] = useState("");
  const [checkingAccess, setCheckingAccess] = useState(false);

  const checkAccessStatus = useCallback(async () => {
    setCheckingAccess(true);
    try {
      await api.get("/voter-access/status", { skipAuthRedirect: true });
      setAccessBlockedMessage("");
    } catch (error) {
      if (
        error?.status === 403 &&
        (error?.data?.code === "IP_RESTRICTED" || error?.data?.code === "DEVICE_RESTRICTED")
      ) {
        setAccessBlockedMessage(
          error.message ||
            (error?.data?.code === "DEVICE_RESTRICTED"
              ? "Access Denied – This device is not authorized to vote in this election."
              : "Access Denied: Voting is only permitted from an authorized network or IP address. Please contact the election administrator for assistance.")
        );
      }
    } finally {
      setCheckingAccess(false);
    }
  }, []);

  useEffect(() => {
    checkAccessStatus();
  }, [checkAccessStatus]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    if (!secretCode.trim()) {
      setFormError(t("secretCodeRequired"));
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await api.post("/auth/voter", { secretCode: secretCode.trim() });
      onLogin(response.user);
      toast.success(t("welcomeBallotReady"));
      navigate("/voter");
    } catch (error) {
      if (
        error?.status === 403 &&
        (error?.data?.code === "IP_RESTRICTED" || error?.data?.code === "DEVICE_RESTRICTED")
      ) {
        setAccessBlockedMessage(error.message);
      } else {
        setFormError(error.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] grid grid-cols-1 lg:grid-cols-12">
      {/* Left Architectural Editorial Panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[#0f172a] text-white p-10 xl:p-12 flex-col justify-between border-r border-slate-800/80">
        <img
          src="/images/voter-portal-hero.jpg"
          alt="Minimalist sunlit civic hall with natural oak voting booths and slate stone walls"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#090e1a]/95 via-[#090e1a]/55 to-[#090e1a]/50"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3 self-start">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-2.5 focus-visible:outline-offset-4 rounded-lg"
          >
            <BrandLogo size="md" />
            <span className="text-[17px] font-bold tracking-[-0.02em] text-white whitespace-nowrap">
              SecureVote
            </span>
          </button>
          <span className="h-4 w-px bg-white/25" aria-hidden="true" />
          <span className="text-[12.5px] font-medium text-slate-200/85 whitespace-nowrap">
            Voter Portal
          </span>
        </div>

        <div className="relative z-10 space-y-7 max-w-md">
          <div className="space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-300/90">
              {t("officialVoterPortal")}
            </p>
            <h2 className="text-[30px] xl:text-[34px] font-bold leading-[1.14] tracking-[-0.025em] text-white [text-wrap:balance]">
              {t("voterHeroTitle")}
            </h2>
            <p className="text-[14.5px] text-slate-200/85 leading-relaxed">
              {t("voterHeroDesc")}
            </p>
          </div>

          <dl className="divide-y divide-white/15 border-t border-white/15 text-[13px] text-slate-200/90">
            <div className="py-3 flex items-baseline gap-3.5">
              <dt className="font-mono text-[11px] text-slate-300/70 tabular-nums shrink-0">01</dt>
              <dd>{t("voterBullet1")}</dd>
            </div>
            <div className="py-3 flex items-baseline gap-3.5">
              <dt className="font-mono text-[11px] text-slate-300/70 tabular-nums shrink-0">02</dt>
              <dd>{t("voterBullet2")}</dd>
            </div>
            <div className="py-3 flex items-baseline gap-3.5">
              <dt className="font-mono text-[11px] text-slate-300/70 tabular-nums shrink-0">03</dt>
              <dd>{t("voterBullet3")}</dd>
            </div>
          </dl>
        </div>
      </aside>

      {/* Right Voter Sign-In Form */}
      <main className="lg:col-span-7 flex flex-col min-h-[100dvh] bg-[var(--sv-bg)]">
        <header className="h-16 px-4 sm:px-8 flex items-center justify-between gap-3 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]">
          <div className="flex items-center gap-2.5 min-w-0 lg:invisible">
            <BrandLogo size="sm" className="shrink-0" />
            <span className="text-[15.5px] font-bold tracking-[-0.02em] text-[var(--sv-text)] truncate">
              SecureVote
            </span>
            <span className="hidden sm:inline-block h-3.5 w-px bg-[var(--sv-border-strong)]" aria-hidden="true" />
            <span className="hidden sm:inline-block text-[12px] font-medium text-[var(--sv-text-muted)] whitespace-nowrap">
              Voter Portal
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Globe className="w-4 h-4 text-[var(--sv-text-muted)] shrink-0" aria-hidden="true" />
            <Select
              aria-label={t("language")}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-9 text-[12.5px] sm:text-[13px] w-auto max-w-[112px] sm:max-w-none pr-7"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </Select>
          </div>
        </header>

        <div className="flex-1 flex items-center justify-center p-5 sm:p-10">
          <div className="w-full max-w-[430px] space-y-6">
            <div className="space-y-1.5 text-start">
              <p className="text-[12px] font-semibold uppercase tracking-[0.07em] text-[var(--sv-text-muted)]">
                {t("voterCheckIn")}
              </p>
              <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] text-[var(--sv-text)] leading-[1.15]">
                {t("readyToCastTitle")}
              </h1>
              <p className="text-[14.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                {t("readyToCastDesc")}
              </p>
            </div>

            <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[16px] p-6 sm:p-8 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(15,23,42,0.08)]">
              {accessBlockedMessage ? (
                <div role="alert" className="space-y-5 text-center py-2">
                  <div className="w-12 h-12 mx-auto rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)] text-[var(--sv-danger-text)] flex items-center justify-center">
                    <ShieldAlert className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-[18px] font-bold text-[var(--sv-text)]">
                      Access Denied
                    </h2>
                    <p className="text-[13.5px] text-[var(--sv-danger-text)] leading-relaxed">
                      {accessBlockedMessage}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    loading={checkingAccess}
                    onClick={checkAccessStatus}
                    className="w-full justify-center"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Check access again
                  </Button>
                </div>
              ) : (
              <form onSubmit={handleSubmit} className="space-y-5 text-start" noValidate>
                <div>
                  <Label htmlFor="voter-secret-code">{t("secretCode")}</Label>
                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 text-[var(--sv-text-muted)] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <Input
                      id="voter-secret-code"
                      type={showCode ? "text" : "password"}
                      autoComplete="off"
                      placeholder="VOT-XXXX-XXXX"
                      value={secretCode}
                      invalid={Boolean(formError)}
                      onChange={(e) => {
                        setSecretCode(e.target.value.toUpperCase());
                        if (formError) setFormError("");
                      }}
                      className="h-11.5 ps-10 pe-11 rounded-[10px] font-mono text-[15px] font-semibold tracking-wider tabular-nums uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCode((v) => !v)}
                      aria-label={showCode ? t("hideAccessCode") : t("showAccessCode")}
                      className="absolute end-2 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors"
                    >
                      {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-2.5 leading-relaxed">
                    {t("secretCodeHelp")}
                  </p>
                </div>

                {formError && (
                  <div className="p-3 rounded-[10px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
                    <FieldError className="mt-0">{formError}</FieldError>
                  </div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  loading={isSubmitting}
                  className="w-full h-12 rounded-[10px] !bg-none !bg-indigo-600 hover:!bg-indigo-700 dark:!bg-indigo-500 dark:hover:!bg-indigo-400 !shadow-none"
                >
                  {isSubmitting ? t("signingIn") : t("unlockMyBallot")}
                </Button>
              </form>
              )}
            </div>
          </div>
        </div>

        <footer className="px-4 sm:px-8 py-4 border-t border-[var(--sv-border)] bg-[var(--sv-surface)] flex flex-col sm:flex-row items-center justify-between gap-2 text-[12.5px] text-[var(--sv-text-muted)]">
          <span>&copy; {currentYear} SecureVote</span>
          <span>{t("privateEncryptedSession")}</span>
        </footer>
      </main>
    </div>
  );
};

export default VoterLoginPage;
