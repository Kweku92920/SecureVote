import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Search,
  UserCheck,
  Users,
  Vote,
  Hourglass,
  X,
} from "lucide-react";
import RollingNumber from "./RollingNumber";

const formatSubmittedAt = (isoString) => {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return date.toLocaleTimeString();
  }
};

const FILTER_OPTIONS = [
  { key: "all", label: "All" },
  { key: "voted", label: "Voted" },
  { key: "not_voted", label: "Not Yet Voted" },
];

const PAGE_SIZE_OPTIONS = [25, 50, 100];

const ConfidentialBroadcastView = ({
  participation,
  variant = "broadcast",
  query,
  onQueryChange,
  toolbarSlot = null,
}) => {
  const isControlled = Boolean(query && typeof onQueryChange === "function");
  const [localQuery, setLocalQuery] = useState({
    page: 1,
    pageSize: 50,
    filter: "all",
    search: "",
  });

  const activeQuery = isControlled ? query : localQuery;
  const updateQuery = (patch) => {
    const next = { ...activeQuery, ...patch };
    if (isControlled) {
      onQueryChange(next);
    } else {
      setLocalQuery(next);
    }
  };

  const [searchDraft, setSearchDraft] = useState(activeQuery.search || "");

  useEffect(() => {
    setSearchDraft(activeQuery.search || "");
  }, [activeQuery.search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchDraft.trim();
      if (trimmed !== (activeQuery.search || "")) {
        updateQuery({ search: trimmed, page: 1 });
      }
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft]);

  const voters = useMemo(
    () => (Array.isArray(participation?.voters) ? participation.voters : []),
    [participation]
  );

  const serverPagination = participation?.pagination || null;
  const hasServerPagination = Boolean(serverPagination && typeof serverPagination.total === "number");

  const eligibleVoters =
    typeof participation?.eligibleVoters === "number"
      ? participation.eligibleVoters
      : voters.length;
  const ballotsCast =
    typeof participation?.ballotsCast === "number"
      ? participation.ballotsCast
      : voters.filter((v) => v.hasVoted).length;
  const remainingBallots =
    typeof participation?.remainingBallots === "number"
      ? participation.remainingBallots
      : Math.max(eligibleVoters - ballotsCast, 0);
  const turnoutPct =
    eligibleVoters > 0
      ? Number(((ballotsCast / eligibleVoters) * 100).toFixed(1))
      : 0;

  const statusFilter = activeQuery.filter || "all";
  const pageSize = activeQuery.pageSize || 50;

  // When server pagination is present, rows are already filtered/sorted/paginated on the server.
  const localFiltered = useMemo(() => {
    if (hasServerPagination) return voters;
    const q = (activeQuery.search || "").trim().toLowerCase();
    return voters.filter((voter) => {
      if (statusFilter === "voted" && !voter.hasVoted) return false;
      if (statusFilter === "not_voted" && voter.hasVoted) return false;
      if (!q) return true;
      return String(voter.name || "").toLowerCase().includes(q);
    });
  }, [hasServerPagination, voters, activeQuery.search, statusFilter]);

  const totalMatching = hasServerPagination ? serverPagination.total : localFiltered.length;
  const totalPages = hasServerPagination
    ? Math.max(serverPagination.totalPages || 1, 1)
    : Math.max(Math.ceil(localFiltered.length / pageSize), 1);
  const currentPage = hasServerPagination
    ? Math.min(Math.max(serverPagination.page || activeQuery.page || 1, 1), totalPages)
    : Math.min(Math.max(activeQuery.page || 1, 1), totalPages);

  const displayedVoters = useMemo(() => {
    if (hasServerPagination) return voters;
    const start = (currentPage - 1) * pageSize;
    return localFiltered.slice(start, start + pageSize);
  }, [hasServerPagination, voters, localFiltered, currentPage, pageSize]);

  const rangeStart = totalMatching === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = totalMatching === 0 ? 0 : Math.min(rangeStart + displayedVoters.length - 1, totalMatching);

  const filterCounts = useMemo(
    () => ({
      all: eligibleVoters,
      voted: ballotsCast,
      not_voted: remainingBallots,
    }),
    [eligibleVoters, ballotsCast, remainingBallots]
  );

  const isBroadcast = variant === "broadcast";

  const surfaceClass = isBroadcast
    ? "bg-white/85 dark:bg-[#0d1328]/80 border border-slate-200/90 dark:border-white/12 shadow-[0_14px_38px_-22px_rgba(15,23,42,0.22)] dark:shadow-[0_18px_46px_-22px_rgba(0,0,0,0.75)] backdrop-blur-xl"
    : "bg-[var(--sv-surface)] border border-[var(--sv-border)] shadow-[var(--sv-shadow-sm)]";

  const kpiItems = [
    {
      key: "eligible",
      label: "Eligible Voters",
      value: eligibleVoters,
      sublabel: "Verified on roll",
      icon: Users,
      cardClass:
        "bg-[#F3F0FF] dark:bg-violet-500/[0.12] border-[1.5px] border-[#7C63E6]/75 dark:border-violet-400/45",
      iconClass:
        "bg-[#6552F0] dark:bg-violet-500 text-white shadow-[0_6px_14px_-6px_rgba(101,82,240,0.55)]",
      labelClass: "text-[#3B268F] dark:text-violet-200",
      valueClass: "text-[#3F29B5] dark:text-violet-200",
      hintClass: "text-[#5E528A] dark:text-violet-300/80",
    },
    {
      key: "cast",
      label: "Ballots Cast",
      value: ballotsCast,
      sublabel: `${turnoutPct.toFixed(1)}% participation`,
      icon: UserCheck,
      cardClass:
        "bg-[#ECFDF5] dark:bg-emerald-500/[0.11] border-[1.5px] border-[#149368]/75 dark:border-emerald-400/45",
      iconClass:
        "bg-[#0F9367] dark:bg-emerald-500 text-white shadow-[0_6px_14px_-6px_rgba(15,147,103,0.55)]",
      labelClass: "text-[#0B4F39] dark:text-emerald-200",
      valueClass: "text-[#057A55] dark:text-emerald-300",
      hintClass: "text-[#3B6B5B] dark:text-emerald-300/80",
    },
    {
      key: "remaining",
      label: "Remaining Ballots",
      value: remainingBallots,
      sublabel: "Yet to submit",
      icon: Hourglass,
      cardClass:
        "bg-[#FFF5EB] dark:bg-orange-500/[0.12] border-[1.5px] border-[#D95D14]/75 dark:border-orange-400/45",
      iconClass:
        "bg-[#E25E10] dark:bg-orange-500 text-white shadow-[0_6px_14px_-6px_rgba(226,94,16,0.55)]",
      labelClass: "text-[#7A3006] dark:text-orange-200",
      valueClass: "text-[#C24A06] dark:text-orange-300",
      hintClass: "text-[#80553B] dark:text-orange-300/80",
    },
  ];

  return (
    <div className="w-full space-y-4 sm:space-y-5 font-sans">
      {/* KPI Strip: ONLY Eligible Voters, Ballots Cast, Remaining Ballots */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {kpiItems.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.key}
              className={`rounded-[18px] p-5 flex flex-col justify-between gap-5 shadow-[var(--sv-shadow-card)] backdrop-blur-xl ${item.cardClass}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9.5 h-9.5 rounded-[11px] flex items-center justify-center shrink-0 ${item.iconClass}`}
                >
                  <Icon className="w-4.5 h-4.5" strokeWidth={2.2} aria-hidden="true" />
                </span>
                <p className={`text-[13.5px] font-semibold truncate ${item.labelClass}`}>
                  {item.label}
                </p>
              </div>
              <div className="space-y-1">
                <p
                  className={`text-[30px] sm:text-[34px] lg:text-[38px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${item.valueClass}`}
                >
                  <RollingNumber value={item.value} />
                </p>
                <p className={`text-[12.5px] sm:text-[13px] font-medium tabular-nums ${item.hintClass}`}>
                  {item.sublabel}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Circular Participation Progress */}
      <div className="rounded-[18px] border-[1.5px] border-[#0D7EC1]/70 dark:border-sky-400/45 bg-[#EBF6FF] dark:bg-sky-500/[0.11] px-5 sm:px-6 py-4 sm:py-5 flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-6 shadow-[var(--sv-shadow-card)] backdrop-blur-xl">
        <div className="text-center sm:text-left space-y-1 min-w-0">
          <p className="text-[12.5px] font-bold uppercase tracking-[0.12em] text-[#0B4A73] dark:text-sky-200">
            PROGRESS
          </p>
          <p className="text-[19px] sm:text-[23px] font-extrabold text-[#0769A6] dark:text-sky-200 tracking-[-0.02em] tabular-nums">
            <RollingNumber value={ballotsCast} />{" "}
            <span className="text-[#3F6885]/70 dark:text-sky-300/60 font-semibold">/</span>{" "}
            <RollingNumber value={eligibleVoters} />{" "}
            <span className="text-[13.5px] sm:text-[14.5px] font-semibold text-[#3F6885] dark:text-sky-300/80">
              ballots submitted
            </span>
          </p>
          <p className="text-[12.5px] sm:text-[13px] font-medium text-[#3F6885] dark:text-sky-300/80 tabular-nums">
            <RollingNumber value={remainingBallots} /> remaining
          </p>
        </div>

        <div className="relative w-28 h-28 sm:w-32 sm:h-32 shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 120 120"
            className="w-full h-full -rotate-90"
            role="img"
            aria-label={`Progress ${turnoutPct.toFixed(1)} percent`}
          >
            <defs>
              <linearGradient id="sv-confidential-progress-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#6366f1" />
                <stop offset="50%" stopColor="#14b8a6" />
                <stop offset="100%" stopColor="#10b981" />
              </linearGradient>
            </defs>
            <circle
              cx="60"
              cy="60"
              r="50"
              fill="none"
              strokeWidth="10"
              className="stroke-slate-200/85 dark:stroke-white/10"
            />
            <motion.circle
              cx="60"
              cy="60"
              r="50"
              fill="none"
              stroke="url(#sv-confidential-progress-grad)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 50}
              initial={false}
              animate={{
                strokeDashoffset:
                  2 * Math.PI * 50 * (1 - Math.min(Math.max(turnoutPct, 0), 100) / 100),
              }}
              transition={{ duration: 0.7, ease: "easeOut" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[20px] sm:text-[22px] font-bold leading-none text-slate-950 dark:text-white tracking-[-0.02em] tabular-nums">
              {turnoutPct.toFixed(1)}%
            </span>
            <span className="mt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              PROGRESS
            </span>
          </div>
        </div>
      </div>

      {toolbarSlot}

      {/* Live Verified Voters Participation Table (Server-Side Paginated) */}
      <section className={`rounded-[22px] overflow-hidden ${surfaceClass}`}>
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Vote className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-[16px] sm:text-[17px] font-bold text-slate-950 dark:text-white tracking-[-0.015em]">
                Verified Voter Participation
              </h2>
            </div>
            <p className="text-[12px] sm:text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {eligibleVoters.toLocaleString()} verified · {ballotsCast.toLocaleString()} voted · {remainingBallots.toLocaleString()} not yet voted
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto">
            {/* Search input */}
            <div className="relative w-full sm:w-56">
              <Search
                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search verified voter..."
                aria-label="Search verified voters"
                className="w-full h-9 pl-8 pr-8 rounded-xl text-[13px] font-medium bg-slate-100/85 dark:bg-white/[0.06] border border-slate-200/90 dark:border-white/12 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
              />
              {searchDraft && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchDraft("");
                    updateQuery({ search: "", page: 1 });
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Interactive status filter segmented control */}
            <div
              role="tablist"
              aria-label="Filter voters by status"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[12px] bg-[var(--sv-surface)] border border-[var(--sv-border)] shadow-xs w-full sm:w-auto"
            >
              {FILTER_OPTIONS.map((opt) => {
                const active = statusFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => updateQuery({ filter: opt.key, page: 1 })}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-8.5 px-3 rounded-[9px] text-[12.5px] font-semibold transition-all duration-150 whitespace-nowrap tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                      active
                        ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                        : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                    }`}
                  >
                    {opt.label}{" "}
                    <span className={active ? "opacity-85" : "opacity-65"}>{filterCounts[opt.key].toLocaleString()}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {displayedVoters.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Users className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2.5" aria-hidden="true" />
            <p className="text-[14px] font-semibold text-slate-700 dark:text-slate-200">
              {eligibleVoters === 0
                ? "No verified voters registered yet"
                : "No voters match your current filter"}
            </p>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-1">
              {eligibleVoters === 0
                ? "Verified voters will appear here automatically as soon as they are added and approved."
                : "Try clearing the search box or switching to All voters."}
            </p>
          </div>
        ) : (
          <div className={isBroadcast ? "max-h-[42vh] sm:max-h-[46vh] overflow-y-auto" : "max-h-[520px] overflow-y-auto"}>
            {/* Desktop / Tablet Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-[#0f1630]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/10">
                  <tr className="text-[11.5px] font-bold uppercase tracking-[0.07em] text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-6 pr-4">Voter Name</th>
                    <th className="py-3 px-4">Voting Status</th>
                    <th className="py-3 pl-4 pr-6 text-right">Submitted At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {displayedVoters.map((voter) => {
                    const initial = String(voter.name || "?").trim().charAt(0).toUpperCase();
                    return (
                      <tr
                        key={voter.id}
                        className={`transition-colors duration-150 ${
                          voter.hasVoted
                            ? "hover:bg-emerald-50/50 dark:hover:bg-emerald-500/[0.06]"
                            : "hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                        }`}
                      >
                        <td className="py-3 pl-6 pr-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              aria-hidden="true"
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${
                                voter.hasVoted
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300"
                              }`}
                            >
                              {initial}
                            </span>
                            <span className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                              {voter.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {voter.hasVoted ? (
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                              Voted
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-slate-400">
                              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                              Not Yet Voted
                            </span>
                          )}
                        </td>
                        <td className="py-3 pl-4 pr-6 text-right text-[13px] font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {voter.hasVoted ? formatSubmittedAt(voter.votedAt) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (< 640px) — zero horizontal scrolling */}
            <ul className="sm:hidden divide-y divide-slate-100 dark:divide-white/[0.07]">
              {displayedVoters.map((voter) => {
                const initial = String(voter.name || "?").trim().charAt(0).toUpperCase();
                return (
                  <li
                    key={voter.id}
                    className="px-4 py-3 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${
                          voter.hasVoted
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300"
                        }`}
                      >
                        {initial}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white truncate">
                          {voter.name}
                        </p>
                        <p className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {voter.hasVoted ? formatSubmittedAt(voter.votedAt) : "Awaiting submission"}
                        </p>
                      </div>
                    </div>
                    {voter.hasVoted ? (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0 pt-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Voted
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 pt-0.5">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        Not Yet Voted
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200/80 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12.5px] text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span>
              Showing <strong className="text-slate-900 dark:text-white font-semibold">{rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()}</strong> of{" "}
              <strong className="text-slate-900 dark:text-white font-semibold">{totalMatching.toLocaleString()}</strong>
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[12px]">Rows:</span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => updateQuery({ pageSize: Number(e.target.value), page: 1 })}
                className="h-7 px-2 rounded-lg bg-slate-100/90 dark:bg-white/[0.06] border border-slate-200/90 dark:border-white/12 text-slate-800 dark:text-slate-200 text-[12px] font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <span className="tabular-nums text-[12px] mr-1">
              Page <strong className="text-slate-900 dark:text-white">{currentPage}</strong> of {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => updateQuery({ page: Math.max(currentPage - 1, 1) })}
              aria-label="Previous page"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200/90 dark:border-white/12 bg-white/80 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 font-semibold text-[12px] enabled:hover:bg-slate-50 dark:enabled:hover:bg-white/12 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Prev
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => updateQuery({ page: Math.min(currentPage + 1, totalPages) })}
              aria-label="Next page"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200/90 dark:border-white/12 bg-white/80 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 font-semibold text-[12px] enabled:hover:bg-slate-50 dark:enabled:hover:bg-white/12 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

export default ConfidentialBroadcastView;
