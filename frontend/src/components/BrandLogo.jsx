import React from "react";

const SIZE_MAP = {
  sm: "w-8 h-8 rounded-[9px]",
  md: "w-9 h-9 rounded-[10px]",
  lg: "w-11 h-11 rounded-[12px]",
  xl: "w-14 h-14 rounded-[14px]",
};

/**
 * Shared SecureVote brand emblem using the uploaded logo image.
 * Always sits on a clean white tile so the navy/teal mark reads clearly
 * on both light and dark surfaces.
 */
export const BrandLogo = ({ size = "md", className = "", imgClassName = "" }) => (
  <span
    className={`inline-flex items-center justify-center bg-white border border-slate-200/80 dark:border-white/15 overflow-hidden shrink-0 shadow-sm ${
      SIZE_MAP[size] || SIZE_MAP.md
    } ${className}`}
  >
    <img
      src="/securevote-logo.png"
      alt="SecureVote"
      className={`w-full h-full object-contain scale-[1.28] ${imgClassName}`}
    />
  </span>
);

export default BrandLogo;
