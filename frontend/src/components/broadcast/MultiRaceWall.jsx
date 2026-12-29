import React from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, Crown } from "lucide-react";
import RollingNumber from "./RollingNumber";

export const MultiRaceWall = ({ races = [], activeRaceId = "", onOpenRace = () => {} }) => {
  return (
    <div className="w-full h-full overflow-y-auto pr-1">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {races.map((race, raceIdx) => {
          const isCurrent = race.positionId === activeRaceId;
          const totalVotes = race.votesCast || 0;
          const topList = (race.rankings || []).slice(0, 4);
          const leader = topList[0];
          const cardAccent = leader?.studioColor || (raceIdx % 2 === 0 ? "#2563EB" : "#059669");
          const cardBright = leader?.studioBright || (raceIdx % 2 === 0 ? "#3B82F6" : "#10B981");

          return (
            <motion.button
              key={race.positionId}
              type="button"
              layout
              onClick={() => onOpenRace(race.positionId)}
              whileHover={{ y: -3, scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              transition={{ type: "spring", stiffness: 320, damping: 24 }}
              className={`text-left rounded-[18px] border-[1.5px] overflow-hidden flex flex-col justify-between transition-all cursor-pointer bg-[#10162B] shadow-[0_18px_40px_-18px_rgba(0,0,0,0.7)] ${
                isCurrent ? "border-amber-400 ring-2 ring-amber-400/25" : "hover:brightness-105"
              }`}
              style={isCurrent ? undefined : { borderColor: `${cardAccent}99` }}
            >
              {/* Crisp Tinted Header */}
              <div
                className="px-5 py-4 flex items-start justify-between gap-3 border-b border-white/[0.08]"
                style={{
                  backgroundColor: `${cardAccent}22`,
                }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className="w-9 h-9 rounded-[11px] flex items-center justify-center text-white shrink-0 font-mono text-[12px] font-black shadow-sm"
                    style={{ backgroundColor: cardAccent }}
                    aria-hidden="true"
                  >
                    #{raceIdx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-300 truncate">
                      {race.electionTitle}
                    </p>
                    <h3 className="text-[18px] font-extrabold text-white tracking-[-0.02em] truncate mt-0.5">
                      {race.title}
                    </h3>
                  </div>
                </div>
                <ArrowUpRight
                  className="w-5 h-5 shrink-0 mt-1"
                  style={{ color: cardBright }}
                  aria-hidden="true"
                />
              </div>

              <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                {/* Vivid Stacked Proportional Share Bar */}
                <div className="space-y-3">
                  <div className="h-3.5 rounded-[6px] bg-black/35 overflow-hidden flex gap-[2px]">
                    {totalVotes === 0 ? (
                      <div className="w-full h-full flex gap-[2px]">
                        {topList.map((c) => (
                          <div
                            key={c.id}
                            className="flex-1 h-full opacity-35"
                            style={{ backgroundColor: c.studioColor }}
                          />
                        ))}
                      </div>
                    ) : (
                      race.rankings.map((c) =>
                        c.votes > 0 ? (
                          <div
                            key={c.id}
                            style={{
                              width: `${(c.votes / totalVotes) * 100}%`,
                              background: `linear-gradient(90deg, ${c.studioColor}, ${c.studioBright})`,
                            }}
                            className="h-full transition-all duration-300"
                          />
                        ) : null
                      )
                    )}
                  </div>

                  {/* Contender Rows */}
                  <ul className="space-y-2.5">
                    {topList.map((c, idx) => (
                      <li key={c.id} className="flex items-center justify-between gap-3 text-[13.5px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-[4px] shrink-0 shadow-sm"
                            style={{ backgroundColor: c.studioBright || c.studioColor }}
                            aria-hidden="true"
                          />
                          <span className="font-bold text-white truncate">{c.name}</span>
                          {totalVotes > 0 && idx === 0 && (
                            <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                          )}
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                          <span className="text-white font-bold">
                            <RollingNumber value={c.votes || 0} />
                          </span>
                          <span
                            className="w-12 text-right text-[12.5px] font-bold"
                            style={{ color: totalVotes > 0 ? c.studioBright : "#94A3B8" }}
                          >
                            {c.sharePct}%
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3 text-[12.5px]">
                  <span className="text-amber-300 font-bold truncate">
                    {race.leadSummary?.headline}
                  </span>
                  <span className="font-mono text-white font-bold tabular-nums shrink-0">
                    {race.turnoutPct}% turnout
                  </span>
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};

export default MultiRaceWall;
