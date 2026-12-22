export const statusToTone = (status = "") => {
  const s = String(status).toLowerCase();
  if (s === "active" || s === "verified" || s === "open" || s === "voted" || s === "completed") {
    return "success";
  }
  if (s === "paused" || s === "pending" || s === "closing soon") {
    return "warning";
  }
  if (s === "revoked" || s === "expired" || s === "locked" || s === "error") {
    return "danger";
  }
  if (s === "draft") {
    return "violet";
  }
  if (s === "ended" || s === "closed") {
    return "neutral";
  }
  return "accent";
};

export const accentPalettes = [
  {
    name: "indigo",
    bar: "from-indigo-500 to-violet-600",
    solidBar: "bg-gradient-to-r from-indigo-500 to-violet-600",
    softBg: "bg-indigo-50 dark:bg-indigo-500/15",
    softText: "text-indigo-700 dark:text-indigo-300",
    border: "border-indigo-200 dark:border-indigo-500/30",
    ring: "ring-indigo-500/25",
    avatar: "from-indigo-500 to-violet-600",
    hex: "#4f46e5",
    track: "#eef2ff",
    selectedBg: "bg-indigo-50/80 dark:bg-indigo-500/15",
    selectedBorder: "border-indigo-500",
  },
  {
    name: "cyan",
    bar: "from-cyan-500 to-blue-600",
    solidBar: "bg-gradient-to-r from-cyan-500 to-blue-600",
    softBg: "bg-cyan-50 dark:bg-cyan-500/15",
    softText: "text-cyan-700 dark:text-cyan-300",
    border: "border-cyan-200 dark:border-cyan-500/30",
    ring: "ring-cyan-500/25",
    avatar: "from-cyan-500 to-blue-600",
    hex: "#06b6d4",
    track: "#ecfeff",
    selectedBg: "bg-cyan-50/80 dark:bg-cyan-500/15",
    selectedBorder: "border-cyan-500",
  },
  {
    name: "coral",
    bar: "from-amber-400 to-orange-500",
    solidBar: "bg-gradient-to-r from-amber-400 to-orange-500",
    softBg: "bg-orange-50 dark:bg-orange-500/15",
    softText: "text-orange-700 dark:text-orange-300",
    border: "border-orange-200 dark:border-orange-500/30",
    ring: "ring-orange-500/25",
    avatar: "from-amber-400 to-orange-500",
    hex: "#f97316",
    track: "#fff7ed",
    selectedBg: "bg-orange-50/80 dark:bg-orange-500/15",
    selectedBorder: "border-orange-500",
  },
  {
    name: "emerald",
    bar: "from-emerald-400 to-teal-600",
    solidBar: "bg-gradient-to-r from-emerald-400 to-teal-600",
    softBg: "bg-emerald-50 dark:bg-emerald-500/15",
    softText: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200 dark:border-emerald-500/30",
    ring: "ring-emerald-500/25",
    avatar: "from-emerald-500 to-teal-600",
    hex: "#10b981",
    track: "#ecfdf5",
    selectedBg: "bg-emerald-50/80 dark:bg-emerald-500/15",
    selectedBorder: "border-emerald-500",
  },
  {
    name: "violet",
    bar: "from-violet-500 to-fuchsia-500",
    solidBar: "bg-gradient-to-r from-violet-500 to-fuchsia-500",
    softBg: "bg-violet-50 dark:bg-violet-500/15",
    softText: "text-violet-700 dark:text-violet-300",
    border: "border-violet-200 dark:border-violet-500/30",
    ring: "ring-violet-500/25",
    avatar: "from-violet-500 to-fuchsia-500",
    hex: "#7c3aed",
    track: "#f5f3ff",
    selectedBg: "bg-violet-50/80 dark:bg-violet-500/15",
    selectedBorder: "border-violet-500",
  },
  {
    name: "rose",
    bar: "from-rose-500 to-pink-600",
    solidBar: "bg-gradient-to-r from-rose-500 to-pink-600",
    softBg: "bg-rose-50 dark:bg-rose-500/15",
    softText: "text-rose-700 dark:text-rose-300",
    border: "border-rose-200 dark:border-rose-500/30",
    ring: "ring-rose-500/25",
    avatar: "from-rose-500 to-pink-600",
    hex: "#e11d48",
    track: "#fff1f2",
    selectedBg: "bg-rose-50/80 dark:bg-rose-500/15",
    selectedBorder: "border-rose-500",
  },
];

export const getAccentPalette = (index = 0) =>
  accentPalettes[Math.abs(Number(index) || 0) % accentPalettes.length];
