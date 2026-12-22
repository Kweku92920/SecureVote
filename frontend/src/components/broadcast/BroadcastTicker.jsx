import React, { useState } from "react";
import { motion } from "framer-motion";
import { ArrowUp, ArrowDown } from "lucide-react";
import RollingNumber from "./RollingNumber";
import { CandidateAvatar } from "../ui";

const logTone = {
  lead: "bg-amber-400 text-slate-950",
  milestone: "bg-emerald-400 text-slate-950",
  close: "bg-rose-500 text-white",
  vote: "bg-sky-400 text-slate-950",
  system: "bg-indigo-400 text-slate-950",
};

const logLabel = {
  lead: "LEAD",
  milestone: "SURGE",
  close: "TIGHT",
  vote: "VOTE",
  system: "LIVE",
};

export const BroadcastTicker = ({
  contenders = [],
  totalVotes = 0,
  activityLog = [],
  selectedCandidateId = null,
  onSelectCandidate = () => {},
}) => {
  const [tab, setTab] = useState("standings"); // "standings" | "activity"
  const maxVotes = Math.max(...contenders.map((c) => c.votes || 0), 1);
  const awaitingVotes = totalVotes === 0;

  return (
    <aside
      aria-label="Live race standings and activity feed"
      className="h-full flex flex-col rounded-[20px] border border-white/[0.12] bg-[#10162B] overflow-hidden shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)]"
    >
      {/* Colorful Segmented Switcher */}
      <div className="px-3.5 pt-3.5 pb-3 border-b border-white/[0.08] shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-black/35">
          <button
            type="button"
            onClick={() => setTab("standings")}
            className={`h-8 rounded-[7px] text-[12px] font-extrabold transition-colors cursor-pointer ${
              tab === "standings"
                ? "bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Standings ({contenders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("activity")}
            className={`h-8 rounded-[7px] text-[12px] font-extrabold transition-colors cursor-pointer ${
              tab === "activity"
                ? "bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 shadow-sm"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Live feed ({activityLog.length})
          </button>
        </div>
      </div>

      {tab === "standings" ? (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {contenders.map((candidate) => {
            const isSelected = selectedCandidateId === candidate.id;
            const widthPct = awaitingVotes
              ? 6
              : Math.max(((candidate.votes || 0) / maxVotes) * 100, 6);
            const base = candidate.studioColor || "#2563EB";
            const bright = candidate.studioBright || "#3B82F6";

            return (
              <motion.button
                key={candidate.id}
                type="button"
                layout
                onClick={() => onSelectCandidate(isSelected ? null : candidate.id)}
                transition={{ layout: { type: "spring", stiffness: 220, damping: 26 } }}
                className={`w-full text-left p-3 rounded-[12px] border transition-colors cursor-pointer space-y-2 ${
                  isSelected
                    ? "bg-white/[0.1] border-amber-400/70"
                    : "bg-white/[0.04] border-white/[0.06] hover:bg-white/[0.08]"
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-6 h-6 rounded-[7px] font-mono text-[11.5px] font-black text-white flex items-center justify-center tabular-nums shrink-0 shadow-sm"
                      style={{ backgroundColor: base }}
                    >
                      {awaitingVotes ? "—" : candidate.rank}
                    </span>
                    <CandidateAvatar
                      src={candidate.photoUrl}
                      name={candidate.name}
                      size="sm"
                      colorIndex={candidate.colorIndex ?? candidate.rank}
                      className="!w-8 !h-8 !rounded-[8px] !ring-1 !ring-white/25 !text-[11px]"
                    />
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-extrabold text-white truncate leading-tight">
                        {candidate.name}
                      </p>
                      <p className="text-[11.5px] font-medium text-slate-300 truncate">
                        {candidate.party || "Independent"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                    {candidate.rankDelta > 0 && (
                      <ArrowUp className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" aria-label={`Up ${candidate.rankDelta}`} />
                    )}
                    {candidate.rankDelta < 0 && (
                      <ArrowDown className="w-3.5 h-3.5 text-rose-400 stroke-[3]" aria-label={`Down ${Math.abs(candidate.rankDelta)}`} />
                    )}
                    <div className="text-right leading-tight">
                      <p className="text-[14px] font-black text-white">
                        <RollingNumber value={candidate.votes || 0} />
                      </p>
                      <p
                        className="text-[11px] font-bold"
                        style={{ color: awaitingVotes ? "#94A3B8" : bright }}
                      >
                        <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                      </p>
                    </div>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-black/35 overflow-hidden">
                  <motion.div
                    animate={{ width: `${widthPct}%` }}
                    transition={{ type: "spring", stiffness: 130, damping: 22 }}
                    className="h-full rounded-full"
                    style={{
                      background: `linear-gradient(90deg, ${base}, ${bright})`,
                    }}
                  />
                </div>
              </motion.button>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {activityLog.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-slate-300">
              Live election updates will appear here as ballots arrive.
            </div>
          ) : (
            activityLog.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-[11px] bg-white/[0.04] border border-white/[0.06] flex items-start gap-2.5"
              >
                <span
                  className={`mt-0.5 px-1.5 py-0.5 rounded-[4px] font-mono text-[9.5px] font-black tracking-wider shrink-0 ${
                    logTone[item.type] || logTone.system
                  }`}
                >
                  {logLabel[item.type] || "INFO"}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-[12.5px] font-semibold text-white leading-snug">
                    {item.message}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {item.ts.toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                    {item.raceTitle ? ` · ${item.raceTitle}` : ""}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
};

export default BroadcastTicker;
