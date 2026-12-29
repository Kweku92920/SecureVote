import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";

// Vivid broadcast studio palette (Eurovision / F1 / ESPN clarity — bold & catchy, crisp contrast)
export const STUDIO_COLORS = [
  { hex: "#2563EB", bright: "#3B82F6", deep: "#1D4ED8", name: "Electric Blue" },
  { hex: "#059669", bright: "#10B981", deep: "#047857", name: "Emerald" },
  { hex: "#EA580C", bright: "#F97316", deep: "#C2410C", name: "Solar Orange" },
  { hex: "#E11D48", bright: "#FB7185", deep: "#BE123C", name: "Hot Coral" },
  { hex: "#7C3AED", bright: "#A78BFA", deep: "#5B21B6", name: "Royal Violet" },
  { hex: "#0891B2", bright: "#22D3EE", deep: "#0E7490", name: "Punchy Cyan" },
];

const rankAndCompute = (race, prevRanks = new Map(), prevVotes = new Map()) => {
  const totalVotes = (race.rankings || []).reduce((sum, c) => sum + (c.votes || 0), 0);
  const sorted = [...(race.rankings || [])].sort((a, b) => {
    if ((b.votes || 0) !== (a.votes || 0)) return (b.votes || 0) - (a.votes || 0);
    return String(a.name).localeCompare(String(b.name));
  });

  const leaderVotes = sorted[0]?.votes || 0;

  const rankings = sorted.map((c, idx) => {
    const rank = idx + 1;
    const prevRank = prevRanks.get(c.id);
    const prevVoteCount = prevVotes.get(c.id);
    const rankDelta = typeof prevRank === "number" ? prevRank - rank : 0;
    const voteGain = typeof prevVoteCount === "number" ? Math.max((c.votes || 0) - prevVoteCount, 0) : 0;
    const sharePct = totalVotes > 0 ? Number((((c.votes || 0) / totalVotes) * 100).toFixed(1)) : 0;
    const behindLeader = totalVotes > 0 ? Math.max(leaderVotes - (c.votes || 0), 0) : 0;

    const palette = STUDIO_COLORS[(c.colorIndex ?? idx) % STUDIO_COLORS.length];

    return {
      ...c,
      rank,
      rankDelta,
      voteGain,
      sharePct,
      behindLeader,
      studioColor: palette.hex,
      studioBright: palette.bright,
      studioDeep: palette.deep,
    };
  });

  const ballotsCast =
    typeof race.electionBallotsCast === "number"
      ? race.electionBallotsCast
      : typeof race.votersVoted === "number"
        ? race.votersVoted
        : typeof race.votesCast === "number"
          ? race.votesCast
          : totalVotes;
  const totalVoters = Math.max(race.totalRegisteredVoters || race.totalVoters || 0, ballotsCast);
  const turnoutPct = totalVoters > 0 ? Number(((ballotsCast / totalVoters) * 100).toFixed(1)) : 0;

  // Lead status summary for lower-third broadcast bar
  let leadSummary;
  if (totalVotes === 0) {
    leadSummary = {
      status: "awaiting",
      headline: "Awaiting first ballot",
      detail: `${rankings.length} candidates on the ballot`,
      marginVotes: 0,
      marginPct: 0,
    };
  } else if (rankings.length > 1 && rankings[0].votes === rankings[1].votes) {
    leadSummary = {
      status: "tied",
      headline: "Race tied",
      detail: `${rankings[0].name} & ${rankings[1].name} level at ${rankings[0].votes.toLocaleString()}`,
      marginVotes: 0,
      marginPct: 0,
    };
  } else if (rankings.length > 1) {
    const marginVotes = rankings[0].votes - rankings[1].votes;
    const marginPct = Number((rankings[0].sharePct - rankings[1].sharePct).toFixed(1));
    leadSummary = {
      status: "leading",
      headline: `${rankings[0].name} leads`,
      detail: `+${marginVotes.toLocaleString()} vote${marginVotes === 1 ? "" : "s"} (+${marginPct}%) ahead of ${rankings[1].name}`,
      marginVotes,
      marginPct,
    };
  } else {
    leadSummary = {
      status: "leading",
      headline: `${rankings[0]?.name || "Candidate"} leads`,
      detail: `${ballotsCast.toLocaleString()} unique vote${ballotsCast === 1 ? "" : "s"} cast`,
      marginVotes: totalVotes,
      marginPct: 100,
    };
  }

  return {
    ...race,
    votesCast: ballotsCast,
    positionVotesCast: totalVotes,
    totalVoters,
    remainingVotes: Math.max(totalVoters - ballotsCast, 0),
    turnoutPct,
    rankings,
    leadSummary,
  };
};

const filterOpenRaces = (apiRaces, prevRanksByRace, prevCandidateVotesByRace) => {
  if (!Array.isArray(apiRaces)) return [];
  return apiRaces
    .filter((r) => String(r.status || "").toLowerCase() === "active")
    .map((r) => {
      // Keep stable per-candidate studio color assignment independent of rank swaps
      const stableList = [...(r.rankings || [])]
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .map((c, idx) => ({
          ...c,
          colorIndex: idx % STUDIO_COLORS.length,
        }));

      return rankAndCompute(
        {
          positionId: r.positionId,
          electionId: r.electionId,
          electionTitle: r.electionTitle || r.title,
          title: r.title,
          status: r.status,
          totalRegisteredVoters: r.totalRegisteredVoters,
          totalVoters: r.totalVoters || 0,
          votersVoted: r.votersVoted,
          electionBallotsCast: r.electionBallotsCast,
          votesCast: r.votesCast,
          rankings: stableList,
        },
        prevRanksByRace.get(r.positionId) || new Map(),
        prevCandidateVotesByRace.get(r.positionId) || new Map()
      );
    });
};

/**
 * WebSocket-ready real-time broadcast stream hook.
 * Strictly streams open (status === "active") elections from `/api/results/podium`
 * or an optional real WebSocket endpoint (`wsUrl`). Zero demo simulation.
 */
export const useBroadcastStream = ({ wsUrl = null, pollIntervalMs = 3500 } = {}) => {
  const [races, setRaces] = useState([]);
  const [activeRaceId, setActiveRaceId] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [connectionState, setConnectionState] = useState("live"); // "live" | "reconnecting" | "paused"
  const [velocity, setVelocity] = useState(0);
  const [alert, setAlert] = useState(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [votePulseKey, setVotePulseKey] = useState(0);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [activityLog, setActivityLog] = useState([]);

  const prevRanksByRaceRef = useRef(new Map());
  const prevVotesByRaceRef = useRef(new Map());
  const prevCandidateVotesByRaceRef = useRef(new Map());
  const prevLeaderByRaceRef = useRef(new Map());
  const initializedRef = useRef(false);
  const voteEventsRef = useRef([]);
  const alertTimerRef = useRef(null);
  const activeRaceIdRef = useRef("");

  useEffect(() => {
    activeRaceIdRef.current = activeRaceId;
  }, [activeRaceId]);

  const appendLog = useCallback((type, message, raceTitle = "") => {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: new Date(),
      type, // "system" | "vote" | "lead" | "close" | "milestone"
      message,
      raceTitle,
    };
    setActivityLog((prev) => [entry, ...prev].slice(0, 24));
  }, []);

  const pushAlert = useCallback((nextAlert, celebrate = false) => {
    setAlert({ ...nextAlert, id: `${Date.now()}-${Math.random()}` });
    if (celebrate) {
      setConfettiKey((k) => k + 1);
    }
    if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => {
      setAlert(null);
    }, 5200);
  }, []);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    };
  }, []);

  const recordVoteDelta = useCallback((addedVotes) => {
    const now = Date.now();
    if (addedVotes > 0) {
      voteEventsRef.current.push({ ts: now, count: addedVotes });
    }
    const cutoff = now - 60_000;
    voteEventsRef.current = voteEventsRef.current.filter((e) => e.ts >= cutoff);
    const totalInWindow = voteEventsRef.current.reduce((s, e) => s + e.count, 0);
    setVelocity(totalInWindow);
  }, []);

  const ingestSnapshot = useCallback(
    (rawList) => {
      const openRaces = filterOpenRaces(
        rawList,
        prevRanksByRaceRef.current,
        prevCandidateVotesByRaceRef.current
      );

      if (!initializedRef.current) {
        initializedRef.current = true;
        appendLog(
          "system",
          openRaces.length > 0
            ? `Desk live · tracking ${openRaces.length} open ${openRaces.length === 1 ? "race" : "races"}`
            : "Desk live · no open elections currently active"
        );
      }

      let totalNewVotes = 0;
      for (const race of openRaces) {
        const prevTotal = prevVotesByRaceRef.current.get(race.positionId);
        const prevLeaderId = prevLeaderByRaceRef.current.get(race.positionId);
        const newLeader = race.rankings[0];
        const runnerUp = race.rankings[1];

        if (typeof prevTotal === "number" && race.votesCast > prevTotal) {
          const added = race.votesCast - prevTotal;
          totalNewVotes += added;

          appendLog(
            added >= 50 ? "milestone" : "vote",
            `+${added.toLocaleString()} ballot${added === 1 ? "" : "s"} counted (${race.votesCast.toLocaleString()} total)`,
            race.title
          );

          if (race.positionId === activeRaceIdRef.current && added >= 100) {
            pushAlert(
              {
                type: "MILESTONE",
                title: `${added.toLocaleString()} votes just counted`,
                subtitle: `Surge recorded in ${race.title}`,
              },
              true
            );
          }
        }

        if (
          prevLeaderId &&
          newLeader &&
          newLeader.votes > 0 &&
          prevLeaderId !== newLeader.id
        ) {
          appendLog("lead", `${newLeader.name} moves into first place`, race.title);
          if (race.positionId === activeRaceIdRef.current) {
            pushAlert(
              {
                type: "LEAD_CHANGE",
                title: "New leader",
                subtitle: `${newLeader.name} takes 1st in ${race.title}`,
              },
              true
            );
          }
        } else if (
          prevTotal !== undefined &&
          race.votesCast > prevTotal &&
          runnerUp &&
          newLeader &&
          newLeader.votes > 0 &&
          newLeader.votes - runnerUp.votes <= 5
        ) {
          const gap = newLeader.votes - runnerUp.votes;
          appendLog(
            "close",
            gap === 0
              ? `Dead heat: ${newLeader.name} & ${runnerUp.name}`
              : `${gap}-vote margin between ${newLeader.name} & ${runnerUp.name}`,
            race.title
          );
          if (race.positionId === activeRaceIdRef.current) {
            pushAlert({
              type: "CLOSE_RACE",
              title: gap === 0 ? "Race tied" : "Close race",
              subtitle:
                gap === 0
                  ? `${newLeader.name} and ${runnerUp.name} are tied at ${newLeader.votes.toLocaleString()}`
                  : `${gap} vote${gap === 1 ? "" : "s"} separate ${newLeader.name} and ${runnerUp.name}`,
            });
          }
        }

        prevVotesByRaceRef.current.set(race.positionId, race.votesCast);
        prevRanksByRaceRef.current.set(
          race.positionId,
          new Map(race.rankings.map((c) => [c.id, c.rank]))
        );
        prevCandidateVotesByRaceRef.current.set(
          race.positionId,
          new Map(race.rankings.map((c) => [c.id, c.votes || 0]))
        );
        if (newLeader && newLeader.votes > 0) {
          prevLeaderByRaceRef.current.set(race.positionId, newLeader.id);
        }
      }

      if (totalNewVotes > 0) {
        setVotePulseKey((k) => k + 1);
      }

      recordVoteDelta(totalNewVotes);
      setRaces(openRaces);
      setActiveRaceId((cur) =>
        openRaces.some((r) => r.positionId === cur) ? cur : openRaces[0]?.positionId || ""
      );
      setLastUpdated(new Date());
      setConnectionState("live");
      setLoading(false);
    },
    [appendLog, pushAlert, recordVoteDelta]
  );

  const pullNow = useCallback(async () => {
    try {
      const result = await api.get("/results/podium");
      ingestSnapshot(result);
    } catch {
      setConnectionState("reconnecting");
      setLoading(false);
    }
  }, [ingestSnapshot]);

  // Optional WebSocket transport for drop-in WS backend support
  useEffect(() => {
    if (!wsUrl || isPaused) return undefined;
    let socket;
    try {
      socket = new WebSocket(wsUrl);
      socket.onopen = () => setConnectionState("live");
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (Array.isArray(payload)) {
            ingestSnapshot(payload);
          }
        } catch {
          // Ignore malformed message
        }
      };
      socket.onerror = () => setConnectionState("reconnecting");
      socket.onclose = () => setConnectionState("reconnecting");
    } catch {
      setConnectionState("reconnecting");
    }
    return () => {
      if (socket && socket.readyState < 2) socket.close();
    };
  }, [wsUrl, isPaused, ingestSnapshot]);

  // Live API HTTP polling strictly for open elections
  useEffect(() => {
    if (wsUrl) return undefined;
    if (isPaused) {
      setConnectionState("paused");
      return undefined;
    }

    let cancelled = false;
    const run = async () => {
      try {
        const result = await api.get("/results/podium");
        if (!cancelled) ingestSnapshot(result);
      } catch {
        if (!cancelled) {
          setConnectionState("reconnecting");
          setLoading(false);
        }
      }
    };

    run();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        run();
      }
    }, pollIntervalMs);

    const onVisibility = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [wsUrl, isPaused, pollIntervalMs, ingestSnapshot]);

  const activeRace = useMemo(
    () => races.find((r) => r.positionId === activeRaceId) || races[0] || null,
    [races, activeRaceId]
  );

  return {
    races,
    activeRace,
    activeRaceId,
    setActiveRaceId,
    loading,
    isPaused,
    togglePause: () => setIsPaused((p) => !p),
    connectionState,
    velocity,
    alert,
    dismissAlert: () => setAlert(null),
    confettiKey,
    votePulseKey,
    lastUpdated,
    activityLog,
    refreshNow: pullNow,
  };
};

export default useBroadcastStream;
