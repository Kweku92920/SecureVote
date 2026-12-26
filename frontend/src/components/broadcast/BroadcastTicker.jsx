import React, { useState } from "react";
import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, Crown, Flame, Minus, Radio, Vote } from "lucide-react";
import RollingNumber from "./RollingNumber";
import { CandidateAvatar } from "../ui";

const MovementIndicator = ({ delta = 0 }) => {
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-emerald-300 text-[11.5px] font-extrabold tabular-nums whitespace-nowrap">
        <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />+{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-rose-300 text-[11.5px] font-extrabold tabular-nums whitespace-nowrap">
        <ArrowDown className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center text-slate-500 text-[11.5px] font-semibold">
      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
    </span>
  );
};

const ACTIVITY_META = {
  lead: { icon: Crown, color: "text-[#f2d06b]" },
  close: { icon: Flame, color: "text-amber-300" },
  milestone: { icon: Vote, color: "text-emerald-300" },
  vote: { icon: Vote, color: "text-sky-300" },
  system: { icon: Radio, color: "text-slate-300" },
};

const formatTime = (value) => {
  try {
    const date = value instanceof Date ? value : new Date(value);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
};

export const BroadcastTicker = ({ contenders = [], maxVotes = 1, activityLog = [] }) => {
  const [tab, setTab] = useState("field");
  const trailing = contenders.slice(3);

  return (
    <aside
      aria-label="Field standings and live updates"
      className="h-full flex flex-col rounded-[16px] border border-white/15 bg-[#0a182d]/88 backdrop-blur-xl overflow-hidden shadow-[0_18px_46px_-14px_rgba(0,0,0,0.82)]"
    >
      <div className="px-4 py-3 border-b border-white/12 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[13.5px] font-extrabold uppercase tracking-[0.07em] text-white">
              {tab === "field" ? "Field Standings" : "Live Updates"}
            </h2>
            <p className="text-[11.5px] text-slate-300/80 mt-0.5 tabular-nums">
              {tab === "field"
                ? `${trailing.length} trailing contender${trailing.length === 1 ? "" : "s"}`
                : `${activityLog.length} recent event${activityLog.length === 1 ? "" : "s"}`}
            </p>
          </div>
        </div>

        {/* Clean interactive segmented control */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#06101e] border border-white/10">
          <button
            type="button"
            onClick={() => setTab("field")}
            className={`h-7 rounded-md text-[12px] font-bold transition-colors whitespace-nowrap ${
              tab === "field"
                ? "bg-[#1a3457] text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Field
          </button>
          <button
            type="button"
            onClick={() => setTab("activity")}
            className={`h-7 rounded-md text-[12px] font-bold transition-colors whitespace-nowrap ${
              tab === "activity"
                ? "bg-[#1a3457] text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Activity
          </button>
        </div>
      </div>

      {tab === "field" ? (
        trailing.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-6 text-center text-[13px] text-slate-300/85 leading-relaxed">
            All contenders are currently displayed on the main podium.
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {trailing.map((candidate) => {
              const barWidth = Math.max(((candidate.votes || 0) / Math.max(maxVotes, 1)) * 100, 3);

              return (
                <motion.div
                  key={candidate.id}
                  layout
                  transition={{
                    layout: { type: "spring", stiffness: 220, damping: 26 },
                  }}
                  className="p-2.5 rounded-[10px] border border-white/10 bg-[#0d1f39]/80 hover:bg-[#122949]/85 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[12px] font-extrabold text-slate-300 tabular-nums shrink-0 w-7">
                        {candidate.rank}th
                      </span>
                      <CandidateAvatar
                        src={candidate.photoUrl}
                        name={candidate.name}
                        size="sm"
                        colorIndex={candidate.colorIndex ?? candidate.rank}
                        className="!w-8 !h-8 !text-[11px] !rounded-[8px] !ring-white/15"
                      />
                      <div className="min-w-0">
                        <p className="text-[13px] font-extrabold uppercase text-white truncate leading-tight">
                          {candidate.name}
                        </p>
                        <p className="text-[11px] text-slate-300/80 truncate">
                          {candidate.party || "Independent"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <MovementIndicator delta={candidate.rankDelta} />
                      <div className="text-right tabular-nums leading-tight">
                        <p className="text-[13.5px] font-extrabold text-white">
                          <RollingNumber value={candidate.votes || 0} />
                        </p>
                        <p className="text-[11px] font-bold text-[#f0cc69]">
                          <RollingNumber value={candidate.sharePct || 0} decimals={1} suffix="%" />
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="h-1.5 rounded-[3px] bg-[#06101e] border border-white/10 overflow-hidden">
                    <motion.div
                      animate={{ width: `${barWidth}%` }}
                      transition={{ type: "spring", stiffness: 130, damping: 22 }}
                      className="h-full bg-gradient-to-r from-[#527098] via-[#9bb3d1] to-[#dbe8f7]"
                    />
                  </div>
                </motion.div>
              );
            })}
          </div>
        )
      ) : activityLog.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6 text-center text-[13px] text-slate-300/85">
          Live ballot activity will appear here as votes arrive.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {activityLog.map((entry) => {
            const meta = ACTIVITY_META[entry.type] || ACTIVITY_META.system;
            const Icon = meta.icon;
            return (
              <div
                key={entry.id}
                className="p-2.5 rounded-[10px] border border-white/10 bg-[#0d1f39]/75 flex items-start gap-2.5"
              >
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.color}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold text-white leading-snug">
                    {entry.message}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums truncate">
                    {entry.raceTitle ? `${entry.raceTitle} · ` : ""}
                    {formatTime(entry.ts)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};

export default BroadcastTicker;
