import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { api, setAuthToken } from "../lib/api";
import { getRoleHomePath } from "../lib/permissions";
import { FieldError } from "../components/ui";
import AuthCardShell from "../components/AuthCardShell";

const fieldClasses = (invalid = false) =>
  `w-full h-[50px] px-4 rounded-[12px] text-[14.5px] bg-white dark:bg-[#0b1122] text-[#0f172a] dark:text-[#f3f5ff] placeholder:text-[#94a3b8] dark:placeholder:text-slate-500 border transition-all duration-150 focus:outline-none disabled:opacity-60 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 ${
    invalid
      ? "border-rose-400 focus:border-rose-500 focus:ring-4 focus:ring-rose-500/12"
      : "border-[#e2e8f0] dark:border-slate-700/80 hover:border-[#cbd5e1] dark:hover:border-slate-600 focus:border-[#2563eb] dark:focus:border-[#3b82f6] focus:ring-4 focus:ring-blue-500/12 dark:focus:ring-blue-500/20"
  }`;

const primaryBtnClass =
  "w-full h-[50px] rounded-[12px] bg-gradient-to-r from-indigo-600 to-violet-600 enabled:hover:from-indigo-500 enabled:hover:to-violet-500 text-white font-semibold text-[15px] tracking-[-0.005em] shadow-[0_10px_22px_-8px_rgba(79,70,229,0.52)] transition-all duration-150 enabled:active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sv-surface)] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer";

const secondaryBtnClass =
  "w-full h-[50px] rounded-[12px] bg-[var(--sv-accent-soft)] enabled:hover:bg-indigo-100 dark:enabled:hover:bg-indigo-500/25 border border-[var(--sv-accent-border)] text-[var(--sv-accent)] dark:text-indigo-300 font-semibold text-[14.5px] tracking-[-0.005em] transition-all duration-150 enabled:active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sv-surface)] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer";

/**
 * Dedicated Administrator-only sign-in & first-run setup page (/login/admin).
 * Intentionally kept completely separate from Voter authentication.
 */
const AdminLoginPage = ({ onLogin }) => {
  const navigate = useNavigate();
  const { language, t } = useLanguage();

  const [setupStatus, setSetupStatus] = useState({
    loading: true,
    dbConfigured: true,
    dbReachable: true,
    needsSetup: false,
    message: "",
  });

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadSetupStatus = async () => {
    setSetupStatus((prev) => ({ ...prev, loading: true }));
    try {
      const data = await api.get("/auth/admin/setup-status");
      setSetupStatus({
        loading: false,
        dbConfigured: Boolean(data?.dbConfigured),
        dbReachable: Boolean(data?.dbReachable),
        needsSetup: Boolean(data?.needsSetup),
        message: data?.message || "",
      });
    } catch (error) {
      setSetupStatus({
        loading: false,
        dbConfigured: false,
        dbReachable: false,
        needsSetup: false,
        message: error.message || "Unable to verify database connection.",
      });
    }
  };

  useEffect(() => {
    loadSetupStatus();
  }, []);

  const handleSignIn = async (e) => {
    e.preventDefault();
    setFormError("");

    if (!username.trim() || !password.trim()) {
      setFormError("Please enter both your administrator username and password.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await api.post(
        "/auth/admin",
        { username: username.trim(), password },
        { skipAuthRedirect: true }
      );
      if (!response?.user || !response?.token) {
        setFormError("Unable to establish administrator session. Please try again.");
        return;
      }
      setAuthToken(response.token);
      onLogin(response.user);
      toast.success("Signed in to Election Command Center.");
      navigate(getRoleHomePath(response.user), { replace: true });
    } catch (error) {
      setFormError(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInitialSetup = async (e) => {
    e.preventDefault();
    setFormError("");

    if (fullName.trim().length < 2) {
      setFormError("Please enter your full name.");
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim())) {
      setFormError("Username must be 3-32 characters (letters, numbers, dot, underscore, or hyphen).");
      return;
    }
    if (password.length < 8) {
      setFormError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await api.post(
        "/auth/admin/setup",
        {
          name: fullName.trim(),
          username: username.trim(),
          password,
        },
        { skipAuthRedirect: true }
      );
      if (!response?.user || !response?.token) {
        setFormError("Account created, but session could not start. Please sign in.");
        return;
      }
      setAuthToken(response.token);
      onLogin(response.user);
      toast.success("Super Admin account created and signed in.");
      navigate("/admin", { replace: true });
    } catch (error) {
      setFormError(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSetupMode =
    !setupStatus.loading && setupStatus.dbConfigured && setupStatus.dbReachable && setupStatus.needsSetup;
  const dbUnavailable = !setupStatus.loading && (!setupStatus.dbConfigured || !setupStatus.dbReachable);

  const pageTitle = isSetupMode
    ? t("createSuperAdmin")
    : language === "EN"
    ? "Administrator Login"
    : t("adminSignInTitle");

  const pageDescription = isSetupMode
    ? t("adminSetupDesc")
    : language === "EN"
    ? "Sign in with your administrator credentials to manage elections, voters, positions, monitoring and reports."
    : t("adminSignInDesc");

  return (
    <AuthCardShell
      backdropImage="/images/admin-portal-hero.jpg"
      backdropAlt="Minimalist contemporary institutional atrium"
      icon={Check}
      iconTone="success"
      title={pageTitle}
      description={pageDescription}
      onClose={() => navigate("/login/voter")}
      closeLabel="Switch to Voter Portal"
      footerText={t("authorizedStaffOnly")}
    >
      {dbUnavailable && (
        <div
          role="alert"
          className="mb-4 p-3.5 rounded-[12px] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-border)] text-start space-y-1.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="w-4 h-4 text-[var(--sv-warning-text)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5 min-w-0">
              <p className="text-[13px] font-semibold text-[var(--sv-warning-text)]">
                {!setupStatus.dbConfigured ? "Database not configured" : "Database connection unavailable"}
              </p>
              <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                {setupStatus.message || "Verify the DATABASE_URL environment variable and retry."}
              </p>
            </div>
          </div>
          <div className="ps-6.5">
            <button
              type="button"
              onClick={loadSetupStatus}
              className="text-[12.5px] font-semibold text-[var(--sv-warning-text)] underline underline-offset-2 hover:opacity-80"
            >
              {t("retryConnection")}
            </button>
          </div>
        </div>
      )}

      {isSetupMode ? (
        <form onSubmit={handleInitialSetup} className="space-y-3.5 text-start" noValidate>
          <div>
            <label htmlFor="setup-name" className="sr-only">
              {t("fullName")}
            </label>
            <input
              id="setup-name"
              type="text"
              autoComplete="name"
              placeholder={t("fullName")}
              value={fullName}
              aria-invalid={Boolean(formError && fullName.trim().length < 2) || undefined}
              onChange={(e) => {
                setFullName(e.target.value);
                if (formError) setFormError("");
              }}
              className={fieldClasses(Boolean(formError && fullName.trim().length < 2))}
            />
          </div>

          <div>
            <label htmlFor="setup-username" className="sr-only">
              {t("username")}
            </label>
            <input
              id="setup-username"
              type="text"
              autoComplete="username"
              placeholder={language === "EN" ? "Administrator username" : t("username")}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (formError) setFormError("");
              }}
              className={fieldClasses()}
            />
          </div>

          <div className="relative">
            <label htmlFor="setup-password" className="sr-only">
              {t("password")}
            </label>
            <input
              id="setup-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Password (min. 8 characters)"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (formError) setFormError("");
              }}
              className={`${fieldClasses()} pe-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t("hidePassword") : t("showPassword")}
              className="absolute end-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[9px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 transition-colors"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <div>
            <label htmlFor="setup-confirm" className="sr-only">
              {t("confirmPassword")}
            </label>
            <input
              id="setup-confirm"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder={t("confirmPassword")}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (formError) setFormError("");
              }}
              className={fieldClasses()}
            />
          </div>

          {formError && (
            <div className="p-3 rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
              <FieldError className="mt-0">{formError}</FieldError>
            </div>
          )}

          <div className="pt-1.5 space-y-3">
            <button type="submit" disabled={isSubmitting} className={primaryBtnClass}>
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>{t("creatingAccount")}</span>
                </>
              ) : (
                <>
                  <span>{t("createSuperAdminEnter")}</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2.2] shrink-0" aria-hidden="true" />
                </>
              )}
            </button>

            <Link to="/login/voter" className={secondaryBtnClass}>
              Switch to Voter Portal
            </Link>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSignIn} className="space-y-3.5 text-start" noValidate>
          <div>
            <label htmlFor="admin-username" className="sr-only">
              {t("username")}
            </label>
            <input
              id="admin-username"
              type="text"
              autoComplete="username"
              placeholder={language === "EN" ? "Administrator username" : t("enterUsername")}
              value={username}
              disabled={dbUnavailable}
              aria-invalid={Boolean(formError && !username.trim()) || undefined}
              onChange={(e) => {
                setUsername(e.target.value);
                if (formError) setFormError("");
              }}
              className={fieldClasses(Boolean(formError && !username.trim()))}
            />
          </div>

          <div className="relative">
            <label htmlFor="admin-password" className="sr-only">
              {t("password")}
            </label>
            <input
              id="admin-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder={language === "EN" ? "Password" : t("enterPassword")}
              value={password}
              disabled={dbUnavailable}
              aria-invalid={Boolean(formError && !password.trim()) || undefined}
              onChange={(e) => {
                setPassword(e.target.value);
                if (formError) setFormError("");
              }}
              className={`${fieldClasses(Boolean(formError && !password.trim()))} pe-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t("hidePassword") : t("showPassword")}
              className="absolute end-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[9px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 transition-colors"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
              <FieldError className="mt-0">{formError}</FieldError>
            </div>
          )}

          <div className="pt-1.5 space-y-3">
            <button
              type="submit"
              disabled={isSubmitting || dbUnavailable || setupStatus.loading}
              className={primaryBtnClass}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>{t("signingIn")}</span>
                </>
              ) : (
                <>
                  <span>{language === "EN" ? "Sign in to dashboard" : t("enterAdminConsole")}</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2.2] shrink-0" aria-hidden="true" />
                </>
              )}
            </button>

            <Link to="/login/voter" className={secondaryBtnClass}>
              Switch to Voter Portal
            </Link>
          </div>
        </form>
      )}
    </AuthCardShell>
  );
};

export default AdminLoginPage;
