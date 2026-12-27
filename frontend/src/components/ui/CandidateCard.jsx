import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import CandidateAvatar from "./CandidateAvatar";
import { getAccentPalette } from "./status";
import { useLanguage } from "../../context/LanguageContext";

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
      whileTap={{ scale: 0.985 }}
      transition={{ type: "spring", stiffness: 420, damping: 26 }}
      className={`group relative w-full text-left overflow-hidden rounded-[20px] border-2 transition-colors duration-150 flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/30 ${
        selected
          ? `${palette.selectedBorder} ${palette.selectedBg} shadow-[0_18px_36px_-14px_rgba(79,70,229,0.32)] ring-4 ${palette.ring}`
          : "border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-[var(--sv-border-strong)] shadow-[var(--sv-shadow-card)] hover:shadow-[var(--sv-shadow-card-hover)]"
      }`}
    >
      {/* Top accent strip */}
      <div
        className={`h-1.5 w-full bg-gradient-to-r transition-opacity duration-200 ${palette.bar} ${
          selected ? "opacity-100" : "opacity-60 group-hover:opacity-100"
        }`}
        aria-hidden="true"
      />

      <div className="p-3.5 sm:p-5 flex items-start gap-3 sm:gap-4 flex-1">
        <div className="relative shrink-0">
          <motion.div
            animate={selected ? { scale: [1, 1.07, 1] } : { scale: 1 }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          >
            <CandidateAvatar
              src={candidate.photoUrl}
              name={candidate.name}
              size="lg"
              colorIndex={colorIndex}
            />
          </motion.div>
          {shortcutKey && (
            <span
              aria-hidden="true"
              className={`hidden sm:inline-flex absolute -bottom-1.5 -right-1.5 w-5 h-5 rounded-[6px] text-[10.5px] font-mono font-bold items-center justify-center border transition-colors ${
                selected
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                  : "bg-[var(--sv-surface)] text-[var(--sv-text-muted)] border-[var(--sv-border-strong)]"
              }`}
            >
              {shortcutKey}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[16.5px] font-bold text-[var(--sv-text)] leading-snug truncate">
                {candidate.name}
              </p>
              {candidate.party ? (
                <p className={`text-[12.5px] font-semibold mt-0.5 truncate ${palette.softText}`}>
                  {candidate.party}
                </p>
              ) : null}
            </div>

            <span
              aria-hidden="true"
              className={`w-8 h-8 rounded-full border-2 flex items-center justify-center shrink-0 transition-all duration-200 ${
                selected
                  ? `bg-gradient-to-br ${palette.bar} border-transparent text-white shadow-sm`
                  : "border-[var(--sv-border-strong)] bg-[var(--sv-surface)] group-hover:border-indigo-400"
              }`}
            >
              {selected && (
                <motion.span
                  initial={{ scale: 0, rotate: -25 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 520, damping: 20 }}
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                </motion.span>
              )}
            </span>
          </div>

          <p className="text-[13px] text-[var(--sv-text-secondary)] leading-relaxed line-clamp-2 pt-0.5">
            {candidate.manifesto ||
              candidate.bio ||
              t("candidateFallbackBio", { position: positionTitle })}
          </p>

          {selected && (
            <motion.p
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={`text-[12px] font-bold pt-1 flex items-center gap-1.5 ${palette.softText}`}
            >
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
              {t("yourPickFor", { position: positionTitle })}
            </motion.p>
          )}
        </div>
      </div>
    </motion.button>
  );
};

export default CandidateCard;
