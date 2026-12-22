import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  ShieldCheck,
  KeyRound,
  ArrowLeft,
  ArrowRight,
  Globe,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Sparkles,
} from "lucide-react";
import { languages, useLanguage } from "../context/LanguageContext";
import { api } from "../lib/api";
import { Button, FieldError, Input, Label, Select } from "../components/ui";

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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    if (!secretCode.trim()) {
      setFormError("Please enter your one-time voter secret code.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await api.post("/auth/voter", { secretCode: secretCode.trim() });
      onLogin(response.user);
      toast.success("Welcome! Your ballot is ready.");
      navigate("/voter");
    } catch (error) {
      setFormError(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-text)] grid grid-cols-1 lg:grid-cols-12">
      {/* Vibrant Voter Illustration Left Panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-gradient-to-br from-indigo-900 via-violet-900 to-indigo-950 text-white p-10 xl:p-12 flex-col justify-between">
        <img
          src="/images/voter-login.jpg"
          alt="Illustrated ballot envelope opening with colorful ribbons and emerald checkmarks"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55 mix-blend-lighten"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-indigo-950/95 via-indigo-950/45 to-violet-950/65"
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={() => navigate("/")}
          className="relative z-10 inline-flex items-center gap-2.5 text-[17px] font-extrabold tracking-[-0.025em] text-white self-start"
        >
          <span className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-cyan-400 to-emerald-400 text-indigo-950 flex items-center justify-center shrink-0 shadow-md">
            <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
          </span>
          SecureVote
        </button>

        <div className="relative z-10 space-y-5 max-w-sm">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm border border-white/20 text-[12px] font-semibold text-cyan-200">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Official Voter Portal
          </span>
          <h2 className="text-[32px] xl:text-[36px] font-extrabold leading-[1.1] tracking-[-0.03em] text-white">
            Your voice makes the future happen.
          </h2>
          <p className="text-[15px] text-indigo-100/90 leading-relaxed">
            Every ballot is private, fast, and verified instantly with a personal receipt code when you finish.
          </p>

          <ul className="space-y-3 pt-2 text-[13.5px] text-indigo-100">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Cast your vote in under a minute on any device</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Single-use access code locks automatically after voting</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Instant confirmation receipt with unique hash</span>
            </li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-[12.5px] text-indigo-200/80">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Private, encrypted ballot session</span>
        </div>
      </aside>

      {/* Right Voter Sign-In Form */}
      <main className="lg:col-span-7 flex flex-col min-h-screen sv-hero-mesh">
        <header className="h-16 px-5 sm:px-8 flex items-center justify-between gap-4 border-b border-[var(--sv-border)] bg-[var(--sv-surface)]/80 backdrop-blur-md">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--sv-text-secondary)] hover:text-[var(--sv-indigo)] transition-colors"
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
          <div className="w-full max-w-[440px] space-y-6 sv-animate-slide-up">
            {/* Mobile brand mark */}
            <div className="lg:hidden flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
              <span className="text-[17px] font-extrabold tracking-[-0.025em]">SecureVote</span>
            </div>

            <div className="space-y-2 text-left">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[12px] font-bold">
                Voter Check-In
              </span>
              <h1 className="text-[28px] sm:text-[32px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] leading-tight">
                Ready to cast your vote?
              </h1>
              <p className="text-[15px] text-[var(--sv-text-secondary)]">
                Enter your personal secret code to unlock your active ballot.
              </p>
            </div>

            <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[20px] p-6 sm:p-7 shadow-[var(--sv-shadow-card-hover)]">
              <form onSubmit={handleSubmit} className="space-y-5 text-left" noValidate>
                <div>
                  <Label htmlFor="voter-secret-code">{t("secretCode")}</Label>
                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 text-[var(--sv-indigo)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                      className="h-12 pl-10 pr-11 font-mono text-[15px] font-semibold tracking-wider tabular-nums uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCode((v) => !v)}
                      aria-label={showCode ? "Hide access code" : "Show access code"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors"
                    >
                      {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-2.5 leading-relaxed">
                    Find this code on your printed voter card or invitation message.
                  </p>
                </div>

                {formError && (
                  <div className="p-3.5 rounded-[12px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)]">
                    <FieldError className="mt-0">{formError}</FieldError>
                  </div>
                )}

                <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
                  {isSubmitting ? t("signingIn") : "Unlock my ballot"}
                  {!isSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </Button>
              </form>
            </div>

            <div className="flex items-center justify-center gap-2 text-[12.5px] text-[var(--sv-text-muted)]">
              <Lock className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>Your choices remain strictly confidential</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default VoterLoginPage;
