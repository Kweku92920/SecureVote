import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock, KeyRound, Laptop, ShieldAlert } from "lucide-react";
import { api } from "../lib/api";
import BrandLogo from "../components/BrandLogo";
import { Button, FieldError, Input, Label } from "../components/ui";

const DeviceEnrollPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCode = searchParams.get("code") || "";

  const [code, setCode] = useState(initialCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null); // { device, active, message }
  const autoTriedRef = useRef(false);

  const submitCode = useCallback(async (rawCode) => {
    const clean = String(rawCode || "").trim().toUpperCase();
    if (!clean) {
      setError("Enter the enrollment code provided by your election administrator.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const response = await api.post(
        "/devices/enroll",
        { code: clean },
        { skipAuthRedirect: true }
      );
      setResult(response);
    } catch (err) {
      setError(err.message || "Could not enroll this device.");
    } finally {
      setSubmitting(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode && !autoTriedRef.current) {
      autoTriedRef.current = true;
      submitCode(initialCode);
    }
  }, [initialCode, submitCode]);

  const handleSubmit = (e) => {
    e.preventDefault();
    submitCode(code);
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
      <header className="h-16 px-4 sm:px-8 flex items-center justify-between border-b border-[var(--sv-border)] bg-[var(--sv-surface)]">
        <button
          type="button"
          onClick={() => navigate("/login/voter")}
          className="inline-flex items-center gap-2.5 rounded-lg"
        >
          <BrandLogo size="sm" />
          <span className="text-[15.5px] font-bold tracking-[-0.02em] text-[var(--sv-text)]">
            SecureVote
          </span>
        </button>
        <span className="text-[12px] font-medium text-[var(--sv-text-muted)]">
          Device Authorization
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-[440px] space-y-6">
          <div className="space-y-1.5 text-center">
            <div className="w-12 h-12 mx-auto rounded-[12px] bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-3">
              <Laptop className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.02em] text-[var(--sv-text)]">
              Authorize voting device
            </h1>
            <p className="text-[14px] text-[var(--sv-text-secondary)] leading-relaxed">
              Bind this browser to a registered SecureVote device using a one-time enrollment code issued by an administrator.
            </p>
          </div>

          <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[16px] p-6 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(15,23,42,0.08)]">
            {result ? (
              <div className="space-y-5 text-center py-1">
                <div
                  className={`w-12 h-12 mx-auto rounded-[12px] flex items-center justify-center ${
                    result.active
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {result.active ? (
                    <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                  ) : (
                    <Clock className="w-6 h-6" aria-hidden="true" />
                  )}
                </div>

                <div className="space-y-2">
                  <h2 className="text-[18px] font-bold text-[var(--sv-text)]">
                    {result.active ? "Device authorized" : "Awaiting admin approval"}
                  </h2>
                  <p className="text-[13.5px] font-medium text-[var(--sv-text)]">
                    {result.device?.name}
                  </p>
                  <p className="text-[13px] text-[var(--sv-text-secondary)] leading-relaxed">
                    {result.message}
                  </p>
                </div>

                <Button
                  type="button"
                  onClick={() => navigate("/login/voter")}
                  className="w-full justify-center"
                >
                  Go to voter portal
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div>
                  <Label htmlFor="device-enroll-code">One-time enrollment code</Label>
                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 text-[var(--sv-text-muted)] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <Input
                      id="device-enroll-code"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="DEV-XXXX-XXXX-XXXX"
                      value={code}
                      invalid={Boolean(error)}
                      onChange={(e) => {
                        setCode(e.target.value.toUpperCase());
                        if (error) setError("");
                      }}
                      className="h-11 ps-10 font-mono text-[14px] font-semibold tracking-wider uppercase"
                    />
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-[10px] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-border)] flex items-start gap-2.5"
                  >
                    <ShieldAlert className="w-4 h-4 text-[var(--sv-danger-text)] shrink-0 mt-0.5" aria-hidden="true" />
                    <FieldError className="mt-0">{error}</FieldError>
                  </div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  className="w-full justify-center"
                >
                  Authorize this device
                </Button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export default DeviceEnrollPage;
