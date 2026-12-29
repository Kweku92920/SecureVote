import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import CandidateAvatar from "./CandidateAvatar";
import { getAccentPalette } from "./status";

/**
 * Civic ballot candidate card designed to mirror the exact visual language,
 * proportions, top gradient bar, numbered badge, spacing, and footer rhythm
 * of the Voter Portal position progress cards.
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
  const bio = String(candidate?.manifesto || candidate?.bio || "").trim();

  return (
    <motion.button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.992 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative w-full h-full text-start rounded-[18px] border-[1.5px] flex flex-col justify-between cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/25 ${
        selected
          ? `${palette.selectedBorder} ${palette.selectedBg} ${palette.selectedRing} shadow-[0_12px_28px_-12px_rgba(15,23,42,0.22)]`
          : `${palette.border} ${palette.softBg} ${palette.hoverBorder} ${palette.hoverSurface} shadow-[0_2px_10px_-5px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_22px_-12px_rgba(15,23,42,0.14)]`
      }`}
    >
      <div className="p-5 flex-1 flex flex-col justify-between gap-5 w-full">
        {/* Card Body */}
        <div className="space-y-4">
          {/* Header Row matching reference icon + inline label motif */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={`w-8 h-8 rounded-[10px] ${palette.iconBox} text-[13px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums`}
              >
                {shortcutKey ?? colorIndex + 1}
              </span>
              <span className={`text-[13px] font-semibold truncate ${palette.label}`}>
                {positionTitle}
              </span>
            </div>

            {/* Distinct Accessible Radio Check Indicator */}
            <span
              aria-hidden="true"
              className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 transition-all duration-150 ${
                selected
                  ? `${palette.iconBox} border-transparent`
                  : `${palette.border} bg-white/85 dark:bg-slate-900/60 group-hover:scale-105`
              }`}
            >
              {selected && (
                <motion.span
                  initial={{ scale: 0.45, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 520, damping: 24 }}
                  className="inline-flex items-center justify-center"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                </motion.span>
              )}
            </span>
          </div>

          {/* Candidate Portrait & Primary Details */}
          <div className="flex items-center gap-4">
            <div
              className={`p-0.5 rounded-[18px] shrink-0 transition-all duration-150 ${
                selected
                  ? `${palette.solidBar} shadow-sm`
                  : `bg-white/90 dark:bg-slate-900/50 border-[1.5px] ${palette.borderSoft}`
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

            <div className="min-w-0 flex-1 space-y-1">
              <p className={`text-[18px] sm:text-[19.5px] font-bold tracking-[-0.015em] leading-snug break-words ${palette.softText}`}>
                {candidate.name}
              </p>
              {candidate.party ? (
                <p className={`text-[13px] font-semibold truncate ${palette.label}`}>
                  {candidate.party}
                </p>
              ) : null}
              {bio ? (
                <p className={`text-[13px] leading-relaxed line-clamp-2 pt-0.5 ${palette.hint}`}>
                  {bio}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {/* Footer Row matching reference card rhythm */}
        <div
          className={`pt-3.5 border-t ${palette.divider} flex items-center justify-between gap-3`}
        >
          {selected ? (
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="w-5 h-5 rounded-[7px] bg-[#0F9367] dark:bg-emerald-500 text-white inline-flex items-center justify-center shrink-0">
                <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
              </span>
              Selected candidate
            </span>
          ) : (
            <span className={`text-[13px] font-semibold ${palette.label}`}>
              Select this candidate
            </span>
          )}

          <span
            className={`text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              selected ? palette.softText : palette.hint
            }`}
          >
            {selected ? "Tap to keep" : "Choose"}
          </span>
        </div>
      </div>
    </motion.button>
  );
};

export default CandidateCard;
