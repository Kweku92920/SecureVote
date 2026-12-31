import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { api } from "../lib/api";
import { FieldError } from "../components/ui";
import AuthCardShell from "../components/AuthCardShell";

const fieldClasses = (invalid = false) =>
  `w-full h-[50px] px-4 rounded-[12px] text-[15px] font-sans font-semibold tracking-wider tabular-nums uppercase bg-white dark:bg-[#0b1122] text-[#0f172a] dark:text-[#f3f5ff] placeholder:text-[#94a3b8] dark:placeholder:text-slate-500 placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:normal-case border transition-all duration-150 focus:outline-none disabled:opacity-60 ${
    invalid
      ? "border-rose-400 focus:border-rose-500 focus:ring-4 focus:ring-rose-500/12"
      : "border-[#e2e8f0] dark:border-slate-700/80 hover:border-[#cbd5e1] dark:hover:border-slate-600 focus:border-indigo-600 dark:focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/12 dark:focus:ring-indigo-500/20"
  }`;

const primaryBtnClass =
  "w-full h-[50px] rounded-[12px] bg-gradient-to-r from-indigo-600 to-violet-600 enabled:hover:from-indigo-500 enabled:hover:to-violet-500 text-white font-semibold text-[15px] tracking-[-0.005em] shadow-[0_10px_22px_-8px_rgba(79,70,229,0.52)] transition-all duration-150 enabled:active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sv-surface)] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer";

/**
 * Dedicated Voter-only sign-in page (/login, /login/voter).
 * Intentionally kept completely separate from Administrator authentication.
 */
const VoterLoginPage = ({ onLogin }) => {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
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
      if (error?.status === 403 && error?.data?.code === "DEVICE_NOT_AUTHORIZED") {
        setAccessBlockedMessage(
          error.message ||
            "Access Denied – This device is not authorized to access the voting portal. Contact your election administrator."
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
      onLogin(response.user, response.sessionToken);
      toast.success(t("welcomeBallotReady"));
      navigate("/voter");
    } catch (error) {
      if (error?.status === 403 && error?.data?.code === "DEVICE_NOT_AUTHORIZED") {
        setAccessBlockedMessage(error.message);
      } else {
        setFormError(error.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const isBlocked = Boolean(accessBlockedMessage);

  const pageTitle = isBlocked
    ? "Access Denied"
    : language === "EN"
      ? "Voter Portal"
      : t("voterCheckIn");

  const pageDescription = isBlocked
    ? accessBlockedMessage
    : language === "EN"
      ? "Enter your unique secret voting code to access your private ballot and cast your vote securely."
      : t("readyToCastDesc");

  return (
    <AuthCardShell
      backdropImage="/images/voter-portal-hero.jpg"
      backdropAlt="Minimalist sunlit civic hall"
      icon={isBlocked ? ShieldAlert : ShieldCheck}
      iconTone={isBlocked ? "danger" : "success"}
      title={pageTitle}
      description={pageDescription}
      footerText={t("privateEncryptedSession")}
    >
      {isBlocked ? (
        <div role="alert" className="space-y-4">
          <button
            type="button"
            disabled={checkingAccess}
            onClick={checkAccessStatus}
            className={primaryBtnClass}
          >
            {checkingAccess ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>Check access again</span>
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 text-start" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="voter-secret-code"
              className="block text-[13px] font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("secretCode")}
            </label>
            <div className="relative">
              <input
                id="voter-secret-code"
                type={showCode ? "text" : "password"}
                autoComplete="off"
                placeholder="VOT-XXXX-XXXX"
                value={secretCode}
                aria-invalid={Boolean(formError) || undefined}
                onChange={(e) => {
                  setSecretCode(e.target.value.toUpperCase());
                  if (formError) setFormError("");
                }}
                className={`${fieldClasses(Boolean(formError))} pe-12`}
              />
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                aria-label={showCode ? t("hideAccessCode") : t("showAccessCode")}
                className="absolute end-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[9px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer"
              >
                {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400 leading-relaxed pt-0.5">
              {t("secretCodeHelp")}
            </p>
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]"
            >
              <FieldError className="mt-0">{formError}</FieldError>
            </div>
          )}

          <div className="pt-1">
            <button type="submit" disabled={isSubmitting} className={primaryBtnClass}>
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>{t("signingIn")}</span>
                </>
              ) : (
                <>
                  <span>{t("unlockMyBallot")}</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2.2] shrink-0" aria-hidden="true" />
                </>
              )}
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-white/8 flex items-center justify-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400">
            <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>One ballot per verified voter &middot; Private &amp; confidential</span>
          </div>
        </form>
      )}
    </AuthCardShell>
  );
};

export default VoterLoginPage;
