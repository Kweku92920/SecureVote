import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import CandidateAvatar from "./CandidateAvatar";
import { getAccentPalette } from "./status";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Authoritative civic ballot candidate card.
 * Keeps selection state unmistakable via border, soft surface tint, solid checkmark indicator,
 * and explicit text label for color-blind accessibility (no rainbow strips or gimmicky animations).
 */
export const CandidateCard = ({
  candidate,
  positionTitle,
  selected = false,
  colorIndex = 0,
  shortcutKey = null,
  onSelect,
}) => {
  const { t } = useLanguage();
  const palette = getAccentPalette(colorIndex);

  return (
    <motion.button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      whileTap={{ scale: 0.992 }}
      transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative w-full h-full text-start rounded-[16px] border transition-all duration-150 flex flex-col cursor-pointer overflow-hidden focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/25 ${
        selected
          ? "border-indigo-600 dark:border-indigo-400 bg-indigo-50/65 dark:bg-indigo-500/[0.11] ring-1 ring-indigo-600 dark:ring-indigo-400 shadow-[0_6px_20px_-10px_rgba(79,70,229,0.28)]"
          : "border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-slate-300 dark:hover:border-slate-600 hover:bg-[var(--sv-surface-hover)] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      }`}
    >
      {/* Per-card colored accent rail (dims when another candidate is selected) */}
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${palette.bar} transition-opacity duration-150 ${
          selected ? "opacity-0" : "opacity-100"
        }`}
      />

      <div className="p-4 sm:p-5 flex items-start gap-4 flex-1 w-full">
        {/* Prominent Candidate Portrait */}
        <div className="relative shrink-0">
          <CandidateAvatar
            src={candidate.photoUrl}
            name={candidate.name}
            size="xl"
            variant={selected ? "neutral" : "accent"}
            colorIndex={colorIndex}
            className={
              selected
                ? "border-indigo-300 dark:border-indigo-400/60"
                : "border-[var(--sv-border)]"
            }
          />
          {shortcutKey && (
            <span
              aria-hidden="true"
              className={`hidden sm:inline-flex absolute -bottom-1.5 -end-1.5 w-5.5 h-5.5 rounded-[6px] text-[10.5px] font-mono font-bold items-center justify-center border transition-colors ${
                selected
                  ? "bg-indigo-600 text-white border-indigo-600 dark:bg-indigo-500 dark:border-indigo-500"
                  : "bg-[var(--sv-surface)] text-[var(--sv-text-muted)] border-[var(--sv-border-strong)]"
              }`}
            >
              {shortcutKey}
            </span>
          )}
        </div>

        {/* Candidate Details & Radio Control */}
        <div className="min-w-0 flex-1 flex flex-col justify-between gap-3 h-full">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-[17px] sm:text-[18px] font-bold tracking-[-0.015em] text-[var(--sv-text)] leading-snug">
                {candidate.name}
              </p>
              <p className="text-[13px] font-medium text-[var(--sv-text-muted)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {candidate.party ? (
                  <>
                    <span className={selected ? "text-indigo-700 dark:text-indigo-300 font-semibold" : "text-[var(--sv-text-secondary)] font-semibold"}>
                      {candidate.party}
                    </span>
                    <span aria-hidden="true">&middot;</span>
                  </>
                ) : null}
                <span>{positionTitle}</span>
              </p>
            </div>

            {/* Accessible Radio Indicator */}
            <span
              aria-hidden="true"
              className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-all duration-150 ${
                selected
                  ? "bg-indigo-600 border-indigo-600 dark:bg-indigo-500 dark:border-indigo-500 text-white"
                  : "border-slate-300 dark:border-slate-600 bg-[var(--sv-surface)] group-hover:border-indigo-500 dark:group-hover:border-indigo-400"
              }`}
            >
              {selected && <Check className="w-4 h-4 stroke-[3]" />}
            </span>
          </div>

          <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed line-clamp-2">
            {candidate.manifesto ||
              candidate.bio ||
              t("candidateFallbackBio", { position: positionTitle })}
          </p>

          {/* Explicit Selected / Unselected Status Footer */}
          <div className="pt-2 border-t border-[var(--sv-border)]/70 flex items-center justify-between gap-2 text-[12.5px]">
            {selected ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                Selected for {positionTitle}
              </span>
            ) : (
              <span className="font-medium text-[var(--sv-text-muted)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                Select candidate
              </span>
            )}
          </div>
        </div>
      </div>
    </motion.button>
  );
};

export default CandidateCard;
