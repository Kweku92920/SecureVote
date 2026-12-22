import React from "react";
import { useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  ArrowRight,
  Lock,
  UserCheck,
  BarChart3,
  Globe,
  Sparkles,
  CheckCircle2,
  Zap,
} from "lucide-react";
import { Button } from "../components/ui";

const features = [
  {
    icon: ShieldCheck,
    color: "bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300",
    bar: "from-indigo-500 to-violet-600",
    title: "Duplicate-vote protection",
    description:
      "Every voter credential is unique and automatically retired the instant a complete ballot is cast.",
  },
  {
    icon: Lock,
    color: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300",
    bar: "from-emerald-500 to-teal-500",
    title: "Private, verifiable receipts",
    description:
      "Receive a cryptographic receipt hash immediately after voting to confirm your ballot without exposing your choices.",
  },
  {
    icon: BarChart3,
    color: "bg-cyan-100 text-cyan-600 dark:bg-cyan-500/20 dark:text-cyan-300",
    bar: "from-cyan-500 to-blue-500",
    title: "Live real-time tallying",
    description:
      "Watch animated race bars, turnout rings, and leader highlights update automatically as votes arrive.",
  },
  {
    icon: Globe,
    color: "bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300",
    bar: "from-amber-400 to-orange-500",
    title: "Built for every voter",
    description:
      "Crisp, mobile-friendly design with multi-language support, keyboard navigation, and unmistakable selection feedback.",
  },
];

const steps = [
  {
    num: "01",
    color: "from-indigo-500 to-violet-600",
    title: "Grab your voter code",
    description:
      "Administrators register eligible voters and share a personal single-use access code or printable voter card.",
  },
  {
    num: "02",
    color: "from-cyan-500 to-blue-500",
    title: "Pick your leaders",
    description:
      "Walk through every open position step by step with colorful candidate cards and a clear review screen.",
  },
  {
    num: "03",
    color: "from-emerald-500 to-teal-500",
    title: "Celebrate & save receipt",
    description:
      "Confirm once, enjoy instant verification with a printable receipt hash, and watch the election unfold.",
  },
];

const SecureVoteLandingPage = ({ onGetStarted }) => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col">
      {/* Crisp 3-zone Top Navigation */}
      <header className="sticky top-0 z-40 h-16 bg-[var(--sv-surface)]/90 backdrop-blur-md border-b border-[var(--sv-border)]">
        <div className="max-w-6xl mx-auto h-full px-5 sm:px-8 flex items-center justify-between gap-8">
          <a
            href="/"
            className="flex items-center gap-2.5 text-[17px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] whitespace-nowrap shrink-0"
          >
            <span className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center shrink-0 shadow-[0_6px_16px_-6px_rgba(79,70,229,0.65)]">
              <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
            SecureVote
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-[14px] font-semibold text-[var(--sv-text-secondary)]"
          >
            <a href="#features" className="hover:text-[var(--sv-indigo)] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[var(--sv-indigo)] transition-colors whitespace-nowrap shrink-0">
              How it works
            </a>
            <button
              type="button"
              onClick={() => navigate("/login/admin")}
              className="hover:text-[var(--sv-indigo)] transition-colors whitespace-nowrap shrink-0"
            >
              Admin console
            </button>
          </nav>

          <Button size="sm" onClick={onGetStarted}>
            Vote now
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <main className="flex-1">
        {/* Vibrant 2-column Hero */}
        <section className="sv-hero-mesh border-b border-[var(--sv-border)]">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            <div className="lg:col-span-6 space-y-6 text-left">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-indigo-500/20 border border-indigo-200/80 dark:border-indigo-500/30 text-[12.5px] font-bold text-indigo-700 dark:text-indigo-300 shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                Trusted, joyful digital elections
              </span>

              <h1 className="text-[clamp(2.4rem,5vw,3.75rem)] font-extrabold leading-[1.06] tracking-[-0.035em] text-[var(--sv-text)] max-w-xl">
                Every voice counts. Make yours{" "}
                <span className="sv-gradient-text">impossible to miss.</span>
              </h1>

              <p className="text-[16.5px] sm:text-[17.5px] text-[var(--sv-text-secondary)] leading-relaxed max-w-lg">
                Cast your ballot in seconds with a personal access code, track live election momentum, and get instant verified receipt proof.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Button size="lg" onClick={onGetStarted}>
                  Cast your ballot
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => navigate("/login/admin")}
                >
                  Admin portal
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-[13px] font-semibold text-[var(--sv-text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                  Single-use codes
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                  Live vote tallies
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-violet-500" aria-hidden="true" />
                  Verified receipts
                </span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-[24px] overflow-hidden border-2 border-white dark:border-indigo-500/30 shadow-[0_24px_60px_-18px_rgba(79,70,229,0.28)] bg-[#f6f8ff]">
                <img
                  src="/images/voter-hero.jpg"
                  alt="Diverse smiling voters casting glowing ballots into a futuristic ballot box"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover aspect-[4/3]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Vibrant Capabilities Grid */}
        <section id="features" className="max-w-6xl mx-auto px-5 sm:px-8 py-20">
          <div className="max-w-xl mb-12 text-left space-y-2.5">
            <span className="text-[13px] font-bold text-indigo-600 dark:text-indigo-400">
              Designed for excitement & trust
            </span>
            <h2 className="text-[30px] sm:text-[36px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] leading-tight">
              Built to turn voters into enthusiastic participants
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="group relative bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[20px] overflow-hidden shadow-[var(--sv-shadow-card)] hover:shadow-[var(--sv-shadow-card-hover)] hover:-translate-y-0.5 transition-all duration-200 text-left"
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${feature.bar}`} aria-hidden="true" />
                  <div className="p-7 space-y-3.5">
                    <div className={`w-11 h-11 rounded-[14px] flex items-center justify-center ${feature.color}`}>
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-[18px] font-bold text-[var(--sv-text)]">{feature.title}</h3>
                    <p className="text-[14.5px] text-[var(--sv-text-secondary)] leading-relaxed">
                      {feature.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3-Step Colorful Process */}
        <section id="how-it-works" className="bg-[var(--sv-surface)] border-y border-[var(--sv-border)]">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-20">
            <div className="max-w-xl mb-12 text-left space-y-2.5">
              <span className="text-[13px] font-bold text-cyan-600 dark:text-cyan-400">
                Simple from start to finish
              </span>
              <h2 className="text-[30px] sm:text-[36px] font-extrabold tracking-[-0.03em] text-[var(--sv-text)] leading-tight">
                Three quick steps to make it official
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {steps.map((step) => (
                <div
                  key={step.num}
                  className="bg-[var(--sv-bg)] border border-[var(--sv-border)] rounded-[20px] p-6 text-left space-y-4"
                >
                  <span
                    className={`inline-flex items-center justify-center w-11 h-11 rounded-[14px] bg-gradient-to-br ${step.color} text-white font-mono text-[14px] font-bold tabular-nums shadow-sm`}
                  >
                    {step.num}
                  </span>
                  <h3 className="text-[18px] font-bold text-[var(--sv-text)]">{step.title}</h3>
                  <p className="text-[14px] text-[var(--sv-text-secondary)] leading-relaxed">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Vibrant Closing CTA */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 py-20">
          <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 text-white px-7 py-12 sm:px-14 sm:py-16 shadow-[0_24px_56px_-18px_rgba(79,70,229,0.5)] flex flex-col md:flex-row md:items-center md:justify-between gap-8">
            <div className="max-w-lg text-left space-y-3 relative z-10">
              <h2 className="text-[28px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-tight">
                Polls are open. Ready to dive in?
              </h2>
              <p className="text-[15.5px] text-indigo-100 leading-relaxed">
                Enter with your voter access code to cast your ballot right away, or sign into the separate administrator console.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0 relative z-10">
              <button
                type="button"
                onClick={onGetStarted}
                className="h-12 px-6 rounded-[14px] bg-white text-indigo-700 text-[14.5px] font-bold hover:bg-indigo-50 active:scale-[0.97] transition-all inline-flex items-center gap-2 whitespace-nowrap shadow-lg"
              >
                Enter voter portal
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--sv-border)] bg-[var(--sv-surface)]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px] text-[var(--sv-text-muted)]">
          <span className="font-semibold text-[var(--sv-text-secondary)]">SecureVote Election Platform</span>
          <div className="flex items-center gap-6 font-semibold">
            <button
              type="button"
              onClick={() => navigate("/login/voter")}
              className="hover:text-[var(--sv-indigo)] transition-colors"
            >
              Voter portal
            </button>
            <button
              type="button"
              onClick={() => navigate("/login/admin")}
              className="hover:text-[var(--sv-indigo)] transition-colors"
            >
              Admin console
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default SecureVoteLandingPage;