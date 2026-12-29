import React, { useState } from "react";
import { getAccentPalette } from "./status";

const initialsFor = (name = "") => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const sizeMap = {
  sm: "w-9 h-9 text-[12px] rounded-[10px]",
  md: "w-12 h-12 text-[14px] rounded-[12px]",
  lg: "w-16 h-16 text-[18px] rounded-[14px]",
  xl: "w-20 h-20 sm:w-22 sm:h-22 text-[22px] rounded-[16px]",
};

export const CandidateAvatar = ({
  src,
  name,
  size = "md",
  colorIndex = 0,
  variant = "accent",
  className = "",
}) => {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;
  const dims = sizeMap[size] || sizeMap.md;
  const palette = getAccentPalette(colorIndex);

  if (showImage) {
    return (
      <img
        src={src}
        alt={name ? `${name} portrait` : "Candidate portrait"}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} object-cover object-top border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] shrink-0 ${className}`}
      />
    );
  }

  const fallbackClasses =
    variant === "neutral"
      ? "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
      : `bg-gradient-to-br ${palette.avatar} text-white`;

  return (
    <div
      aria-label={name || "Candidate"}
      className={`${dims} ${fallbackClasses} font-bold tracking-tight flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {initialsFor(name)}
    </div>
  );
};

export default CandidateAvatar;
