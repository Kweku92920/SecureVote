import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Globe,
  BarChart3,
  KeyRound,
  UserCog,
} from "lucide-react";
import { languages, useLanguage } from "../context/LanguageContext";
import { api } from "../lib/api";
import { Button, FieldError, Input, Label, Select } from "../components/ui";

/**
 * Dedicated Administrator-only sign-in page (/login/admin).
 * Intentionally kept completely separate from Voter authentication.
 */
const AdminLoginPage = ({ onLogin }) => {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    if (!username.trim() || !password.trim()) {
      setFormError("Please enter both your administrator username and password.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await api.post("/auth/admin", { username: username.trim(), password });
      onLogin(response.user);
      toast.success("Signed in to Election Command Center.");
      navigate(response.user?.roleType === "Viewer" ? "/admin/results" : "/admin");
    } catch (error) {
      setFormError(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-text)] grid grid-cols-1 lg:grid-cols-12">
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

        <button
          type="button"
          onClick={() => navigate("/")}
          className="relative z-10 inline-flex items-center gap-2.5 text-[17px] font-extrabold tracking-[-0.025em] text-white self-start"
        >
          <span className="w-8 h-8 rounded-[10px] bg-white text-[#0b1026] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
          </span>
          SecureVote
        </button>

        <div className="relative z-10 space-y-5 max-w-sm">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[12px] font-semibold text-cyan-300">
            <UserCog className="w-3.5 h-3.5" aria-hidden="true" />
            Administrator Portal
          </span>
          <h2 className="text-[30px] xl:text-[34px] font-extrabold leading-[1.12] tracking-[-0.03em] text-white">
            Election Command Center.
          </h2>
          <p className="text-[14.5px] text-slate-300 leading-relaxed">
            Configure schedules, verify voter rosters, monitor live election tallies, and maintain a complete audit trail.
          </p>

          <ul className="space-y-3 pt-2 text-[13.5px] text-slate-200">
            <li className="flex items-start gap-2.5">
              <BarChart3 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Real-time polling dashboards with automatic race updates</span>
            </li>
            <li className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Role-based access controls for admins and observers</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Full login and administrative event audit history</span>
            </li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-[12.5px] text-slate-400">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Authorized staff access only</span>
        </div>
      </aside>

      {/* Right Admin Form */}
      <main className="lg:col-span-7 flex flex-col min-h-screen bg-[var(--sv-bg)]">
        <header className="h-16 px-5 sm:px-8 flex items-center justify-between gap-4 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Home</span>
          </button>

          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--sv-text-muted)]" aria-hidden="true" />
            <Select
              aria-label={t("language")}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-9 text-[13px] w-auto pr-7"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </Select>
          </div>
        </header>

        <div className="flex-1 flex items-center justify-center p-5 sm:p-8">
          <div className="w-full max-w-[430px] space-y-6 sv-animate-slide-up">
            <div className="lg:hidden flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-[10px] bg-slate-900 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
              <span className="text-[17px] font-extrabold tracking-[-0.025em]">SecureVote Admin</span>
            </div>

            <div className="space-y-2 text-left">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 dark:bg-slate-800 text-cyan-300 text-[12px] font-bold">
                <Lock className="w-3 h-3" aria-hidden="true" />
                Console Authentication
              </span>
              <h1 className="text-[28px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] leading-tight">
                Administrator sign in
              </h1>
              <p className="text-[14.5px] text-[var(--sv-text-secondary)]">
                Enter your staff credentials to manage elections, voters, and live results.
              </p>
            </div>

            <div className="bg-[var(--sv-surface)] border border-[var(--sv-border-strong)] rounded-[20px] p-6 sm:p-7 shadow-[var(--sv-shadow-card)]">
              <form onSubmit={handleSubmit} className="space-y-4 text-left" noValidate>
                <div>
                  <Label htmlFor="admin-username">{t("username")}</Label>
                  <Input
                    id="admin-username"
                    type="text"
                    autoComplete="username"
                    placeholder="system_admin"
                    value={username}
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
                      placeholder="Enter password"
                      value={password}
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

                <Button type="submit" variant="dark" size="lg" loading={isSubmitting} className="w-full mt-1">
                  {isSubmitting ? t("signingIn") : "Enter admin console"}
                  {!isSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </Button>
              </form>
            </div>

            <div className="flex items-center justify-center gap-2 text-[12.5px] text-[var(--sv-text-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
              <span>All administrator logins are recorded in the audit trail</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default AdminLoginPage;
