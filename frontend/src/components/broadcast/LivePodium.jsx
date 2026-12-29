import React, { useState } from "react";
import { motion } from "framer-motion";
import { Award, Crown, TrendingDown, TrendingUp } from "lucide-react";
import RollingNumber from "./RollingNumber";

const RANK_STYLES = {
  1: {
    label: "1st Place",
    statusLabel: "Leading",
    endedLabel: "Winner",
    pedestalHeight: 204,
    portraitClass: "w-[74px] h-[74px] md:w-[84px] md:h-[84px] lg:w-[92px] lg:h-[92px]",
    nameClass: "text-[16px] md:text-[18px] lg:text-[20px]",
    voteClass: "text-[30px] md:text-[36px] lg:text-[42px]",
    pctClass: "text-[14.5px] md:text-[16px]",
    watermark: "1",
    watermarkClass: "text-amber-500/[0.11] dark:text-amber-300/[0.08]",
    topBar: "bg-gradient-to-r from-amber-300 via-amber-500 to-yellow-400",
    ring: "ring-[3px] ring-amber-400 dark:ring-amber-400/90 shadow-[0_14px_30px_-10px_rgba(217,119,6,0.45)]",
    badge: "bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 shadow-sm",
    crownTone: "text-amber-600 dark:text-amber-400",
    fallbackBg: "from-amber-400 to-amber-600 text-slate-950",
    pedestalSurface:
      "bg-gradient-to-b from-amber-50/95 via-white to-amber-50/70 dark:from-[#261e10] dark:via-[#141828] dark:to-[#0d1120] border-amber-300/90 dark:border-amber-400/45 shadow-[0_16px_38px_-18px_rgba(180,83,9,0.28)] dark:shadow-[0_18px_46px_-18px_rgba(245,158,11,0.24)]",
    mobileCard:
      "bg-gradient-to-r from-amber-50/90 via-white to-amber-50/40 dark:from-[#241c10] dark:via-[#131726] dark:to-[#0f1424] border-amber-300/85 dark:border-amber-400/40",
    pctTone: "text-amber-700 dark:text-amber-300",
    barTrack: "bg-amber-200/75 dark:bg-amber-400/15",
    barFill: "bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400",
    spotlight:
      "bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,0.2)_0%,rgba(245,158,11,0.05)_48%,transparent_72%)] dark:bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,0.22)_0%,rgba(245,158,11,0.06)_50%,transparent_72%)]",
  },
  2: {
    label: "2nd Place",
    statusLabel: "2nd Place",
    endedLabel: "2nd Place",
    pedestalHeight: 158,
    portraitClass: "w-[64px] h-[64px] md:w-[72px] md:h-[72px] lg:w-[78px] lg:h-[78px]",
    nameClass: "text-[14.5px] md:text-[16px] lg:text-[17.5px]",
    voteClass: "text-[25px] md:text-[30px] lg:text-[34px]",
    pctClass: "text-[13.5px] md:text-[14.5px]",
    watermark: "2",
    watermarkClass: "text-sky-600/[0.09] dark:text-sky-300/[0.07]",
    topBar:
      "bg-gradient-to-r from-slate-300 via-sky-400 to-slate-400 dark:from-slate-400 dark:via-sky-300 dark:to-slate-500",
    ring: "ring-[2.5px] ring-slate-300 dark:ring-slate-400/80 shadow-[0_10px_24px_-10px_rgba(51,65,85,0.28)]",
    badge: "bg-gradient-to-b from-slate-200 to-slate-300 dark:from-slate-200 dark:to-slate-400 text-slate-900 shadow-sm",
    crownTone: "text-slate-500 dark:text-slate-300",
    fallbackBg: "from-slate-400 to-slate-600 text-white",
    pedestalSurface:
      "bg-gradient-to-b from-slate-50 via-white to-slate-100/80 dark:from-[#192136] dark:via-[#121728] dark:to-[#0d1120] border-slate-300/85 dark:border-slate-500/35 shadow-[0_14px_30px_-18px_rgba(15,23,42,0.18)] dark:shadow-[0_16px_38px_-18px_rgba(0,0,0,0.6)]",
    mobileCard:
      "bg-white/90 dark:bg-[#121728]/90 border-slate-300/80 dark:border-slate-500/30",
    pctTone: "text-sky-700 dark:text-sky-300",
    barTrack: "bg-slate-200/85 dark:bg-white/10",
    barFill: "bg-gradient-to-r from-sky-500 to-indigo-400",
    spotlight: "",
  },
  3: {
    label: "3rd Place",
    statusLabel: "3rd Place",
    endedLabel: "3rd Place",
    pedestalHeight: 126,
    portraitClass: "w-[58px] h-[58px] md:w-[66px] md:h-[66px] lg:w-[72px] lg:h-[72px]",
    nameClass: "text-[14px] md:text-[15.5px] lg:text-[16.5px]",
    voteClass: "text-[22px] md:text-[26px] lg:text-[30px]",
    pctClass: "text-[13px] md:text-[14px]",
    watermark: "3",
    watermarkClass: "text-orange-600/[0.09] dark:text-orange-300/[0.07]",
    topBar:
      "bg-gradient-to-r from-orange-300 via-amber-600 to-orange-400 dark:from-orange-400 dark:via-amber-600 dark:to-orange-500",
    ring: "ring-[2.5px] ring-orange-300 dark:ring-orange-400/75 shadow-[0_10px_24px_-10px_rgba(194,65,12,0.28)]",
    badge: "bg-gradient-to-b from-orange-300 to-amber-600 text-slate-950 shadow-sm",
    crownTone: "text-orange-700 dark:text-orange-400",
    fallbackBg: "from-orange-400 to-amber-700 text-white",
    pedestalSurface:
      "bg-gradient-to-b from-orange-50/80 via-white to-orange-50/50 dark:from-[#22191a] dark:via-[#121626] dark:to-[#0d1120] border-orange-200/95 dark:border-orange-500/30 shadow-[0_14px_30px_-18px_rgba(124,45,18,0.16)] dark:shadow-[0_16px_38px_-18px_rgba(0,0,0,0.6)]",
    mobileCard:
      "bg-white/90 dark:bg-[#141726]/90 border-orange-200/85 dark:border-orange-500/28",
    pctTone: "text-orange-700 dark:text-orange-300",
    barTrack: "bg-orange-200/65 dark:bg-white/10",
    barFill: "bg-gradient-to-r from-orange-400 to-amber-600",
    spotlight: "",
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

const CandidatePortrait = ({ src, name, sizeClass, ringClass, fallbackBg, rank }) => {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;
  const style = RANK_STYLES[rank];

  return (
    <div className="relative inline-flex shrink-0">
      <div
        className={`relative rounded-[20px] overflow-hidden ${sizeClass} ${ringClass} bg-slate-200 dark:bg-slate-800`}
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
            className={`w-full h-full bg-gradient-to-br ${fallbackBg} flex items-center justify-center font-bold tracking-[-0.02em] text-[18px] md:text-[22px] lg:text-[26px] select-none`}
          >
            {getInitials(name)}
          </div>
        )}
      </div>
      <span
        className={`absolute -bottom-2.5 left-1/2 -translate-x-1/2 min-w-[28px] h-[22px] px-1.5 rounded-full flex items-center justify-center text-[10.5px] font-extrabold tracking-[0.03em] tabular-nums ${style.badge}`}
      >
        #{rank}
      </span>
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

const formatCompactMargin = ({ rank, votes, leaderVotes, runnerUpVotes, hasVotes, isTiedAtTop, totalCount }) => {
  if (!hasVotes) return "—";
  if (rank === 1) {
    if (isTiedAtTop) return "Tied";
    if (totalCount > 1) return `+${(leaderVotes - runnerUpVotes).toLocaleString()}`;
    return "Lead";
  }
  if (votes === leaderVotes && leaderVotes > 0) return "Tied";
  return `-${(leaderVotes - votes).toLocaleString()}`;
};

/**
 * Professionally arranged, television-grade 2nd–1st–3rd election podium.
 * Uses explicit CSS Grid slot placement on tablet/desktop (never flex `order` tricks)
 * and clean stacked rank cards on narrow mobile viewports.
 */
export const LivePodium = ({
  contenders = [],
  isEnded = false,
  fullWidth = false,
}) => {
  const topThree = contenders.slice(0, 3).map((candidate, idx) => ({
    ...candidate,
    displayRank: Math.min(Math.max(idx + 1, 1), 3),
  }));

  const totalVotesTop = topThree.reduce((sum, c) => sum + (c.votes || 0), 0);
  const hasVotes = totalVotesTop > 0;
  const leaderVotes = topThree[0]?.votes || 0;
  const runnerUpVotes = topThree[1]?.votes || 0;
  const isTiedAtTop = topThree.length > 1 && leaderVotes > 0 && leaderVotes === runnerUpVotes;

  if (topThree.length === 0) {
    return (
      <div className="w-full min-h-[240px] max-w-lg mx-auto flex items-center justify-center rounded-2xl border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-slate-900/60 backdrop-blur-md p-6 text-center">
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

  // Literal visual slot order for tablet/desktop stage:
  // 3 candidates => [2nd, 1st, 3rd]
  // 2 candidates => [1st, 2nd] (centered cleanly)
  // 1 candidate  => [1st] (centered spotlight)
  const stageSlots =
    topThree.length === 3
      ? [topThree[1], topThree[0], topThree[2]]
      : topThree.length === 2
        ? [topThree[0], topThree[1]]
        : [topThree[0]];

  const stageGridClass =
    topThree.length === 3
      ? "grid-cols-[minmax(0,1fr)_minmax(0,1.18fr)_minmax(0,1fr)]"
      : topThree.length === 2
        ? "grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] max-w-[600px] mx-auto"
        : "grid-cols-1 max-w-[330px] mx-auto";

  return (
    <div
      className={`relative w-full mx-auto ${
        fullWidth ? "max-w-[980px]" : "max-w-[880px]"
      }`}
    >
      {/* ─── TABLET & DESKTOP STAGE (>= 640px): Classic stepped 2nd — 1st — 3rd podium ─── */}
      <div className="hidden sm:block w-full">
        <div
          className={`relative z-10 w-full grid items-end gap-3.5 md:gap-5 lg:gap-6 px-2 pt-5 ${stageGridClass}`}
        >
          {stageSlots.map((candidate) => {
            const rank = candidate.displayRank;
            const style = RANK_STYLES[rank];
            const isFirst = rank === 1;
            const sharePct = Math.min(Math.max(Number(candidate.sharePct) || 0, 0), 100);
            const barWidth = hasVotes ? Math.max(sharePct, candidate.votes > 0 ? 3 : 0) : 0;
            const marginText = formatCompactMargin({
              rank,
              votes: candidate.votes || 0,
              leaderVotes,
              runnerUpVotes,
              hasVotes,
              isTiedAtTop,
              totalCount: topThree.length,
            });

            return (
              <motion.article
                key={candidate.id}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: "easeOut" }}
                aria-label={`${style.label}: ${candidate.name}`}
                className="relative min-w-0 w-full flex flex-col justify-end"
              >
                {/* Soft spotlight behind 1st place */}
                {isFirst && style.spotlight && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute -inset-x-5 -top-8 bottom-0 -z-10 ${style.spotlight}`}
                  />
                )}

                {/* Candidate Identity Stack (strictly consistent spacing above each pedestal) */}
                <div className="flex flex-col items-center text-center mb-3 px-1">
                  {/* Rank eyebrow slot */}
                  <div className="h-5 flex items-center justify-center mb-2">
                    {isFirst ? (
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.13em] uppercase ${style.crownTone}`}
                      >
                        <Crown className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        {isEnded && !isTiedAtTop && leaderVotes > 0
                          ? style.endedLabel
                          : isTiedAtTop
                            ? "Tied Lead"
                            : style.statusLabel}
                      </span>
                    ) : (
                      <span className="text-[10.5px] font-bold tracking-[0.12em] uppercase text-slate-500 dark:text-slate-400">
                        {style.statusLabel}
                      </span>
                    )}
                  </div>

                  {/* Portrait + #Rank medal */}
                  <div className="mb-3.5">
                    <CandidatePortrait
                      key={`${candidate.id}-${candidate.photoUrl || "none"}`}
                      src={candidate.photoUrl}
                      name={candidate.name}
                      sizeClass={style.portraitClass}
                      ringClass={style.ring}
                      fallbackBg={style.fallbackBg}
                      rank={rank}
                    />
                  </div>

                  {/* Name + optional party with reserved minimum height so adjacent crowns stay balanced */}
                  <div className="w-full min-w-0 min-h-[2.9rem] flex flex-col items-center justify-start">
                    <div className="flex items-center justify-center gap-1 max-w-full min-w-0">
                      <h2
                        title={candidate.name}
                        className={`font-bold text-slate-950 dark:text-white tracking-[-0.02em] leading-tight line-clamp-2 break-words ${style.nameClass}`}
                      >
                        {candidate.name}
                      </h2>
                      <RankDelta delta={candidate.rankDelta} />
                    </div>
                    {candidate.party && (
                      <p className="mt-0.5 text-[11.5px] md:text-[12px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-full">
                        {candidate.party}
                      </p>
                    )}
                  </div>
                </div>

                {/* Stepped Architectural Pedestal Block */}
                <motion.div
                  initial={false}
                  animate={{ height: style.pedestalHeight }}
                  transition={{ type: "spring", stiffness: 150, damping: 24 }}
                  className={`relative w-full overflow-hidden rounded-t-[20px] border border-b-0 backdrop-blur-sm flex flex-col justify-between px-4 md:px-5 pt-5 pb-4 ${style.pedestalSurface}`}
                >
                  {/* Colored metallic top beam */}
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 ${isFirst ? "h-[5px]" : "h-1"} ${style.topBar}`}
                  />

                  {/* Subtle architectural gloss highlight */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-white/35 dark:from-white/[0.04] to-transparent"
                  />

                  {/* Soft giant rank numeral etched into pedestal lower center */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute right-3 bottom-6 font-black leading-none select-none ${
                      isFirst ? "text-[96px] lg:text-[112px]" : "text-[74px] lg:text-[88px]"
                    } ${style.watermarkClass}`}
                  >
                    {style.watermark}
                  </span>

                  {/* Votes Hero Readout */}
                  <div className="relative z-10 flex flex-col items-center text-center">
                    <p
                      className={`font-bold leading-none tracking-[-0.03em] tabular-nums text-slate-950 dark:text-white ${style.voteClass}`}
                    >
                      <RollingNumber value={candidate.votes || 0} />
                    </p>
                    <p className="mt-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                      Votes
                    </p>
                  </div>

                  {/* Single-line Share % + Compact Margin + Progress Bar (flush bottom alignment) */}
                  <div className="relative z-10 space-y-2">
                    <div className="flex items-baseline justify-between gap-2 min-w-0 whitespace-nowrap">
                      <span
                        className={`font-bold leading-none tracking-[-0.02em] tabular-nums ${style.pctClass} ${style.pctTone}`}
                      >
                        <RollingNumber value={sharePct} decimals={1} suffix="%" />
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        {marginText}
                      </span>
                    </div>

                    <div className={`h-1.5 rounded-full overflow-hidden ${style.barTrack}`}>
                      <motion.div
                        initial={false}
                        animate={{ width: `${barWidth}%` }}
                        transition={{ type: "spring", stiffness: 130, damping: 24 }}
                        className={`h-full rounded-full ${style.barFill}`}
                      />
                    </div>
                  </div>
                </motion.div>
              </motion.article>
            );
          })}
        </div>

        {/* Continuous Stage Plinth / Riser unifying all pedestals */}
        <div
          aria-hidden="true"
          className={`relative z-20 mx-auto ${
            topThree.length === 2
              ? "max-w-[616px]"
              : topThree.length === 1
                ? "max-w-[346px]"
                : "w-full"
          }`}
        >
          <div className="h-2.5 w-full rounded-full bg-gradient-to-b from-slate-200 via-slate-300 to-slate-300/80 dark:from-slate-700/80 dark:via-slate-800 dark:to-slate-900 border border-slate-300/90 dark:border-white/15 shadow-[0_8px_20px_-10px_rgba(15,23,42,0.35)] dark:shadow-[0_10px_28px_-10px_rgba(0,0,0,0.85)]" />
        </div>
      </div>

      {/* ─── MOBILE STACK (< 640px): Crisp 1st → 2nd → 3rd leaderboard cards ─── */}
      <div className="sm:hidden w-full space-y-3">
        {topThree.map((candidate) => {
          const rank = candidate.displayRank;
          const style = RANK_STYLES[rank];
          const isFirst = rank === 1;
          const sharePct = Math.min(Math.max(Number(candidate.sharePct) || 0, 0), 100);
          const barWidth = hasVotes ? Math.max(sharePct, candidate.votes > 0 ? 3 : 0) : 0;

          return (
            <motion.article
              key={candidate.id}
              initial={false}
              layout="position"
              aria-label={`${style.label}: ${candidate.name}`}
              className={`relative overflow-hidden rounded-[18px] border p-3.5 shadow-sm ${style.mobileCard}`}
            >
              <div aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${style.topBar}`} />
              <div className="flex items-center gap-3 pl-1.5">
                <div className="relative shrink-0">
                  <div
                    className={`w-12 h-12 rounded-[14px] overflow-hidden ${style.ring} bg-slate-200 dark:bg-slate-800`}
                  >
                    {candidate.photoUrl ? (
                      <img
                        src={candidate.photoUrl}
                        alt={candidate.name || "Candidate portrait"}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${style.fallbackBg} flex items-center justify-center font-bold text-[15px]`}
                      >
                        {getInitials(candidate.name)}
                      </div>
                    )}
                  </div>
                  <span
                    className={`absolute -bottom-1.5 -right-1.5 min-w-[22px] h-[18px] px-1 rounded-full flex items-center justify-center text-[9.5px] font-extrabold tabular-nums ${style.badge}`}
                  >
                    #{rank}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isFirst && (
                      <Crown className={`w-3.5 h-3.5 shrink-0 fill-current ${style.crownTone}`} aria-hidden="true" />
                    )}
                    <h2 className="text-[14.5px] font-bold text-slate-950 dark:text-white truncate">
                      {candidate.name}
                    </h2>
                    <RankDelta delta={candidate.rankDelta} />
                  </div>
                  <p className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 truncate">
                    {candidate.party || (isFirst && isEnded ? style.endedLabel : style.label)}
                  </p>
                </div>

                <div className="text-right shrink-0 tabular-nums leading-tight">
                  <p className="text-[19px] font-bold text-slate-950 dark:text-white">
                    <RollingNumber value={candidate.votes || 0} />
                  </p>
                  <p className={`text-[12px] font-bold ${style.pctTone}`}>
                    <RollingNumber value={sharePct} decimals={1} suffix="%" />
                  </p>
                </div>
              </div>

              <div className={`mt-3 ml-1.5 h-1.5 rounded-full overflow-hidden ${style.barTrack}`}>
                <motion.div
                  initial={false}
                  animate={{ width: `${barWidth}%` }}
                  transition={{ type: "spring", stiffness: 130, damping: 24 }}
                  className={`h-full rounded-full ${style.barFill}`}
                />
              </div>
            </motion.article>
          );
        })}
      </div>
    </div>
  );
};

export default LivePodium;
