import React, { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Download,
  Printer,
  BarChart3,
  Crown,
  ArrowRight,
  RefreshCw,
  Users,
  Vote,
  TrendingUp,
  Tv,
  ShieldCheck,
  Copy,
  Check,
  Lock,
} from "lucide-react";
import { toast } from "react-toastify";
import { api } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import useLivePolling from "../hooks/useLivePolling";
import StatCard from "../components/StatCard";
import ElectionCountdownCard from "../components/ElectionCountdownCard";
import ConfidentialBroadcastView from "../components/broadcast/ConfidentialBroadcastView";
import {
  AnimatedNumber,
  Badge,
  Button,
  CandidateAvatar,
  Card,
  EmptyState,
  LiveStatusPill,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  TurnoutRing,
  getAccentPalette,
  statusToTone,
} from "../components/ui";

const POLL_OPTIONS = [
  { label: "Every 5s", value: 5000 },
  { label: "Every 10s", value: 10000 },
  { label: "Every 30s", value: 30000 },
];

const LiveRaceChart = ({ rankings }) => {
  const maxVotes = Math.max(...rankings.map((c) => c.votes || 0), 1);

  return (
    <div className="space-y-4">
      {rankings.map((candidate, idx) => {
        const pctWidth = Math.max(
          ((candidate.votes || 0) / maxVotes) * 100,
          candidate.votes > 0 ? 6 : 0
        );
        const isLeader = idx === 0 && (candidate.votes || 0) > 0;
        const palette = getAccentPalette(idx);

        return (
          <div
            key={candidate.id}
            className={`p-4 rounded-[16px] border transition-all duration-300 ${
              isLeader
                ? "bg-gradient-to-r from-amber-50/70 via-emerald-50/50 to-cyan-50/50 dark:from-amber-500/10 dark:via-emerald-500/10 dark:to-cyan-500/10 border-emerald-300/80 dark:border-emerald-500/35 shadow-[0_10px_28px_-14px_rgba(16,185,129,0.35)]"
                : "bg-[var(--sv-bg)] border-[var(--sv-border)]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-extrabold tabular-nums shrink-0 ${
                    isLeader
                      ? "bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm"
                      : "bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text-muted)]"
                  }`}
                >
                  {isLeader ? <Crown className="w-3.5 h-3.5" aria-hidden="true" /> : idx + 1}
                </span>

                <CandidateAvatar
                  src={candidate.photoUrl}
                  name={candidate.name}
                  size="md"
                  colorIndex={idx}
                />

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-bold text-[var(--sv-text)] truncate">
                      {candidate.name}
                    </p>
                    {isLeader && (
                      <Badge tone="success">
                        <Crown className="w-3 h-3 text-amber-500" aria-hidden="true" />
                        Leading
                      </Badge>
                    )}
                  </div>
                  {candidate.party ? (
                    <p className="text-[12.5px] font-medium text-[var(--sv-text-muted)] truncate">
                      {candidate.party}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="text-left sm:text-right shrink-0 tabular-nums">
                <p className="text-[20px] font-extrabold text-[var(--sv-text)] leading-none">
                  <AnimatedNumber value={candidate.votes ?? 0} />
                </p>
                <p className={`text-[12.5px] font-bold mt-1 ${isLeader ? "text-emerald-600 dark:text-emerald-400" : palette.softText}`}>
                  <AnimatedNumber value={candidate.sharePct ?? 0} decimals={1} suffix="%" />
                </p>
              </div>
            </div>

            <div className="h-3.5 rounded-full bg-[var(--sv-surface)] border border-[var(--sv-border)]/60 overflow-hidden p-[2px]">
              <div
                className={`h-full rounded-full transition-[width] duration-700 ease-out bg-gradient-to-r ${
                  isLeader ? "from-emerald-400 via-teal-500 to-cyan-500" : palette.bar
                }`}
                style={{ width: `${pctWidth}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default function Results({ user }) {
  const navigate = useNavigate();
  const canBroadcast = hasPermission(user, "results:broadcast");
  const canExport = hasPermission(user, "results:export");
  const [selectedElectionTitle, setSelectedElectionTitle] = useState("");
  const [selectedPositionId, setSelectedPositionId] = useState("");
  const [pollIntervalMs, setPollIntervalMs] = useState(5000);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyReceipt, setVerifyReceipt] = useState(null);
  const [copiedHash, setCopiedHash] = useState(false);
  const [participationQuery, setParticipationQuery] = useState({
    page: 1,
    pageSize: 50,
    filter: "all",
    search: "",
  });
  const participationQueryRef = useRef(participationQuery);

  const openVerificationReceipt = async () => {
    setVerifyOpen(true);
    setCopiedHash(false);
    try {
      setVerifyLoading(true);
      const receipt = await api.get("/results/verify");
      setVerifyReceipt(receipt);
    } catch (error) {
      toast.error(error.message || "Could not load verification receipt.");
      setVerifyOpen(false);
    } finally {
      setVerifyLoading(false);
    }
  };

  const copyTallyHash = async (value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedHash(true);
      toast.success("Verification fingerprint copied.");
      setTimeout(() => setCopiedHash(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

  const buildParticipationUrl = useCallback((q = participationQueryRef.current) => {
    const params = new URLSearchParams();
    params.set("page", String(q?.page || 1));
    params.set("pageSize", String(q?.pageSize || 50));
    params.set("filter", q?.filter || "all");
    if (q?.search && q.search.trim()) {
      params.set("search", q.search.trim());
    }
    return `/broadcast/participation?${params.toString()}`;
  }, []);

  const fetchResultsBundle = useCallback(async () => {
    const modeInfo = await api.get("/broadcast/mode");
    const mode = modeInfo?.broadcastVisibilityMode === "confidential" ? "confidential" : "live_results";
    if (mode === "confidential") {
      const participation = await api.get(buildParticipationUrl());
      return { mode: "confidential", podium: [], participation };
    }
    const podium = await api.get("/results/podium");
    if (Array.isArray(podium) && podium.some((r) => r.broadcastVisibilityMode === "confidential")) {
      const participation = await api.get(buildParticipationUrl());
      return { mode: "confidential", podium: [], participation };
    }
    return { mode: "live_results", podium: Array.isArray(podium) ? podium : [], participation: null };
  }, [buildParticipationUrl]);

  const {
    data: resultsBundle,
    loading,
    isRefreshing,
    isReconnecting,
    isLive,
    toggleLive,
    lastUpdated,
    refresh,
  } = useLivePolling(fetchResultsBundle, { intervalMs: pollIntervalMs, enabled: true });

  const handleParticipationQueryChange = useCallback(
    (next) => {
      const prev = participationQueryRef.current;
      const merged = typeof next === "function" ? next(prev) : { ...prev, ...next };
      participationQueryRef.current = merged;
      setParticipationQuery(merged);
      refresh();
    },
    [refresh]
  );

  const isConfidential = resultsBundle?.mode === "confidential";
  const participation = resultsBundle?.participation || null;
  const podiumResults = useMemo(
    () => (isConfidential ? [] : resultsBundle?.podium || []),
    [isConfidential, resultsBundle?.podium]
  );

  const electionGroups = useMemo(() => {
    const groups = new Map();
    for (const row of podiumResults) {
      const electionTitle = row.electionTitle || row.title || "Unknown";
      if (!groups.has(electionTitle)) groups.set(electionTitle, []);
      groups.get(electionTitle).push(row);
    }
    return Array.from(groups.entries());
  }, [podiumResults]);

  const filteredResults = useMemo(() => {
    if (!selectedElectionTitle) return podiumResults;
    return podiumResults.filter(
      (row) => (row.electionTitle || row.title || "Unknown") === selectedElectionTitle
    );
  }, [podiumResults, selectedElectionTitle]);

  const position = useMemo(() => {
    if (!selectedPositionId) return null;
    return filteredResults.find((row) => row.positionId === selectedPositionId) || null;
  }, [filteredResults, selectedPositionId]);

  const aggregateStats = useMemo(() => {
    const totalRegistered = Math.max(
      ...filteredResults.map((r) => r.totalRegisteredVoters ?? r.totalVoters ?? 0),
      0
    );
    const votersVoted = Math.max(...filteredResults.map((r) => r.votersVoted ?? 0), 0);
    const totalVotes = selectedElectionTitle
      ? Math.max(...filteredResults.map((r) => r.electionBallotsCast ?? r.votesCast ?? 0), 0)
      : votersVoted;
    const overallTurnout = totalRegistered
      ? Number(((totalVotes / totalRegistered) * 100).toFixed(1))
      : filteredResults.length
        ? Number(
            (
              filteredResults.reduce((sum, r) => sum + (Number(r.turnoutPct) || 0), 0) /
              filteredResults.length
            ).toFixed(1)
          )
        : 0;
    return { totalVotes, totalRegistered, votersVoted, overallTurnout };
  }, [filteredResults, selectedElectionTitle]);

  const countdownTarget = useMemo(() => {
    if (!filteredResults.length) return null;
    const byElection = new Map();
    for (const row of filteredResults) {
      const key = row.electionId || row.electionTitle;
      if (!byElection.has(key)) {
        byElection.set(key, {
          electionId: row.electionId,
          electionTitle: row.electionTitle,
          status: row.status,
          endTime: row.electionEndTime || null,
          serverTime: row.serverTime || null,
        });
      }
    }
    const list = Array.from(byElection.values());
    if (list.length === 1) return list[0];

    const activeWithEnd = list
      .filter((e) => e.status === "active" && e.endTime)
      .sort((a, b) => new Date(a.endTime).getTime() - new Date(b.endTime).getTime());
    if (activeWithEnd.length > 0) return activeWithEnd[0];

    const anyActive = list.find((e) => e.status === "active");
    if (anyActive) return anyActive;

    const anyPaused = list.find((e) => e.status === "paused");
    if (anyPaused) return anyPaused;

    const allEnded = list.every((e) => e.status === "ended");
    if (allEnded) return { ...list[0], status: "ended", electionTitle: null };

    return list[0];
  }, [filteredResults]);

  const rankings = position?.rankings ?? [];

  const exportCsv = () => {
    const rowsToExport = position ? [position] : filteredResults;
    if (!rowsToExport.length) return;

    const lines = [["Election", "Position", "Winner", "Votes Cast", "Turnout %"].join(",")];
    for (const row of rowsToExport) {
      const winnerName = row.winner?.name || (row.tiedLeaders?.length ? "Tie" : "Pending");
      lines.push(
        [
          `"${String(row.electionTitle || "").replace(/"/g, '""')}"`,
          `"${String(row.title || "").replace(/"/g, '""')}"`,
          `"${String(winnerName).replace(/"/g, '""')}"`,
          row.votesCast || 0,
          row.turnoutPct ?? 0,
        ].join(",")
      );
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(selectedElectionTitle || "live_results").replace(/\s+/g, "_")}_summary.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div id="results-print-root" className="space-y-6 text-left">
      <PageHeader
        badge={
          <LiveStatusPill
            isLive={isLive}
            isReconnecting={isReconnecting}
            onToggle={toggleLive}
            lastUpdated={lastUpdated}
          />
        }
        title={
          isConfidential
            ? participation?.election?.title || "Election Participation"
            : position
              ? position.title
              : "Live Election Tally"
        }
        description={
          isConfidential
            ? "Verified voter participation and ballot submission progress."
            : position
              ? `${position.electionTitle} — real-time rankings and turnout momentum.`
              : "Auto-updating vote counts, leader highlights, and turnout rings across every active race."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            {canBroadcast && (
              <Button
                variant="accent"
                size="sm"
                onClick={() => navigate("/admin/results/live")}
              >
                <Tv className="w-3.5 h-3.5" aria-hidden="true" />
                Broadcast mode
              </Button>
            )}
            {!isConfidential && (
              <Button
                variant="secondary"
                size="sm"
                onClick={openVerificationReceipt}
                disabled={loading}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Verify tally
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={refresh}
              disabled={loading}
              aria-label="Refresh counts now"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
            {canExport && !isConfidential && (
              <>
                <Button variant="secondary" size="sm" onClick={exportCsv} disabled={!filteredResults.length}>
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export CSV
                </Button>
                <Button size="sm" onClick={() => window.print()} disabled={!filteredResults.length}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print report
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Controls Bar */}
      <Card className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        {isConfidential ? (
          <div className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--sv-text-secondary)]">
            <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
            <span>
              {participation?.election?.title || "Active election"} · Verified voter participation only
            </span>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
            <div className="w-full sm:w-64">
              <Select
                aria-label="Select election"
                value={selectedElectionTitle}
                onChange={(e) => {
                  setSelectedElectionTitle(e.target.value);
                  setSelectedPositionId("");
                }}
                className="h-9.5"
              >
                <option value="">All elections</option>
                {electionGroups.map(([electionTitle]) => (
                  <option key={electionTitle} value={electionTitle}>
                    {electionTitle}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-full sm:w-72">
              <Select
                aria-label="Select position"
                value={selectedPositionId}
                onChange={(e) => setSelectedPositionId(e.target.value)}
                className="h-9.5"
              >
                <option value="">All positions (overview)</option>
                {filteredResults.map((row) => (
                  <option key={row.positionId} value={row.positionId}>
                    {row.title} ({row.electionTitle})
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between sm:justify-start gap-2">
          <span className="text-[12px] font-semibold text-[var(--sv-text-muted)] whitespace-nowrap">
            Auto-poll
          </span>
          <Select
            aria-label="Live polling interval"
            value={pollIntervalMs}
            onChange={(e) => setPollIntervalMs(Number(e.target.value))}
            className="h-9 w-auto text-[12.5px]"
          >
            {POLL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 w-full" />
            ))}
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      ) : isConfidential ? (
        <div className="space-y-5">
          {participation?.election && (
            <div className="max-w-md">
              <ElectionCountdownCard
                endTime={participation.election.endTime || null}
                status={participation.election.status || "draft"}
                serverTime={participation.serverTime || null}
                electionTitle={participation.election.title || null}
                onExpired={refresh}
              />
            </div>
          )}
          <ConfidentialBroadcastView
            participation={participation}
            variant="console"
            query={participationQuery}
            onQueryChange={handleParticipationQueryChange}
          />
        </div>
      ) : filteredResults.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          tone="cyan"
          title="No live races to show yet"
          description="Once elections and candidates are added, live vote counts and animated race bars will appear here."
        />
      ) : !position ? (
        /* Vibrant Overview Grid + Turnout Gauge */
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <StatCard
                label="Total votes cast"
                value={<AnimatedNumber value={aggregateStats.totalVotes} />}
                tone="indigo"
                icon={Vote}
                hint="1 ballot counted per voter"
              />
              <StatCard
                label="Total registered voters"
                value={<AnimatedNumber value={aggregateStats.totalRegistered} />}
                tone="cyan"
                icon={Users}
                hint={`${aggregateStats.votersVoted} voted`}
              />
              <ElectionCountdownCard
                endTime={countdownTarget?.endTime || null}
                status={countdownTarget?.status || "draft"}
                serverTime={countdownTarget?.serverTime || null}
                electionTitle={selectedElectionTitle ? null : countdownTarget?.electionTitle || null}
                onExpired={refresh}
              />
            </div>

            <Card className="lg:col-span-4 p-4 sm:p-5 flex items-center justify-between gap-3 sm:gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-[13px] font-bold text-[var(--sv-text-muted)]">Voter turnout</p>
                <p className="text-[14px] font-semibold text-[var(--sv-text-secondary)] leading-snug tabular-nums">
                  {aggregateStats.votersVoted} of {aggregateStats.totalRegistered} registered voters participated.
                </p>
              </div>
              <TurnoutRing percentage={aggregateStats.overallTurnout} size={92} strokeWidth={9} />
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredResults.map((row, idx) => {
              const palette = getAccentPalette(idx);
              const leader = row.rankings?.[0];
              const leaderName =
                row.winner?.name ||
                (row.tiedLeaders?.length ? `Tie (${row.tiedLeaders.length})` : "No votes yet");
              const topPct = leader?.sharePct ?? 0;

              return (
                <Card
                  key={row.positionId}
                  interactive
                  onClick={() => setSelectedPositionId(row.positionId)}
                  className="overflow-hidden cursor-pointer flex flex-col justify-between"
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${palette.bar}`} aria-hidden="true" />
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-[17px] font-bold text-[var(--sv-text)] truncate">
                          {row.title}
                        </h2>
                        <p className="text-[12.5px] font-medium text-[var(--sv-text-muted)] truncate">
                          {row.electionTitle}
                        </p>
                      </div>
                      <Badge tone={statusToTone(row.status)}>
                        {row.status === "active"
                          ? "Open Now"
                          : row.status === "ended"
                            ? "Ended"
                            : row.status}
                      </Badge>
                    </div>

                    <div className="p-3.5 rounded-[14px] bg-[var(--sv-bg)] border border-[var(--sv-border)] space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="inline-flex items-center gap-1.5 font-bold text-[var(--sv-text)] truncate">
                          <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                          {leaderName}
                        </span>
                        <span className="font-bold text-[var(--sv-text-secondary)] tabular-nums shrink-0">
                          <AnimatedNumber value={topPct} decimals={1} suffix="%" />
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--sv-surface)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-[width] duration-700 ease-out bg-gradient-to-r ${palette.bar}`}
                          style={{ width: `${Math.min(topPct, 100)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] pt-1">
                      <span className="font-semibold text-[var(--sv-text-muted)] tabular-nums">
                        <strong className="text-[var(--sv-text)]">
                          <AnimatedNumber value={row.votesCast ?? 0} />
                        </strong>{" "}
                        votes · {row.turnoutPct ?? 0}% turnout
                      </span>
                      <span className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400">
                        Live view
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : (
        /* Detailed Live Position Leaderboard */
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <StatCard
                label="Votes cast"
                value={<AnimatedNumber value={position.votesCast ?? 0} />}
                tone="success"
                icon={Vote}
                hint="Live total"
              />
              <StatCard
                label="Registered voters"
                value={<AnimatedNumber value={position.totalRegisteredVoters ?? position.totalVoters ?? 0} />}
                tone="cyan"
                icon={Users}
                hint="Total electorate"
              />
              <StatCard
                label="Current leader"
                value={
                  position.tiedLeaders?.length
                    ? `Tie (${position.tiedLeaders.length})`
                    : position.winner?.name?.split(" ")[0] || "Pending"
                }
                tone="warning"
                icon={Crown}
                hint={
                  position.winner
                    ? position.winner.party
                      ? `${position.winner.name} · ${position.winner.party}`
                      : position.winner.name
                    : "Awaiting first ballot"
                }
              />
            </div>

            <Card className="lg:col-span-4 p-4 sm:p-5 flex items-center justify-between gap-3 sm:gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-[13px] font-bold text-[var(--sv-text-muted)] inline-flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                  Voter turnout
                </p>
                <p className="text-[14px] font-semibold text-[var(--sv-text)] tabular-nums">
                  <AnimatedNumber value={position.votesCast ?? 0} /> of{" "}
                  <AnimatedNumber value={position.totalRegisteredVoters ?? position.totalVoters ?? 0} /> voted
                </p>
              </div>
              <TurnoutRing percentage={position.turnoutPct ?? 0} size={92} strokeWidth={9} />
            </Card>
          </div>

          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[var(--sv-border)]">
              <div>
                <h2 className="text-[18px] font-extrabold text-[var(--sv-text)]">
                  Candidate leaderboard
                </h2>
                <p className="text-[13.5px] text-[var(--sv-text-muted)] mt-0.5">
                  Smoothly animated race bars ranked by verified vote count.
                </p>
              </div>
              <Badge tone="accent">
                {rankings.length} {rankings.length === 1 ? "candidate" : "candidates"}
              </Badge>
            </div>

            {position.tiedLeaders?.length > 0 && (
              <div className="p-3.5 rounded-[12px] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-border)] text-[13.5px] font-semibold text-[var(--sv-warning-text)]">
                Close race! Tie detected between {position.tiedLeaders.map((c) => c.name).join(", ")}.
              </div>
            )}

            <LiveRaceChart rankings={rankings} />
          </Card>

          {/* Compact Turnout Bar */}
          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
              <span className="font-bold text-[var(--sv-text)]">Overall turnout meter</span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                <AnimatedNumber value={position.votesCast ?? 0} /> /{" "}
                <AnimatedNumber value={position.totalVoters ?? 0} /> (
                <AnimatedNumber value={position.turnoutPct ?? 0} decimals={1} suffix="%" />)
              </span>
            </div>
            <div className="h-3.5 rounded-full bg-[var(--sv-surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-indigo-600 to-emerald-500 transition-[width] duration-700 ease-out"
                style={{ width: `${Math.min(position.turnoutPct ?? 0, 100)}%` }}
              />
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={verifyOpen}
        onClose={() => setVerifyOpen(false)}
        title="Verifiable tally receipt"
        description="A deterministic SHA-256 fingerprint over sorted per-position totals, containing no voter identities."
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setVerifyOpen(false)}>
            Close
          </Button>
        }
      >
        {verifyLoading || !verifyReceipt ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <div className="space-y-4 text-left">
            <div className="rounded-[var(--sv-radius-md)] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--sv-text-muted)]">
                  Overall SHA-256 fingerprint
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copyTallyHash(verifyReceipt.overallTallyHash)}
                >
                  {copiedHash ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedHash ? "Copied" : "Copy"}
                </Button>
              </div>
              <p className="font-mono text-[12px] text-[var(--sv-text)] break-all">
                {verifyReceipt.overallTallyHash}
              </p>
              <p className="text-[11.5px] text-[var(--sv-text-muted)]">
                Generated {new Date(verifyReceipt.generatedAt).toLocaleString()}
              </p>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {(verifyReceipt.elections || []).map((el) => (
                <div
                  key={el.electionId}
                  className="rounded-[var(--sv-radius-md)] border border-[var(--sv-border)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13.5px] font-semibold text-[var(--sv-text)] truncate">
                      {el.title}
                    </p>
                    <span className="text-[12px] text-[var(--sv-text-muted)] tabular-nums shrink-0">
                      {el.totalVotes} vote{el.totalVotes === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[var(--sv-text-muted)] break-all">
                    {el.tallyHash}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[12px] text-[var(--sv-text-secondary)]">
                    {(el.positions || []).map((pos) => (
                      <span key={pos.position} className="tabular-nums">
                        {pos.position}: {pos.totalVotes}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
