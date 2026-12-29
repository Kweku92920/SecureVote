import React, { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Plus,
  Users,
  BarChart3,
  FileText,
  Vote,
  TrendingUp,
  Crown,
  CalendarCheck,
  Tv,
  Megaphone,
  Lock,
} from "lucide-react";
import StatCard from "../components/StatCard";
import useLivePolling from "../hooks/useLivePolling";
import { api, formatDateRange } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import {
  AnimatedNumber,
  Badge,
  Button,
  Card,
  EmptyState,
  LiveStatusPill,
  PageHeader,
  Skeleton,
  TurnoutRing,
  getAccentPalette,
  statusToTone,
} from "../components/ui";

const AdminDashboard = ({ user }) => {
  const navigate = useNavigate();
  const canViewAudit = hasPermission(user, "audit:view");
  const canBroadcastSms = hasPermission(user, "sms:broadcast");
  const canViewSms = hasPermission(user, "sms:view") || canBroadcastSms;
  const canViewElections = hasPermission(user, "elections:view");
  const canCreateElection = hasPermission(user, "elections:create");
  const canViewCandidates = hasPermission(user, "candidates:view");
  const canViewVoters = hasPermission(user, "voters:view");
  const canBroadcastResults = hasPermission(user, "results:broadcast");

  const fetchDashboardBundle = useCallback(async () => {
    const [dashboard, modeInfo] = await Promise.all([
      api.get("/dashboard"),
      api.get("/broadcast/mode"),
    ]);
    const isConfidentialMode = modeInfo?.broadcastVisibilityMode === "confidential";
    const podium = isConfidentialMode ? [] : await api.get("/results/podium");
    return { dashboard, podium, mode: isConfidentialMode ? "confidential" : "live_results" };
  }, []);

  const {
    data: bundle,
    loading,
    isReconnecting,
    isLive,
    toggleLive,
    lastUpdated,
  } = useLivePolling(fetchDashboardBundle, { intervalMs: 6000, enabled: true });

  const dashboard = bundle?.dashboard;
  const podiumResults = useMemo(() => bundle?.podium || [], [bundle?.podium]);
  const isConfidential = useMemo(
    () =>
      bundle?.mode === "confidential" ||
      podiumResults.some((row) => row.broadcastVisibilityMode === "confidential"),
    [bundle?.mode, podiumResults]
  );
  const stats = dashboard?.stats || {};
  const activeElections = useMemo(
    () => (dashboard?.elections || []).filter((election) => election.status === "active"),
    [dashboard?.elections]
  );

  const turnoutPct = useMemo(() => {
    if (typeof stats.turnoutPct === "number") return stats.turnoutPct;
    const voters = Number(stats.registeredVoters || 0);
    const voted = Number(stats.votersWhoVoted || 0);
    if (!voters) return 0;
    return Number(Math.min((voted / voters) * 100, 100).toFixed(1));
  }, [stats.turnoutPct, stats.registeredVoters, stats.votersWhoVoted]);

  const quickActions = [
    ...(canCreateElection || canViewElections
      ? [
          {
            label: canCreateElection ? "New election" : "View elections",
            desc: "Schedule a poll and rules",
            path: "/admin/elections",
            icon: Plus,
            color: "bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300",
          },
        ]
      : []),
    ...(canViewCandidates
      ? [
          {
            label: "Add candidates",
            desc: "Assign nominees & portraits",
            path: "/admin/candidates",
            icon: Users,
            color: "bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300",
          },
        ]
      : []),
    ...(canViewVoters
      ? [
          {
            label: "Manage voters",
            desc: "Register, import CSV, or print cards",
            path: "/admin/voters",
            icon: Vote,
            color: "bg-cyan-100 text-cyan-600 dark:bg-cyan-500/20 dark:text-cyan-300",
          },
        ]
      : []),
    ...(canViewSms
      ? [
          {
            label: "SMS Messaging",
            desc: "Send or schedule updates via Arkesel",
            path: "/admin/sms",
            icon: Megaphone,
            color: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
          },
        ]
      : []),
    ...(canViewAudit
      ? [
          {
            label: "Audit trail",
            desc: "Logins and admin changes",
            path: "/admin/audit-logs",
            icon: FileText,
            color: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300",
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        badge={
          <LiveStatusPill
            isLive={isLive}
            isReconnecting={isReconnecting}
            onToggle={toggleLive}
            lastUpdated={lastUpdated}
          />
        }
        title="Command Center"
        description="Live overview of active polls, voter turnout, and election momentum."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {canBroadcastResults && (
              <Button variant="accent" onClick={() => navigate("/admin/results/live")}>
                <Tv className="w-4 h-4" aria-hidden="true" />
                Broadcast mode
              </Button>
            )}
            {canCreateElection && (
              <Button onClick={() => navigate("/admin/elections")}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                New election
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total registered voters"
            value={<AnimatedNumber value={stats.registeredVoters ?? 0} />}
            tone="indigo"
            icon={Users}
            hint={`${stats.votersWhoVoted ?? 0} voted · ${stats.votersNotVoted ?? 0} not voted`}
          />
          <StatCard
            label="Total votes cast"
            value={<AnimatedNumber value={stats.totalVotes ?? 0} />}
            tone="success"
            icon={Vote}
            hint="1 ballot counted per voter"
          />
          <StatCard
            label="Voter turnout"
            value={<AnimatedNumber value={turnoutPct} decimals={1} suffix="%" />}
            tone="cyan"
            icon={TrendingUp}
            hint={`${stats.votersWhoVoted ?? 0} of ${stats.registeredVoters ?? 0} voters`}
          />
          <StatCard
            label="Active elections"
            value={stats.activeElections ?? 0}
            tone={(stats.fraudAlerts ?? 0) > 0 ? "warning" : "violet"}
            icon={CalendarCheck}
            hint={
              (stats.fraudAlerts ?? 0) > 0
                ? `${stats.fraudAlerts} duplicate alerts`
                : "No duplicate alerts"
            }
          />
        </div>
      )}

      {/* Embedded Live-Counting Preview + Turnout Gauge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8 overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-[var(--sv-text)]">
                {isConfidential
                  ? activeElections[0]?.title || "Election participation"
                  : "Live tally preview"}
              </h2>
              <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5">
                {isConfidential
                  ? "Verified voter participation counts"
                  : "Current front-runners across contested positions"}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => navigate("/admin/results")}>
              {isConfidential ? "View participation" : "Full live board"}
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : isConfidential ? (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-[14px] bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/80 dark:border-indigo-400/25">
                <Lock className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-[14px] font-bold text-[var(--sv-text)]">
                    Candidate results are hidden
                  </p>
                  <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5">
                    Only aggregate ballot counts and verified voter participation statuses are available across public-facing displays.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-[14px] bg-[var(--sv-bg)] border border-[var(--sv-border)]">
                  <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--sv-text-muted)]">
                    Eligible Voters
                  </p>
                  <p className="text-[24px] font-extrabold text-[var(--sv-text)] tabular-nums mt-1">
                    <AnimatedNumber value={stats.verifiedVoters ?? 0} />
                  </p>
                </div>
                <div className="p-4 rounded-[14px] bg-[var(--sv-bg)] border border-[var(--sv-border)]">
                  <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--sv-text-muted)]">
                    Ballots Cast
                  </p>
                  <p className="text-[24px] font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                    <AnimatedNumber value={stats.votersWhoVoted ?? 0} />
                  </p>
                </div>
                <div className="p-4 rounded-[14px] bg-[var(--sv-bg)] border border-[var(--sv-border)]">
                  <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--sv-text-muted)]">
                    Remaining Ballots
                  </p>
                  <p className="text-[24px] font-extrabold text-[var(--sv-text)] tabular-nums mt-1">
                    <AnimatedNumber
                      value={Math.max((stats.verifiedVoters ?? 0) - (stats.votersWhoVoted ?? 0), 0)}
                    />
                  </p>
                </div>
              </div>
            </div>
          ) : podiumResults.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={BarChart3}
                title="No live contests yet"
                description="Add candidates to an active election to monitor live counting right here."
                className="border-0 shadow-none py-8"
              />
            </div>
          ) : (
            <div className="p-5 space-y-4">
              {podiumResults.slice(0, 4).map((race, idx) => {
                const palette = getAccentPalette(idx);
                const leader = race.rankings?.[0];
                const share = leader?.sharePct ?? 0;
                return (
                  <div
                    key={race.positionId}
                    onClick={() => navigate("/admin/results")}
                    className="p-4 rounded-[14px] bg-[var(--sv-bg)] border border-[var(--sv-border)] hover:border-[var(--sv-border-strong)] transition-colors cursor-pointer space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                          {race.title}
                        </p>
                        <p className="text-[12px] text-[var(--sv-text-muted)] truncate flex items-center gap-1.5 mt-0.5">
                          <Crown className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />
                          <span>
                            {leader?.name || "Awaiting votes"} · {race.votesCast ?? 0} total votes
                          </span>
                        </p>
                      </div>
                      <span className={`text-[15px] font-extrabold tabular-nums shrink-0 ${palette.softText}`}>
                        <AnimatedNumber value={share} decimals={1} suffix="%" />
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[var(--sv-surface)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-700 ease-out bg-gradient-to-r ${palette.bar}`}
                        style={{ width: `${Math.min(share, 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Turnout Ring + Quick Actions */}
        <div className="lg:col-span-4 space-y-5 flex flex-col">
          <Card className="p-4 sm:p-5 flex items-center justify-between gap-3 sm:gap-4 bg-gradient-to-br from-indigo-50/80 via-white to-cyan-50/70 dark:from-indigo-950/50 dark:via-[#121830] dark:to-cyan-950/30">
            <div className="space-y-1 min-w-0">
              <p className="text-[12px] font-bold text-indigo-600 dark:text-indigo-400">
                Overall turnout
              </p>
              <p className="text-[15px] font-bold text-[var(--sv-text)]">
                Live participation
              </p>
              <p className="text-[12.5px] text-[var(--sv-text-muted)] tabular-nums">
                {stats.votersWhoVoted ?? 0} voted · {stats.votersNotVoted ?? 0} remaining
              </p>
            </div>
            <TurnoutRing percentage={turnoutPct} size={92} strokeWidth={9} />
          </Card>

          <Card className="overflow-hidden flex-1 flex flex-col">
            <div className="px-5 py-3.5 border-b border-[var(--sv-border)]">
              <h2 className="text-[15px] font-bold text-[var(--sv-text)]">Quick actions</h2>
            </div>
            <div className="divide-y divide-[var(--sv-border)] flex-1">
              {quickActions.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => navigate(item.path)}
                    className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-[var(--sv-surface-hover)] transition-colors"
                  >
                    <span className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${item.color}`}>
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-bold text-[var(--sv-text)]">{item.label}</p>
                      <p className="text-[12px] text-[var(--sv-text-muted)] truncate">{item.desc}</p>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--sv-text-muted)] shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      {/* Active Elections Summary Table */}
      <Card className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--sv-text)]">Open elections</h2>
            <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5">
              Polls currently accepting verified ballots
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate("/admin/elections")}>
            Manage all
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : activeElections.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Vote}
              title="No open elections"
              description="Start a draft election to begin collecting votes."
              className="border-0 shadow-none py-8"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-[var(--sv-border)] bg-[var(--sv-surface-hover)] text-[12px] font-bold text-[var(--sv-text-muted)]">
                  <th className="py-3 pl-5 pr-4">Election</th>
                  <th className="py-3 px-4">Schedule</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 pl-4 pr-5 text-right">Votes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sv-border)]">
                {activeElections.slice(0, 5).map((election) => (
                  <tr
                    key={election.id}
                    onClick={() => navigate("/admin/elections")}
                    className="hover:bg-[var(--sv-surface-hover)] transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 pl-5 pr-4">
                      <p className="text-[14px] font-bold text-[var(--sv-text)]">{election.title}</p>
                      <p className="text-[12px] text-[var(--sv-text-muted)] tabular-nums">
                        {election.candidatesCount ?? 0} candidates
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-[13px] text-[var(--sv-text-secondary)] tabular-nums whitespace-nowrap">
                      {formatDateRange(election.startTime, election.endTime)}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge tone={statusToTone(election.status)}>Open Now</Badge>
                    </td>
                    <td className="py-3.5 pl-4 pr-5 text-right text-[14px] font-extrabold text-[var(--sv-text)] tabular-nums">
                      <AnimatedNumber value={election.votes ?? 0} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

export default AdminDashboard;
