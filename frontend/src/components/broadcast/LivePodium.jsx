import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Crown,
  Minus,
  Radio,
  Scale,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import RollingNumber from "./RollingNumber";

const getInitials = (name = "") => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const getPartyCode = (party = "") => {
  const clean = String(party || "").trim();
  if (!clean || /^independent$/i.test(clean)) return "IND";
  const words = clean
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(of|the|and|for|in)$/i.test(w));
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 4)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
};

const TIER_CONFIG = {
  1: {
    ordinal: "1st",
    orderClass: "order-1 md:order-2",
    widthClass: "w-full md:flex-[1.16] md:max-w-[390px]",
    ordinalClass:
      "text-[38px] sm:text-[48px] xl:text-[56px] bg-gradient-to-b from-[#fff3b8] via-[#e9bd4e] to-[#9b6e16]",
    ordinalGlow: "drop-shadow-[0_4px_18px_rgba(233,189,78,0.45)]",
    cardBorder: "border-[#e6be5a]",
    cardBg:
      "bg-gradient-to-b from-[#173255]/95 via-[#0f2440]/95 to-[#0a192e]/98 shadow-[0_18px_42px_-10px_rgba(0,0,0,0.85),0_0_32px_-8px_rgba(230,190,90,0.38)]",
    portraitBorder: "border-[#e6be5a]/80",
    partyCodeColor: "text-[#f2d06b]",
    barFill:
      "bg-gradient-to-r from-[#9e7320] via-[#e8c15d] to-[#fff0a8] shadow-[0_0_12px_rgba(232,193,93,0.45)]",
    barTrack: "border-[#e6be5a]/45 bg-[#081526]/90",
    tallyBg: "bg-[#071526]/95 border-t border-[#e6be5a]/30",
    tallyText: "text-white",
    stripColor: "bg-gradient-to-r from-[#b58420] via-[#ecc762] to-[#f8df8f]",
    pedestalHeightClass: "h-[118px] sm:h-[158px] lg:h-[192px] xl:h-[212px]",
    pedestalColors: {
      topLight: "#f7de8b",
      topDark: "#c79a2e",
      leftSide: "#a77c20",
      frontLight: "#e7be58",
      frontDark: "#8e6616",
      rightSide: "#7d5812",
      rim: "#fff3be",
      baseDark: "#5e410b",
      textFill: "#2a1b02",
      glowColor: "rgba(235, 192, 82, 0.34)",
    },
    avatarFallbackBg: "bg-gradient-to-br from-[#3b2e10] to-[#1a1508] text-[#f4d474]",
    beamGradient: "from-[#e9bd4e]/28 via-[#e9bd4e]/8 to-transparent",
    floorGlow: "bg-[#e9bd4e]/35",
  },
  2: {
    ordinal: "2nd",
    orderClass: "order-2 md:order-1",
    widthClass: "w-full md:flex-1 md:max-w-[332px]",
    ordinalClass:
      "text-[34px] sm:text-[42px] xl:text-[48px] bg-gradient-to-b from-[#f8fafc] via-[#cbd5e1] to-[#64748b]",
    ordinalGlow: "drop-shadow-[0_4px_14px_rgba(203,213,225,0.3)]",
    cardBorder: "border-[#cbd5e1]/85",
    cardBg:
      "bg-gradient-to-b from-[#172b47]/95 via-[#0f1f36]/95 to-[#0a1526]/98 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.8),0_0_22px_-10px_rgba(203,213,225,0.28)]",
    portraitBorder: "border-[#cbd5e1]/75",
    partyCodeColor: "text-slate-200",
    barFill:
      "bg-gradient-to-r from-[#64748b] via-[#cbd5e1] to-[#f1f5f9] shadow-[0_0_10px_rgba(203,213,225,0.35)]",
    barTrack: "border-slate-300/35 bg-[#081220]/90",
    tallyBg: "bg-[#071220]/95 border-t border-slate-300/20",
    tallyText: "text-slate-100",
    stripColor: "bg-gradient-to-r from-[#64748b] via-[#cbd5e1] to-[#e2e8f0]",
    pedestalHeightClass: "h-[82px] sm:h-[108px] lg:h-[130px] xl:h-[144px]",
    pedestalColors: {
      topLight: "#e5ecf4",
      topDark: "#94a3b8",
      leftSide: "#7a899d",
      frontLight: "#cfd9e5",
      frontDark: "#5d6b7e",
      rightSide: "#4d596b",
      rim: "#f8fafc",
      baseDark: "#384354",
      textFill: "#1e293b",
      glowColor: "rgba(203, 213, 225, 0.22)",
    },
    avatarFallbackBg: "bg-gradient-to-br from-[#2b3749] to-[#111824] text-slate-200",
    beamGradient: "from-slate-300/20 via-slate-300/6 to-transparent",
    floorGlow: "bg-slate-300/25",
  },
  3: {
    ordinal: "3rd",
    orderClass: "order-3 md:order-3",
    widthClass: "w-full md:flex-[0.95] md:max-w-[318px]",
    ordinalClass:
      "text-[32px] sm:text-[38px] xl:text-[44px] bg-gradient-to-b from-[#f3c6a0] via-[#c98452] to-[#77411d]",
    ordinalGlow: "drop-shadow-[0_4px_14px_rgba(201,132,82,0.35)]",
    cardBorder: "border-[#cf8e5f]/85",
    cardBg:
      "bg-gradient-to-b from-[#1a2942]/95 via-[#111d32]/95 to-[#0b1322]/98 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8),0_0_20px_-10px_rgba(207,142,95,0.28)]",
    portraitBorder: "border-[#cf8e5f]/75",
    partyCodeColor: "text-[#e5b085]",
    barFill:
      "bg-gradient-to-r from-[#7d4723] via-[#c98452] to-[#f0c098] shadow-[0_0_10px_rgba(201,132,82,0.35)]",
    barTrack: "border-[#cf8e5f]/40 bg-[#081220]/90",
    tallyBg: "bg-[#071220]/95 border-t border-[#cf8e5f]/25",
    tallyText: "text-slate-100",
    stripColor: "bg-gradient-to-r from-[#874d26] via-[#c98452] to-[#e9b68c]",
    pedestalHeightClass: "h-[52px] sm:h-[66px] lg:h-[78px] xl:h-[86px]",
    pedestalColors: {
      topLight: "#ecc09a",
      topDark: "#a6663a",
      leftSide: "#8c522a",
      frontLight: "#d08e5d",
      frontDark: "#6f3c1b",
      rightSide: "#5e3216",
      rim: "#f8dbc0",
      baseDark: "#45230e",
      textFill: "#2a1204",
      glowColor: "rgba(208, 142, 93, 0.24)",
    },
    avatarFallbackBg: "bg-gradient-to-br from-[#3a2213] to-[#1a0e07] text-[#e8b48a]",
    beamGradient: "from-[#d08e5d]/20 via-[#d08e5d]/6 to-transparent",
    floorGlow: "bg-[#d08e5d]/25",
  },
};

const PortraitFrame = ({ src, name, tier }) => {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      className={`relative w-[70px] h-[70px] sm:w-[80px] sm:h-[80px] xl:w-[88px] xl:h-[88px] rounded-[10px] border-2 ${tier.portraitBorder} overflow-hidden shrink-0 shadow-[0_6px_16px_rgba(0,0,0,0.45)]`}
    >
      {src && !imgError ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div
          className={`w-full h-full flex items-center justify-center font-extrabold text-[22px] sm:text-[26px] tracking-tight ${tier.avatarFallbackBg}`}
        >
          {getInitials(name)}
        </div>
      )}
    </div>
  );
};

const DeltaIndicator = ({ delta = 0 }) => {
  if (delta > 0) {
    return (
      <span
        className="inline-flex items-center gap-0.5 text-emerald-300 text-[11px] font-extrabold tabular-nums shrink-0"
        title={`Moved up ${delta} place${delta === 1 ? "" : "s"}`}
      >
        <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />+{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span
        className="inline-flex items-center gap-0.5 text-rose-300 text-[11px] font-extrabold tabular-nums shrink-0"
        title={`Moved down ${Math.abs(delta)} place${Math.abs(delta) === 1 ? "" : "s"}`}
      >
        <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center text-slate-500 text-[11px] shrink-0">
      <Minus className="w-3 h-3" aria-hidden="true" />
    </span>
  );
};

const SculptedPedestal = ({ rank, tier, behindLeader, hasVotes }) => {
  const c = tier.pedestalColors;
  const gradId = `pedestal-grad-${rank}`;

  return (
    <div className="relative hidden md:flex flex-col items-center w-[94%] -mt-[2px] select-none">
      {/* Subtle floor shadow pool */}
      <div
        aria-hidden="true"
        className={`absolute -bottom-3 inset-x-4 h-5 rounded-full blur-xl ${tier.floorGlow} pointer-events-none`}
      />

      {/* Beveled 3D octagonal metallic pedestal */}
      <div className={`relative w-full ${tier.pedestalHeightClass}`}>
        <svg
          viewBox="0 0 360 180"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="w-full h-full drop-shadow-[0_18px_24px_rgba(0,0,0,0.65)]"
        >
          <defs>
            <linearGradient id={`${gradId}-top`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={c.topDark} />
              <stop offset="48%" stopColor={c.topLight} />
              <stop offset="100%" stopColor={c.topDark} />
            </linearGradient>
            <linearGradient id={`${gradId}-front`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={c.frontLight} />
              <stop offset="55%" stopColor={c.frontDark} />
              <stop offset="100%" stopColor={c.baseDark} />
            </linearGradient>
            <linearGradient id={`${gradId}-left`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={c.leftSide} />
              <stop offset="100%" stopColor={c.baseDark} />
            </linearGradient>
            <linearGradient id={`${gradId}-right`} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={c.rightSide} />
              <stop offset="100%" stopColor={c.baseDark} />
            </linearGradient>
          </defs>

          {/* Top beveled deck */}
          <polygon points="34,0 326,0 356,22 4,22" fill={`url(#${gradId}-top)`} />
          {/* Crisp top edge specular highlight */}
          <line x1="6" y1="22" x2="354" y2="22" stroke={c.rim} strokeWidth="2.5" strokeOpacity="0.9" />

          {/* Chamfered left facet */}
          <polygon points="4,22 52,22 52,162 4,162" fill={`url(#${gradId}-left)`} />
          {/* Chamfered right facet */}
          <polygon points="308,22 356,22 356,162 308,162" fill={`url(#${gradId}-right)`} />
          {/* Main front brushed face */}
          <polygon points="52,22 308,22 308,162 52,162" fill={`url(#${gradId}-front)`} />

          {/* Inner specular edge vertical trims */}
          <line x1="52" y1="22" x2="52" y2="162" stroke={c.rim} strokeWidth="1.5" strokeOpacity="0.55" />
          <line x1="308" y1="22" x2="308" y2="162" stroke={c.baseDark} strokeWidth="1.5" strokeOpacity="0.6" />

          {/* Subtle stepped metallic plinth base */}
          <polygon points="0,162 360,162 360,180 0,180" fill={c.baseDark} />
          <line x1="0" y1="162" x2="360" y2="162" stroke={c.rim} strokeWidth="2" strokeOpacity="0.6" />
          <line x1="0" y1="179" x2="360" y2="179" stroke="#000000" strokeWidth="2" strokeOpacity="0.45" />
        </svg>

        {/* Pedestal Front Embossed Rank & Gap */}
        <div className="pointer-events-none absolute inset-x-0 top-[15%] bottom-[12%] flex flex-col items-center justify-center px-4 text-center">
          <span
            className={`font-extrabold leading-none tracking-[-0.03em] ${
              rank === 1
                ? "text-[34px] lg:text-[48px] xl:text-[54px]"
                : rank === 2
                  ? "text-[26px] lg:text-[36px] xl:text-[40px]"
                  : "text-[20px] lg:text-[26px]"
            }`}
            style={{
              color: c.textFill,
              textShadow: "0 1px 0 rgba(255,255,255,0.45)",
            }}
          >
            {tier.ordinal}
          </span>
          {rank > 1 && hasVotes && behindLeader > 0 && (
            <span
              className="mt-1 text-[10.5px] lg:text-[11.5px] font-extrabold tracking-[0.04em] tabular-nums whitespace-nowrap"
              style={{
                color: c.textFill,
                opacity: 0.85,
              }}
            >
              -{behindLeader.toLocaleString()} behind
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export const LivePodium = ({
  contenders = [],
  celebrateKey = 0,
  electionStatus = "active",
  leadSummary = null,
}) => {
  const topThree = contenders.slice(0, 3);
  const totalTopVotes = contenders.reduce((sum, c) => sum + (c.votes || 0), 0);
  const isElectionLive = String(electionStatus || "").toLowerCase() === "active";
  const isTiedLead = leadSummary?.status === "tied";
  const leaderRibbonText = !isElectionLive
    ? "WINNER"
    : isTiedLead
      ? "TIED LEAD"
      : "LEADING";
  const statusChipText = isElectionLive ? "LIVE" : "FINAL";

  const remainingOthersVotes = contenders
    .slice(3)
    .reduce((sum, c) => sum + (c.votes || 0), 0);

  if (topThree.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center p-8 text-center">
        <p className="text-[15px] font-semibold text-slate-300">
          No candidates registered for this position yet.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col justify-between gap-3 sm:gap-4 pt-2 pb-1">
      {/* Slim Real-Data Lead Margin Strip */}
      <div className="flex justify-center px-2 shrink-0">
        <div className="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4 py-1.5 rounded-[10px] border border-white/15 bg-[#0a182d]/85 text-[12.5px] sm:text-[13.5px] backdrop-blur-md">
          {leadSummary?.status === "tied" ? (
            <Scale className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
          ) : (
            <Crown className="w-4 h-4 text-[#f0cc69] shrink-0" aria-hidden="true" />
          )}
          <span className="font-extrabold text-white tracking-[-0.01em]">
            {leadSummary?.headline || "Live race tally"}
          </span>
          {leadSummary?.detail && (
            <>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="font-semibold text-slate-300 tabular-nums">
                {leadSummary.detail}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Staggered 3D Metallic Pedestals + Horizontal Broadcast Cards */}
      <div className="relative flex-1 min-h-0 flex flex-col md:flex-row items-stretch md:items-end justify-center gap-4 sm:gap-5 lg:gap-6 px-1 sm:px-3 pt-2 md:pt-6">
        {topThree.map((candidate) => {
          const rank = Math.min(Math.max(candidate.rank || 1, 1), 3);
          const tier = TIER_CONFIG[rank];
          const isFirst = rank === 1;
          const partyLabel = candidate.party || "Independent";
          const partyCode = getPartyCode(partyLabel);
          const shareClamped = Math.min(Math.max(Number(candidate.sharePct) || 0, 0), 100);
          const showGain = (candidate.voteGain || 0) > 0;

          return (
            <motion.div
              key={candidate.id}
              layout
              transition={{
                layout: { type: "spring", stiffness: 185, damping: 24, mass: 0.9 },
              }}
              className={`relative min-w-0 flex flex-col items-center ${tier.orderClass} ${tier.widthClass}`}
            >
              {/* Soft Upward Pedestal Light Column */}
              <div
                key={`beam-${celebrateKey}-${candidate.id}`}
                aria-hidden="true"
                className={`pointer-events-none hidden md:block absolute inset-x-4 bottom-[40px] h-[75%] bg-gradient-to-t ${tier.beamGradient} blur-2xl -z-10`}
              />

              {/* Huge Metallic Ordinal Floating Above Card */}
              <div className="flex items-center justify-center gap-2 mb-1 sm:mb-1.5 relative z-10">
                <span
                  className={`font-extrabold leading-none tracking-[-0.04em] bg-clip-text text-transparent ${tier.ordinalClass} ${tier.ordinalGlow}`}
                >
                  {tier.ordinal}
                </span>
                {showGain && (
                  <motion.span
                    key={`gain-${candidate.id}-${candidate.votes}`}
                    initial={{ opacity: 0, y: 6, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-extrabold tabular-nums whitespace-nowrap"
                  >
                    +{candidate.voteGain.toLocaleString()} just in
                  </motion.span>
                )}
              </div>

              {/* Horizontal Metallic-Bordered Candidate Card */}
              <article
                className={`relative z-20 w-full rounded-[14px] border-2 ${tier.cardBorder} ${tier.cardBg} overflow-hidden backdrop-blur-md`}
              >
                {/* Top body: Portrait left, Details & Bar right */}
                <div className="flex items-center gap-3 sm:gap-3.5 p-3 sm:p-3.5">
                  <PortraitFrame
                    src={candidate.photoUrl}
                    name={candidate.name}
                    tier={tier}
                  />

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2
                        className={`font-extrabold uppercase tracking-[0.01em] text-white truncate leading-tight ${
                          isFirst
                            ? "text-[16px] sm:text-[19px] xl:text-[21px]"
                            : "text-[15px] sm:text-[17px] xl:text-[18px]"
                        }`}
                      >
                        {candidate.name}
                      </h2>
                      <DeltaIndicator delta={candidate.rankDelta} />
                    </div>

                    <div className="flex items-center gap-2 text-[11.5px] sm:text-[12.5px] leading-tight min-w-0">
                      <span className="font-semibold text-slate-200/90 uppercase truncate">
                        {partyLabel}
                      </span>
                      <span aria-hidden="true" className="text-slate-500 shrink-0">
                        ·
                      </span>
                      <span className={`font-extrabold tracking-[0.04em] shrink-0 ${tier.partyCodeColor}`}>
                        {partyCode}
                      </span>
                    </div>

                    {/* Horizontal Metallic Progress Bar */}
                    <div
                      className={`mt-1.5 relative h-[18px] sm:h-[20px] w-full rounded-[4px] border ${tier.barTrack} overflow-hidden`}
                    >
                      <motion.div
                        animate={{ width: `${shareClamped}%` }}
                        transition={{ type: "spring", stiffness: 120, damping: 22 }}
                        className={`h-full ${tier.barFill}`}
                      />
                      {/* Subtle mid tick guide at 50% */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1px] bg-white/15"
                      />
                    </div>
                  </div>
                </div>

                {/* Dark Full-Width Tally Strip: COUNT (XX.X%) */}
                <div
                  className={`px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-center gap-2 tabular-nums ${tier.tallyBg}`}
                >
                  <p
                    className={`font-extrabold tracking-[-0.02em] leading-none whitespace-nowrap ${tier.tallyText} ${
                      isFirst
                        ? "text-[20px] sm:text-[25px] xl:text-[27px]"
                        : "text-[18px] sm:text-[22px] xl:text-[24px]"
                    }`}
                  >
                    <RollingNumber value={candidate.votes || 0} />{" "}
                    <span className="text-[0.86em] opacity-95">
                      (<RollingNumber value={shareClamped} decimals={1} suffix="%" />)
                    </span>
                  </p>
                </div>

                {/* Mobile-only behind-leader gap for 2nd/3rd */}
                {!isFirst && totalTopVotes > 0 && candidate.behindLeader > 0 && (
                  <div className="md:hidden px-3 py-1 bg-[#050c17]/90 border-t border-white/10 text-center text-[11px] font-bold text-slate-300 tabular-nums">
                    -{candidate.behindLeader.toLocaleString()} votes behind leader
                  </div>
                )}

                {/* 1st Place Exclusive Brushed-Gold Ribbon */}
                {isFirst && (
                  <div className="relative bg-gradient-to-r from-[#b58724] via-[#ecd074] to-[#b58724] text-[#231702] px-4 py-2 flex items-center justify-center gap-2 border-t border-[#fff4c2]/60">
                    {isElectionLive ? (
                      <Crown className="w-4.5 h-4.5 shrink-0 fill-[#231702]/15" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4.5 h-4.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="text-[15px] sm:text-[18px] font-extrabold tracking-[0.06em] uppercase leading-none">
                      {leaderRibbonText}
                    </span>
                  </div>
                )}
              </article>

              {/* Real Election Status Chip overlapping 1st card onto gold pedestal */}
              {isFirst && (
                <div className="relative z-30 -mt-2.5 mb-0 flex justify-center">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-md border text-[10.5px] font-extrabold uppercase tracking-[0.1em] shadow-[0_6px_14px_rgba(0,0,0,0.55)] ${
                      isElectionLive
                        ? "bg-[#157347] border-emerald-300/60 text-white"
                        : "bg-[#0e4f6e] border-sky-300/60 text-white"
                    }`}
                  >
                    {isElectionLive ? (
                      <Radio className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    )}
                    {statusChipText}
                  </span>
                </div>
              )}

              {/* Staggered-Height Sculpted Metallic Pedestal (Desktop/Tablet) */}
              <SculptedPedestal
                rank={rank}
                tier={tier}
                behindLeader={candidate.behindLeader || 0}
                hasVotes={totalTopVotes > 0}
              />
            </motion.div>
          );
        })}
      </div>

      {/* Stage Floor: Proportional Vote Split Bar */}
      {totalTopVotes > 0 && (
        <div className="shrink-0 px-2 sm:px-6 pt-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-[0.07em] text-slate-300 mb-1.5">
            <span>Vote Share Split</span>
            <span className="tabular-nums text-slate-200">
              {totalTopVotes.toLocaleString()} position selections
            </span>
          </div>
          <div className="h-2.5 w-full rounded-[4px] bg-[#0a1628] border border-white/15 overflow-hidden flex">
            {topThree.map((candidate) => {
              const rank = Math.min(Math.max(candidate.rank || 1, 1), 3);
              const pct = totalTopVotes > 0 ? ((candidate.votes || 0) / totalTopVotes) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <motion.div
                  key={`split-${candidate.id}`}
                  animate={{ width: `${pct}%` }}
                  transition={{ type: "spring", stiffness: 120, damping: 22 }}
                  title={`${candidate.name}: ${candidate.sharePct}%`}
                  className={`h-full ${TIER_CONFIG[rank].stripColor} border-r border-[#081221]/60 last:border-r-0`}
                />
              );
            })}
            {remainingOthersVotes > 0 && (
              <div
                style={{ width: `${(remainingOthersVotes / totalTopVotes) * 100}%` }}
                className="h-full bg-slate-600/80"
                title={`Field contenders: ${((remainingOthersVotes / totalTopVotes) * 100).toFixed(1)}%`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default LivePodium;
