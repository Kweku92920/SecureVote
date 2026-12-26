import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Globe,
} from "lucide-react";
import { languages, useLanguage } from "../context/LanguageContext";
import { api, setAuthToken } from "../lib/api";
import { getRoleHomePath } from "../lib/permissions";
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

  const isSetupMode = !setupStatus.loading && setupStatus.dbConfigured && setupStatus.dbReachable && setupStatus.needsSetup;
  const dbUnavailable = !setupStatus.loading && (!setupStatus.dbConfigured || !setupStatus.dbReachable);

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] grid grid-cols-1 lg:grid-cols-12">
      {/* Left Architectural Editorial Panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[#0f172a] text-white p-10 xl:p-12 flex-col justify-between border-r border-slate-800/80">
        <img
          src="/images/admin-portal-hero.jpg"
          alt="Minimalist contemporary institutional atrium with dark slate columns and linear skylight"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#090e1a]/95 via-[#090e1a]/62 to-[#090e1a]/55"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3 self-start">
          <BrandLogo size="md" />
          <div className="flex items-center gap-2.5">
            <span className="text-[17px] font-bold tracking-[-0.02em] text-white whitespace-nowrap">
              SecureVote
            </span>
            <span className="h-4 w-px bg-white/25" aria-hidden="true" />
            <span className="text-[12.5px] font-medium text-slate-200/85 whitespace-nowrap">
              Admin Portal
            </span>
          </div>
        </div>

        <div className="relative z-10 space-y-7 max-w-md">
          <div className="space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-300/90">
              Election Administration
            </p>
            <h2 className="text-[30px] xl:text-[34px] font-bold leading-[1.14] tracking-[-0.025em] text-white [text-wrap:balance]">
              Ballot management and certified tallies.
            </h2>
            <p className="text-[14.5px] text-slate-200/85 leading-relaxed">
              Manage elections, candidate slates, voter eligibility, and audit records from a restricted administrative console.
            </p>
          </div>

          <dl className="divide-y divide-white/15 border-t border-white/15 text-[13px] text-slate-200/90">
            <div className="py-3 flex items-baseline gap-3.5">
              <dt className="font-mono text-[11px] text-slate-300/70 tabular-nums shrink-0">01</dt>
              <dd>Role-based access for administrators and observers</dd>
            </div>
            <div className="py-3 flex items-baseline gap-3.5">
              <dt className="font-mono text-[11px] text-slate-300/70 tabular-nums shrink-0">02</dt>
              <dd>Recorded audit trail for sign-ins and configuration edits</dd>
            </div>
            <div className="py-3 flex items-baseline gap-3.5">
              <dt className="font-mono text-[11px] text-slate-300/70 tabular-nums shrink-0">03</dt>
              <dd>Isolated from the voter ballot submission environment</dd>
            </div>
          </dl>
        </div>
      </aside>

      {/* Right Admin Sign-In Form */}
      <main className="lg:col-span-7 flex flex-col min-h-[100dvh] bg-[var(--sv-bg)]">
        <header className="h-16 px-4 sm:px-8 flex items-center justify-between gap-3 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]">
          <div className="flex items-center gap-2.5 min-w-0 lg:invisible">
            <BrandLogo size="sm" className="shrink-0" />
            <span className="text-[15.5px] font-bold tracking-[-0.02em] text-[var(--sv-text)] truncate">
              SecureVote
            </span>
            <span className="hidden sm:inline-block h-3.5 w-px bg-[var(--sv-border-strong)]" aria-hidden="true" />
            <span className="hidden sm:inline-block text-[12px] font-medium text-[var(--sv-text-muted)] whitespace-nowrap">
              Admin Portal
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
                {isSetupMode ? "First-Time Setup" : "Election Administration"}
              </p>
              <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] text-[var(--sv-text)] leading-[1.15]">
                {isSetupMode ? "Create Super Admin" : "Admin Sign In"}
              </h1>
              <p className="text-[14.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                {isSetupMode
                  ? "Initialize the primary administrator account for this workspace."
                  : "Restricted access for authorized election officials."}
              </p>
            </div>

            {dbUnavailable && (
              <div
                role="alert"
                className="p-4 rounded-[12px] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-border)] text-left space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[var(--sv-warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--sv-warning-text)]">
                      {!setupStatus.dbConfigured ? "Database not configured" : "Database connection unavailable"}
                    </p>
                    <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                      {setupStatus.message ||
                        "Verify the DATABASE_URL environment variable and retry."}
                    </p>
                  </div>
                </div>
                <div className="pl-6.5">
                  <button
                    type="button"
                    onClick={loadSetupStatus}
                    className="text-[12.5px] font-semibold text-[var(--sv-warning-text)] underline underline-offset-2 hover:opacity-80"
                  >
                    Retry connection
                  </button>
                </div>
              </div>
            )}

            <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[16px] p-6 sm:p-8 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(15,23,42,0.08)]">
              {isSetupMode ? (
                <form onSubmit={handleInitialSetup} className="space-y-4 text-start" noValidate>
                  <div>
                    <Label htmlFor="setup-name">{t("fullName")}</Label>
                    <Input
                      id="setup-name"
                      type="text"
                      autoComplete="name"
                      placeholder="Full name"
                      value={fullName}
                      invalid={Boolean(formError && fullName.trim().length < 2)}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11.5 rounded-[10px]"
                    />
                  </div>

                  <div>
                    <Label htmlFor="setup-username">{t("username")}</Label>
                    <Input
                      id="setup-username"
                      type="text"
                      autoComplete="username"
                      placeholder="Username"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11.5 rounded-[10px]"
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
                        className="h-11.5 pe-11 rounded-[10px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute end-2 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors"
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
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11.5 rounded-[10px]"
                    />
                  </div>

                  {formError && (
                    <div className="p-3 rounded-[10px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
                      <FieldError className="mt-0">{formError}</FieldError>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="dark"
                    size="lg"
                    loading={isSubmitting}
                    className="w-full h-12 rounded-[10px] mt-1 !shadow-none"
                  >
                    {isSubmitting ? "Creating account..." : "Create Account"}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleSignIn} className="space-y-5 text-start" noValidate>
                  <div>
                    <Label htmlFor="admin-username">Username</Label>
                    <Input
                      id="admin-username"
                      type="text"
                      autoComplete="username"
                      placeholder="Enter username"
                      value={username}
                      disabled={dbUnavailable}
                      invalid={Boolean(formError && !username.trim())}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (formError) setFormError("");
                      }}
                      className="h-11.5 rounded-[10px]"
                    />
                  </div>

                  <div>
                    <Label htmlFor="admin-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="admin-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="Enter password"
                        value={password}
                        disabled={dbUnavailable}
                        invalid={Boolean(formError && !password.trim())}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (formError) setFormError("");
                        }}
                        className="h-11.5 pe-11 rounded-[10px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute end-2 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <div className="p-3 rounded-[10px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
                      <FieldError className="mt-0">{formError}</FieldError>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="dark"
                    size="lg"
                    loading={isSubmitting}
                    disabled={dbUnavailable || setupStatus.loading}
                    className="w-full h-12 rounded-[10px] !shadow-none"
                  >
                    {isSubmitting ? "Signing in..." : "Sign In"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>

        <footer className="px-4 sm:px-8 py-4 border-t border-[var(--sv-border)] bg-[var(--sv-surface)] flex flex-col sm:flex-row items-center justify-between gap-2 text-[12.5px] text-[var(--sv-text-muted)]">
          <span>&copy; {currentYear} SecureVote</span>
          <Link
            to="/login/voter"
            className="font-medium text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] transition-colors"
          >
            Voter Login
          </Link>
        </footer>
      </main>
    </div>
  );
};

export default AdminLoginPage;
