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
  md: "w-12 h-12 text-[14px] rounded-[14px]",
  lg: "w-16 h-16 text-[18px] rounded-[16px]",
};

export const CandidateAvatar = ({ src, name, size = "md", colorIndex = 0, className = "" }) => {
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
        className={`${dims} object-cover ring-2 ring-white dark:ring-slate-900 shadow-sm bg-[var(--sv-surface-subtle)] shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name || "Candidate"}
      className={`${dims} bg-gradient-to-br ${palette.avatar} text-white font-extrabold flex items-center justify-center shrink-0 select-none shadow-sm ${className}`}
    >
      {initialsFor(name)}
    </div>
  );
};

export default CandidateAvatar;
