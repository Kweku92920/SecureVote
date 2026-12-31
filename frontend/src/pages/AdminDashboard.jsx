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
            color: "bg-[#6552F0] dark:bg-violet-500 text-white shadow-[0_6px_14px_-6px_rgba(101,82,240,0.5)]",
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
            color: "bg-[#8442E6] dark:bg-purple-500 text-white shadow-[0_6px_14px_-6px_rgba(132,66,230,0.5)]",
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
            color: "bg-[#0E83C9] dark:bg-sky-500 text-white shadow-[0_6px_14px_-6px_rgba(14,131,201,0.5)]",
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
            color: "bg-[#E25E10] dark:bg-orange-500 text-white shadow-[0_6px_14px_-6px_rgba(226,94,16,0.5)]",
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
            color: "bg-[#0F9367] dark:bg-emerald-500 text-white shadow-[0_6px_14px_-6px_rgba(15,147,103,0.5)]",
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5 text-left">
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
            tone="orange"
            icon={CalendarCheck}
            hint={
              (stats.fraudAlerts ?? 0) > 0
                ? `${stats.fraudAlerts} duplicate alerts`
                : "No duplicate alerts"
            }
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <LiveStatusPill
          isLive={isLive}
          isReconnecting={isReconnecting}
          onToggle={toggleLive}
          lastUpdated={lastUpdated}
        />
        {(canBroadcastResults || canCreateElection) && (
          <div className="flex flex-wrap items-center gap-2">
            {canBroadcastResults && (
              <Button variant="secondary" size="sm" onClick={() => navigate("/admin/results/live")}>
                <Tv className="w-4 h-4" aria-hidden="true" />
                Broadcast mode
              </Button>
            )}
            {canCreateElection && (
              <Button size="sm" onClick={() => navigate("/admin/elections")}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                New election
              </Button>
            )}
          </div>
        )}
      </div>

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
              <div className="flex items-start gap-3 p-4 rounded-[16px] bg-[#F3F0FF] dark:bg-violet-500/[0.11] border-[1.5px] border-[#7C63E6]/70 dark:border-violet-400/40">
                <span className="w-9 h-9 rounded-[10px] bg-[#6552F0] dark:bg-violet-500 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-4.5 h-4.5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[14px] font-bold text-[#3B268F] dark:text-violet-200">
                    Candidate results are hidden
                  </p>
                  <p className="text-[12.5px] text-[#5E528A] dark:text-violet-300/80 mt-0.5">
                    Only aggregate ballot counts and verified voter participation statuses are available across public-facing displays.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-[16px] bg-[#F3F0FF] dark:bg-violet-500/[0.11] border-[1.5px] border-[#7C63E6]/65 dark:border-violet-400/40">
                  <p className="text-[12px] font-semibold text-[#3B268F] dark:text-violet-200">
                    Eligible Voters
                  </p>
                  <p className="text-[26px] font-extrabold text-[#3F29B5] dark:text-violet-200 tabular-nums mt-1.5">
                    <AnimatedNumber value={stats.verifiedVoters ?? 0} />
                  </p>
                </div>
                <div className="p-4 rounded-[16px] bg-[#ECFDF5] dark:bg-emerald-500/[0.10] border-[1.5px] border-[#149368]/65 dark:border-emerald-400/40">
                  <p className="text-[12px] font-semibold text-[#0B4F39] dark:text-emerald-200">
                    Ballots Cast
                  </p>
                  <p className="text-[26px] font-extrabold text-[#057A55] dark:text-emerald-300 tabular-nums mt-1.5">
                    <AnimatedNumber value={stats.votersWhoVoted ?? 0} />
                  </p>
                </div>
                <div className="p-4 rounded-[16px] bg-[#FFF5EB] dark:bg-orange-500/[0.11] border-[1.5px] border-[#D95D14]/65 dark:border-orange-400/40">
                  <p className="text-[12px] font-semibold text-[#7A3006] dark:text-orange-200">
                    Remaining Ballots
                  </p>
                  <p className="text-[26px] font-extrabold text-[#C24A06] dark:text-orange-300 tabular-nums mt-1.5">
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
                className="border-0 shadow-none py-8 bg-transparent"
              />
            </div>
          ) : (
            <div className="p-5 space-y-3.5">
              {podiumResults.slice(0, 4).map((race, idx) => {
                const palette = getAccentPalette(idx);
                const leader = race.rankings?.[0];
                const share = leader?.sharePct ?? 0;
                return (
                  <div
                    key={race.positionId}
                    onClick={() => navigate("/admin/results")}
                    className={`p-4 rounded-[16px] border-[1.5px] transition-all duration-200 hover:-translate-y-0.5 cursor-pointer space-y-2.5 ${palette.softBg} ${palette.border} ${palette.hoverBorder}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className={`text-[14px] font-bold truncate ${palette.label}`}>
                          {race.title}
                        </p>
                        <p className={`text-[12px] font-medium truncate flex items-center gap-1.5 mt-0.5 ${palette.hint}`}>
                          <Crown className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />
                          <span>
                            {leader?.name || "Awaiting votes"} · {race.votesCast ?? 0} total votes
                          </span>
                        </p>
                      </div>
                      <span className={`text-[16px] font-extrabold tabular-nums shrink-0 ${palette.softText}`}>
                        <AnimatedNumber value={share} decimals={1} suffix="%" />
                      </span>
                    </div>
                    <div className={`h-2.5 rounded-full overflow-hidden ${palette.trackBg}`}>
                      <div
                        className={`h-full rounded-full transition-[width] duration-700 ease-out ${palette.solidBar}`}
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
          <Card
            tone="blue"
            className="p-5 flex items-center justify-between gap-3 sm:gap-4"
          >
            <div className="space-y-1 min-w-0">
              <p className="text-[12.5px] font-semibold text-[#0B4A73] dark:text-sky-200">
                Overall turnout
              </p>
              <p className="text-[16px] font-bold text-[#0769A6] dark:text-sky-300">
                Live participation
              </p>
              <p className="text-[12.5px] font-medium text-[#3F6885] dark:text-sky-300/80 tabular-nums">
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
                    className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-[var(--sv-surface-hover)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sv-accent)]"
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
