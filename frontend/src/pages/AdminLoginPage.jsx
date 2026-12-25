import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Globe,
  BarChart3,
  KeyRound,
  UserCog,
  Database,
  AlertTriangle,
  UserPlus,
} from "lucide-react";
import { languages, useLanguage } from "../context/LanguageContext";
import { api, setAuthToken } from "../lib/api";
import { Button, FieldError, Input, Label, Select } from "../components/ui";
import BrandLogo from "../components/BrandLogo";

/**
 * Dedicated Administrator-only sign-in & first-run setup page (/login/admin).
 * Intentionally kept completely separate from Voter authentication.
 */
const AdminLoginPage = ({ onLogin }) => {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();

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
      navigate(response.user?.roleType === "Viewer" ? "/admin/results" : "/admin", { replace: true });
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

  const isSetupMode = !setupStatus.loading && setupStatus.dbConfigured && setupStatus.dbReachable && setupStatus.needsSetup;
  const dbUnavailable = !setupStatus.loading && (!setupStatus.dbConfigured || !setupStatus.dbReachable);

  return (
    <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] grid grid-cols-1 lg:grid-cols-12">
      {/* Sharp Midnight Command-Center Left Panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[#0b1026] text-white p-10 xl:p-12 flex-col justify-between">
        <img
          src="/images/admin-portal.jpg"
          alt="Isometric translucent election analytics command center layers"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-70"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0b1026] via-[#0b1026]/55 to-[#0b1026]/70"
          aria-hidden="true"
        />

        <div className="relative z-10 inline-flex items-center gap-2.5 text-[17px] font-extrabold tracking-[-0.025em] text-white self-start">
          <BrandLogo size="md" />
          SecureVote
        </div>

        <div className="relative z-10 space-y-5 max-w-sm">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[12px] font-semibold text-cyan-300">
            <UserCog className="w-3.5 h-3.5" aria-hidden="true" />
            {t("adminPortal")}
          </span>
          <h2 className="text-[30px] xl:text-[34px] font-extrabold leading-[1.12] tracking-[-0.03em] text-white">
            {t("adminHeroTitle")}
          </h2>
          <p className="text-[14.5px] text-slate-300 leading-relaxed">
            {t("adminHeroDesc")}
          </p>

          <ul className="space-y-3 pt-2 text-[13.5px] text-slate-200">
            <li className="flex items-start gap-2.5">
              <BarChart3 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Real-time polling dashboards with live database sync</span>
            </li>
            <li className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Role-based access controls for admins and observers</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Database className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Persistent MongoDB Atlas storage with zero demo data</span>
            </li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-[12.5px] text-slate-400">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Authorized staff access only</span>
        </div>
      </aside>

      {/* Right Admin Form */}
      <main className="lg:col-span-7 flex flex-col min-h-[100dvh] bg-[var(--sv-bg)]">
        <header className="h-16 px-3.5 sm:px-8 flex items-center justify-between gap-2.5 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]">
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo size="sm" className="lg:hidden shrink-0" />
            <span className="text-[14px] font-bold text-[var(--sv-text)] truncate">
              SecureVote {t("admin")}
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

        <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-[440px] space-y-5 sv-animate-slide-up">
            <div className="space-y-2 text-start">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 dark:bg-slate-800 text-cyan-300 text-[12px] font-bold">
                {isSetupMode ? <UserPlus className="w-3 h-3" aria-hidden="true" /> : <Lock className="w-3 h-3" aria-hidden="true" />}
                {isSetupMode ? t("firstTimeSetup") : t("consoleAuth")}
              </span>
              <h1 className="text-[24px] sm:text-[28px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] leading-tight">
                {isSetupMode ? t("createSuperAdmin") : t("adminSignInTitle")}
              </h1>
              <p className="text-[14px] sm:text-[14.5px] text-[var(--sv-text-secondary)]">
                {isSetupMode ? t("adminSetupDesc") : t("adminSignInDesc")}
              </p>
            </div>

            {dbUnavailable && (
              <div
                role="alert"
                className="p-4 rounded-[16px] bg-amber-500/10 border border-amber-500/35 text-left space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-[13.5px] font-bold text-amber-800 dark:text-amber-200">
                      {!setupStatus.dbConfigured ? "Cloud MongoDB not connected" : "Unable to reach MongoDB"}
                    </p>
                    <p className="text-[12.5px] text-amber-900/80 dark:text-amber-100/80 leading-relaxed">
                      {setupStatus.message ||
                        "Add your MongoDB Atlas connection string as the DATABASE_URL environment variable, then retry."}
                    </p>
                  </div>
                </div>
                <div className="pl-7">
                  <button
                    type="button"
                    onClick={loadSetupStatus}
                    className="text-[12.5px] font-semibold text-amber-800 dark:text-amber-300 underline hover:opacity-80"
                  >
                    {t("retryConnection")}
                  </button>
                </div>
              </div>
            )}

            <div className="bg-[var(--sv-surface)] border border-[var(--sv-border-strong)] rounded-[20px] p-5 sm:p-7 shadow-[var(--sv-shadow-card)]">
              {isSetupMode ? (
                <form onSubmit={handleInitialSetup} className="space-y-4 text-left" noValidate>
                  <div>
                    <Label htmlFor="setup-name">{t("fullName")}</Label>
                    <Input
                      id="setup-name"
                      type="text"
                      autoComplete="name"
                      placeholder={t("enterFullName")}
                      value={fullName}
                      invalid={Boolean(formError && fullName.trim().length < 2)}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11"
                    />
                  </div>

                  <div>
                    <Label htmlFor="setup-username">{t("username")}</Label>
                    <Input
                      id="setup-username"
                      type="text"
                      autoComplete="username"
                      placeholder={t("enterUsername")}
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11"
                    />
                  </div>

                  <div>
                    <Label htmlFor="setup-password">{t("password")}</Label>
                    <div className="relative">
                      <Input
                        id="setup-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Minimum 8 characters"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (formError) setFormError("");
                        }}
                        className="h-11 pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="setup-confirm">{t("confirmPassword")}</Label>
                    <Input
                      id="setup-confirm"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder={t("confirmPassword")}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11"
                    />
                  </div>

                  {formError && (
                    <div className="p-3.5 rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
                      <FieldError className="mt-0">{formError}</FieldError>
                    </div>
                  )}

                  <Button type="submit" variant="dark" size="lg" loading={isSubmitting} className="w-full mt-1">
                    {isSubmitting ? t("creatingAccount") : t("createSuperAdminEnter")}
                    {!isSubmitting && <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleSignIn} className="space-y-4 text-start" noValidate>
                  <div>
                    <Label htmlFor="admin-username">{t("username")}</Label>
                    <Input
                      id="admin-username"
                      type="text"
                      autoComplete="username"
                      placeholder={t("enterUsername")}
                      value={username}
                      disabled={dbUnavailable}
                      invalid={Boolean(formError && !username.trim())}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11"
                    />
                  </div>

                  <div>
                    <Label htmlFor="admin-password">{t("password")}</Label>
                    <div className="relative">
                      <Input
                        id="admin-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder={t("enterPassword")}
                        value={password}
                        disabled={dbUnavailable}
                        invalid={Boolean(formError && !password.trim())}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (formError) setFormError("");
                        }}
                        className="h-11 pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <div className="p-3.5 rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
                      <FieldError className="mt-0">{formError}</FieldError>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="dark"
                    size="lg"
                    loading={isSubmitting}
                    disabled={dbUnavailable || setupStatus.loading}
                    className="w-full mt-1"
                  >
                    {isSubmitting ? t("signingIn") : t("enterAdminConsole")}
                    {!isSubmitting && <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />}
                  </Button>
                </form>
              )}
            </div>

            <div className="flex items-center justify-center gap-2 text-[12.5px] text-[var(--sv-text-muted)] text-center">
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
              <span>{t("adminAuditNote")}</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default AdminLoginPage;
