import React from "react";
import { motion } from "framer-motion";
import { Check, Sparkles } from "lucide-react";
import CandidateAvatar from "./CandidateAvatar";
import { getAccentPalette } from "./status";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Polished civic ballot candidate card with tasteful, harmonious colour accents.
 * Uses subtle tinted surfaces, clean top accent stripes, crisp portraits, and an
 * unmistakable selected highlight (border, soft gradient wash, solid checkmark, and
 * explicit confirmation footer) across both light and dark themes.
 */
export const CandidateCard = ({
  candidate,
  positionTitle,
  selected = false,
  colorIndex = 0,
  shortcutKey = null,
  onSelect,
}) => {
  const palette = getAccentPalette(colorIndex);
  const { t } = useLanguage();

  return (
    <motion.button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.99 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative w-full h-full text-start rounded-[18px] border overflow-hidden transition-all duration-150 flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/25 ${
        selected
          ? `${palette.selectedBorder} ${palette.selectedBg} ring-2 ${palette.ring} shadow-[0_12px_28px_-12px_rgba(79,70,229,0.28)]`
          : "border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-slate-300 dark:hover:border-slate-600 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.08)] hover:shadow-[0_10px_24px_-10px_rgba(15,23,42,0.14)]"
      }`}
    >
      {/* Tasteful top colour accent bar */}
      <div
        aria-hidden="true"
        className={`h-1.5 w-full bg-gradient-to-r ${palette.bar} transition-opacity duration-200 ${
          selected ? "opacity-100" : "opacity-70 group-hover:opacity-100"
        }`}
      />

      <div className="p-4 sm:p-5 flex items-start gap-4 flex-1 w-full">
        {/* Candidate Portrait with coordinated frame */}
        <div className="relative shrink-0">
          <div
            className={`p-0.5 rounded-[18px] transition-colors ${
              selected
                ? `bg-gradient-to-br ${palette.bar}`
                : `${palette.softBg} border ${palette.border}`
            }`}
          >
            <CandidateAvatar
              src={candidate.photoUrl}
              name={candidate.name}
              size="xl"
              variant="accent"
              colorIndex={colorIndex}
              className="border-white dark:border-[#121830]"
            />
          </div>
          {shortcutKey && (
            <span
              aria-hidden="true"
              className={`hidden sm:inline-flex absolute -bottom-1.5 -end-1.5 w-5.5 h-5.5 rounded-[7px] text-[10.5px] font-mono font-bold items-center justify-center border shadow-xs transition-colors ${
                selected
                  ? `bg-gradient-to-br ${palette.bar} text-white border-transparent`
                  : "bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] border-[var(--sv-border-strong)]"
              }`}
            >
              {shortcutKey}
            </span>
          )}
        </div>

        {/* Candidate Details & Selection Control */}
        <div className="min-w-0 flex-1 flex flex-col justify-between gap-3 h-full">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <p className="text-[17px] sm:text-[18px] font-bold tracking-[-0.015em] text-[var(--sv-text)] leading-snug">
                {candidate.name}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {candidate.party ? (
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-[7px] border text-[12px] font-semibold ${palette.softBg} ${palette.softText} ${palette.border}`}
                  >
                    {candidate.party}
                  </span>
                ) : null}
                <span className="text-[12.5px] font-medium text-[var(--sv-text-muted)]">
                  {positionTitle}
                </span>
              </div>
            </div>

            {/* Distinct Accessible Radio Checkmark */}
            <span
              aria-hidden="true"
              className={`w-7.5 h-7.5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-all duration-150 ${
                selected
                  ? `bg-gradient-to-br ${palette.bar} border-transparent text-white shadow-sm`
                  : `border-slate-300 dark:border-slate-600 bg-[var(--sv-surface)] group-hover:border-indigo-400 dark:group-hover:border-indigo-400`
              }`}
            >
              {selected && (
                <motion.span
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 520, damping: 24 }}
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                </motion.span>
              )}
            </span>
          </div>

          <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed line-clamp-2">
            {candidate.manifesto ||
              candidate.bio ||
              t("candidateFallbackBio", { position: positionTitle })}
          </p>

          {/* Status Footer */}
          <div
            className={`pt-2.5 mt-auto border-t flex items-center justify-between gap-2 text-[12.5px] ${
              selected ? palette.border : "border-[var(--sv-border)]/80"
            }`}
          >
            {selected ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="w-4.5 h-4.5 rounded-full bg-emerald-600 dark:bg-emerald-500 text-white inline-flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                </span>
                Selected for {positionTitle}
              </span>
            ) : (
              <span className={`font-semibold transition-colors text-[var(--sv-text-muted)] group-hover:text-indigo-700 dark:group-hover:text-indigo-300`}>
                Click to select candidate
              </span>
            )}
            {selected && (
              <Sparkles className={`w-3.5 h-3.5 shrink-0 ${palette.softText}`} aria-hidden="true" />
            )}
          </div>
        </div>
      </div>
    </motion.button>
  );
};

export default CandidateCard;
