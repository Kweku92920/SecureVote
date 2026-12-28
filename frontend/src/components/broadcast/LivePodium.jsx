import React, { useState } from "react";
import { motion } from "framer-motion";
import { Crown, TrendingUp, TrendingDown, Award } from "lucide-react";
import RollingNumber from "./RollingNumber";

const RANK_THEMES = {
  1: {
    desktopOrder: "sm:order-2",
    mobileOrder: "order-1",
    flexWeight: "sm:flex-[1.14]",
    maxWidth: "sm:max-w-[295px] xl:max-w-[315px]",
    rankLabel: "1st Place",
    statusLabel: "Leading",
    endedLabel: "Winner",
    topBeam: "bg-gradient-to-r from-amber-300 via-amber-500 to-yellow-400",
    avatarRing:
      "ring-2 ring-amber-400 dark:ring-amber-400/90 shadow-[0_10px_28px_-10px_rgba(217,119,6,0.42)] dark:shadow-[0_12px_34px_-10px_rgba(245,158,11,0.45)]",
    badgeSurface:
      "bg-gradient-to-b from-amber-400 to-amber-500 text-slate-950 shadow-[0_4px_12px_-4px_rgba(217,119,6,0.5)]",
    crownTone: "text-amber-600 dark:text-amber-400",
    pedestalSurface:
      "bg-gradient-to-b from-amber-50/95 via-white to-amber-50/55 dark:from-[#241d11] dark:via-[#141724] dark:to-[#0c101d] border-amber-300/80 dark:border-amber-400/40 shadow-[0_14px_34px_-18px_rgba(180,83,9,0.22)] dark:shadow-[0_16px_42px_-18px_rgba(245,158,11,0.2)]",
    voteNumTone: "text-slate-950 dark:text-white",
    pctTone: "text-amber-700 dark:text-amber-300",
    barTrack: "bg-amber-200/70 dark:bg-amber-400/15",
    barFill: "bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400",
    fallbackBg: "from-amber-400 to-amber-600 text-slate-950",
    spotlight:
      "bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,0.16)_0%,rgba(245,158,11,0.04)_48%,transparent_72%)] dark:bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,0.18)_0%,rgba(245,158,11,0.05)_50%,transparent_72%)]",
    heightBand: { base: 184, range: 26 },
    portraitSize: "w-16 h-16 sm:w-[74px] sm:h-[74px] lg:w-20 lg:h-20",
    nameSize: "text-[16px] sm:text-[17px] lg:text-[20px]",
    voteSize: "text-[26px] sm:text-[30px] lg:text-[36px] xl:text-[40px]",
    pctSize: "text-[14px] sm:text-[15px] lg:text-[17px]",
  },
  2: {
    desktopOrder: "sm:order-1",
    mobileOrder: "order-2",
    flexWeight: "sm:flex-1",
    maxWidth: "sm:max-w-[248px] xl:max-w-[265px]",
    rankLabel: "2nd Place",
    statusLabel: "Runner-up",
    endedLabel: "2nd Place",
    topBeam:
      "bg-gradient-to-r from-slate-300 via-sky-400 to-slate-400 dark:from-slate-400 dark:via-sky-300 dark:to-slate-500",
    avatarRing:
      "ring-2 ring-slate-300 dark:ring-slate-400/75 shadow-[0_8px_22px_-10px_rgba(51,65,85,0.24)] dark:shadow-[0_10px_26px_-10px_rgba(148,163,184,0.26)]",
    badgeSurface:
      "bg-gradient-to-b from-slate-200 to-slate-300 dark:from-slate-200 dark:to-slate-400 text-slate-900 shadow-sm",
    crownTone: "text-slate-500 dark:text-slate-300",
    pedestalSurface:
      "bg-gradient-to-b from-slate-50 via-white to-slate-100/65 dark:from-[#192033] dark:via-[#111626] dark:to-[#0c101d] border-slate-300/80 dark:border-slate-500/32 shadow-[0_12px_28px_-18px_rgba(15,23,42,0.16)] dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.58)]",
    voteNumTone: "text-slate-900 dark:text-slate-50",
    pctTone: "text-sky-700 dark:text-sky-300",
    barTrack: "bg-slate-200/80 dark:bg-white/10",
    barFill: "bg-gradient-to-r from-sky-500 to-indigo-400",
    fallbackBg: "from-slate-400 to-slate-600 text-white",
    spotlight: "bg-transparent",
    heightBand: { base: 146, range: 22 },
    portraitSize: "w-13 h-13 sm:w-16 sm:h-16 lg:w-[68px] lg:h-[68px]",
    nameSize: "text-[14.5px] sm:text-[15.5px] lg:text-[17.5px]",
    voteSize: "text-[22px] sm:text-[24px] lg:text-[29px] xl:text-[32px]",
    pctSize: "text-[13px] sm:text-[14px] lg:text-[15.5px]",
  },
  3: {
    desktopOrder: "sm:order-3",
    mobileOrder: "order-3",
    flexWeight: "sm:flex-1",
    maxWidth: "sm:max-w-[248px] xl:max-w-[265px]",
    rankLabel: "3rd Place",
    statusLabel: "Third",
    endedLabel: "3rd Place",
    topBeam:
      "bg-gradient-to-r from-orange-300 via-amber-600 to-orange-400 dark:from-orange-400 dark:via-amber-600 dark:to-orange-500",
    avatarRing:
      "ring-2 ring-orange-300 dark:ring-orange-400/65 shadow-[0_8px_22px_-10px_rgba(194,65,12,0.24)] dark:shadow-[0_10px_26px_-10px_rgba(234,88,12,0.24)]",
    badgeSurface:
      "bg-gradient-to-b from-orange-300 to-amber-600 text-slate-950 shadow-sm",
    crownTone: "text-orange-700 dark:text-orange-400",
    pedestalSurface:
      "bg-gradient-to-b from-orange-50/70 via-white to-orange-50/35 dark:from-[#21191a] dark:via-[#121524] dark:to-[#0c101d] border-orange-200/90 dark:border-orange-500/28 shadow-[0_12px_28px_-18px_rgba(124,45,18,0.14)] dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.58)]",
    voteNumTone: "text-slate-900 dark:text-slate-50",
    pctTone: "text-orange-700 dark:text-orange-300",
    barTrack: "bg-orange-200/60 dark:bg-white/10",
    barFill: "bg-gradient-to-r from-orange-400 to-amber-600",
    fallbackBg: "from-orange-400 to-amber-700 text-white",
    spotlight: "bg-transparent",
    heightBand: { base: 124, range: 18 },
    portraitSize: "w-12 h-12 sm:w-[60px] sm:h-[60px] lg:w-16 lg:h-16",
    nameSize: "text-[14.5px] sm:text-[15px] lg:text-[16.5px]",
    voteSize: "text-[20px] sm:text-[22px] lg:text-[26px] xl:text-[28px]",
    pctSize: "text-[13px] sm:text-[13.5px] lg:text-[15px]",
  },
};

const getInitials = (name = "") => {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const BroadcastPortrait = ({ src, name, sizeClass, ringClass, fallbackBg }) => {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={`relative rounded-[18px] overflow-hidden shrink-0 ${sizeClass} ${ringClass} bg-slate-200 dark:bg-slate-800`}
    >
      {showImage ? (
        <img
          src={src}
          alt={name || "Candidate portrait"}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div
          aria-label={name || "Candidate monogram"}
          className={`w-full h-full bg-gradient-to-br ${fallbackBg} flex items-center justify-center font-bold tracking-[-0.02em] text-[16px] sm:text-[20px] lg:text-[24px] select-none`}
        >
          {getInitials(name)}
        </div>
      )}
    </div>
  );
};

const RankDelta = ({ delta = 0 }) => {
  if (delta > 0) {
    return (
      <span
        title={`Moved up ${delta}`}
        className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap shrink-0"
      >
        <TrendingUp className="w-3 h-3" aria-hidden="true" />+{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span
        title={`Moved down ${Math.abs(delta)}`}
        className="inline-flex items-center gap-0.5 text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums whitespace-nowrap shrink-0"
      >
        <TrendingDown className="w-3 h-3" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return null;
};

/**
 * Refined, balanced election-broadcast 1st / 2nd / 3rd place podium.
 * - Mobile (< 440px): single-column compact cards to avoid clipping/overflow.
 * - Large mobile (440px–639px): 1st spans top row, 2nd & 3rd side-by-side below.
 * - Tablet / Desktop / Wide screens (>= 640px): classic centered 2nd–1st–3rd podium.
 */
export const LivePodium = ({
  contenders = [],
  isEnded = false,
  fullWidth = false,
}) => {
  const topThree = contenders.slice(0, 3);
  const maxVotes = Math.max(...topThree.map((c) => c.votes || 0), 1);
  const totalVotesTop = topThree.reduce((sum, c) => sum + (c.votes || 0), 0);
  const leaderVotes = topThree[0]?.votes || 0;
  const runnerUpVotes = topThree[1]?.votes || 0;
  const isTiedAtTop =
    topThree.length > 1 && leaderVotes > 0 && leaderVotes === runnerUpVotes;

  if (topThree.length === 0) {
    return (
      <div className="w-full min-h-[220px] max-w-lg mx-auto flex items-center justify-center rounded-2xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-slate-900/50 backdrop-blur-md p-6 text-center">
        <div className="space-y-2 max-w-sm">
          <Award className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <p className="text-[17px] font-bold text-slate-900 dark:text-white">
            Waiting for candidates
          </p>
          <p className="text-[13px] text-slate-500 dark:text-slate-400">
            Candidate standings will appear here automatically once ballots are configured for this race.
          </p>
        </div>
      </div>
    );
  }

  // Subtle refined pixel heights keep 1st > 2nd > 3rd clear without oversized monoliths.
  const computePedestalHeightPx = (candidate, rank) => {
    const band = RANK_THEMES[rank].heightBand;
    const shareRatio = totalVotesTop > 0 ? Math.min(1, (candidate.votes || 0) / maxVotes) : 0.65;
    return Math.round(band.base + shareRatio * band.range);
  };

  return (
    <div
      className={`relative w-full flex flex-col justify-center ${
        fullWidth ? "max-w-[960px] mx-auto" : "max-w-[900px] mx-auto"
      }`}
    >
      <div className="relative z-10 w-full grid grid-cols-1 min-[440px]:grid-cols-2 sm:flex sm:items-end sm:justify-center gap-3.5 sm:gap-4 md:gap-5 lg:gap-6 px-0.5 sm:px-2 pt-3 sm:pt-5 pb-0">
        {topThree.map((candidate) => {
          const rank = Math.min(Math.max(candidate.rank || 1, 1), 3);
          const theme = RANK_THEMES[rank];
          const isFirst = rank === 1;
          const heightPx = computePedestalHeightPx(candidate, rank);
          const barPct =
            totalVotesTop > 0
              ? Math.max(Math.min(Number(candidate.sharePct) || 0, 100), candidate.votes > 0 ? 3 : 0)
              : 0;

          let marginNote = null;
          if (totalVotesTop > 0) {
            if (isFirst && isTiedAtTop) {
              marginNote = "Tied";
            } else if (isFirst && topThree.length > 1) {
              const lead = leaderVotes - runnerUpVotes;
              marginNote = `+${lead.toLocaleString()} ahead`;
            } else if (!isFirst && candidate.votes === leaderVotes && leaderVotes > 0) {
              marginNote = "Tied";
            } else if (!isFirst) {
              const gap = leaderVotes - (candidate.votes || 0);
              marginNote = `-${gap.toLocaleString()} behind`;
            }
          } else {
            marginNote = "No votes yet";
          }

          return (
            <motion.article
              key={candidate.id}
              layout
              aria-label={`${theme.rankLabel}: ${candidate.name}`}
              transition={{
                layout: { type: "spring", stiffness: 200, damping: 26, mass: 0.9 },
              }}
              className={`relative min-w-0 w-full flex flex-col justify-end ${
                isFirst ? "min-[440px]:col-span-2" : "min-[440px]:col-span-1"
              } ${theme.mobileOrder} ${theme.desktopOrder} ${theme.flexWeight} ${theme.maxWidth}`}
            >
              {/* Soft subtle key-light behind #1 */}
              {isFirst && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute -inset-x-4 -top-6 bottom-0 -z-10 ${theme.spotlight}`}
                />
              )}

              {/* Portrait + Identity above pedestal */}
              <motion.div
                layout="position"
                className="flex flex-col items-center text-center mb-2.5 sm:mb-3 relative z-10 px-1"
              >
                <div className="h-5 flex items-center justify-center mb-1">
                  {isFirst ? (
                    <span
                      className={`inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold tracking-[0.12em] uppercase ${theme.crownTone}`}
                    >
                      <Crown className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      {isEnded && !isTiedAtTop && leaderVotes > 0
                        ? theme.endedLabel
                        : isTiedAtTop
                          ? "Tied Lead"
                          : theme.statusLabel}
                    </span>
                  ) : (
                    <span className="text-[10px] sm:text-[10.5px] font-semibold tracking-[0.1em] uppercase text-slate-500 dark:text-slate-400">
                      {theme.rankLabel}
                    </span>
                  )}
                </div>

                <div className="relative mb-2.5">
                  <BroadcastPortrait
                    key={`${candidate.id}-${candidate.photoUrl || "none"}`}
                    src={candidate.photoUrl}
                    name={candidate.name}
                    sizeClass={theme.portraitSize}
                    ringClass={theme.avatarRing}
                    fallbackBg={theme.fallbackBg}
                  />
                  <span
                    className={`absolute -bottom-2 left-1/2 -translate-x-1/2 min-w-[26px] h-5 px-1.5 rounded-full flex items-center justify-center text-[10px] font-extrabold tracking-[0.03em] tabular-nums ${theme.badgeSurface}`}
                  >
                    #{rank}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-center gap-1 max-w-full min-w-0">
                  <h2
                    title={candidate.name}
                    className={`font-bold text-slate-900 dark:text-white tracking-[-0.02em] leading-snug truncate ${theme.nameSize}`}
                  >
                    {candidate.name}
                  </h2>
                  <RankDelta delta={candidate.rankDelta} />
                </div>

                {candidate.party && (
                  <p className="text-[11.5px] sm:text-[12px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-full">
                    {candidate.party}
                  </p>
                )}
              </motion.div>

              {/* Sleek Proportional Pedestal (auto height on stacked mobile, subtle animated heights on sm+) */}
              <motion.div
                initial={false}
                animate={{ height: heightPx }}
                transition={{ type: "spring", stiffness: 130, damping: 22, mass: 0.9 }}
                className={`relative w-full overflow-hidden rounded-[18px] sm:rounded-b-none sm:rounded-t-[20px] border sm:border-b-0 backdrop-blur-sm flex flex-col justify-between p-3.5 sm:p-4 lg:p-5 max-sm:!h-auto ${theme.pedestalSurface}`}
              >
                <div
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 ${isFirst ? "h-1.5" : "h-1"} ${theme.topBeam}`}
                />

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-white/30 dark:from-white/[0.03] to-transparent"
                />

                {/* Vote Count */}
                <div className="relative z-10 flex flex-col items-center text-center pt-1">
                  <p
                    className={`font-bold leading-none tracking-[-0.03em] tabular-nums ${theme.voteSize} ${theme.voteNumTone}`}
                  >
                    <RollingNumber value={candidate.votes || 0} />
                  </p>
                  <p className="mt-1 text-[10.5px] sm:text-[11px] font-semibold uppercase tracking-[0.11em] text-slate-500 dark:text-slate-400">
                    Votes
                  </p>
                </div>

                {/* Percentage + Margin + Share Bar */}
                <div className="relative z-10 space-y-2 pt-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                    <span
                      className={`font-bold tracking-[-0.02em] leading-none tabular-nums ${theme.pctSize} ${theme.pctTone}`}
                    >
                      <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {marginNote}
                    </span>
                  </div>

                  <div className={`h-1.5 rounded-full overflow-hidden ${theme.barTrack}`}>
                    <motion.div
                      initial={false}
                      animate={{ width: `${barPct}%` }}
                      transition={{ type: "spring", stiffness: 120, damping: 22 }}
                      className={`h-full rounded-full ${theme.barFill}`}
                    />
                  </div>
                </div>
              </motion.div>
            </motion.article>
          );
        })}
      </div>

      {/* Subtle Horizon Baseline (desktop/tablet podium stage) */}
      <div
        aria-hidden="true"
        className="hidden sm:block relative z-20 h-[2px] w-full bg-gradient-to-r from-transparent via-slate-300 dark:via-white/22 to-transparent shrink-0"
      />
    </div>
  );
};

export default LivePodium;
