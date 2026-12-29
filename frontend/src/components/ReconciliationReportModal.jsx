import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Info,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
  Vote,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { cleanupReconciliationPrintMode, printReconciliationReport } from "../lib/printReport";
import ReconciliationPrintDocument from "./ReconciliationPrintDocument";
import { Badge, Button, Modal, Skeleton, getCardTone } from "./ui";

const formatDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getStatusConfig = (status) => {
  if (status === "BALANCED") {
    return {
      label: "Balanced & Verified",
      tone: "success",
      icon: CheckCircle2,
      bannerClass:
        "bg-[#ECFDF5] dark:bg-emerald-500/[0.11] border-[1.5px] border-[#149368]/75 dark:border-emerald-400/45 text-[#0B4F39] dark:text-emerald-200",
      description:
        "Every participating voter maps to a complete accepted ballot, all position totals match, and zero invalid or duplicate records were detected.",
    };
  }
  if (status === "DISCREPANCY") {
    return {
      label: "Discrepancy Detected",
      tone: "danger",
      icon: AlertTriangle,
      bannerClass:
        "bg-[#FFF1F3] dark:bg-rose-500/[0.11] border-[1.5px] border-[#DC3B5E]/75 dark:border-rose-400/45 text-[#831833] dark:text-rose-200",
      description:
        "One or more reconciliation checks did not pass. Review the flagged records and audit checks below before certifying results.",
    };
  }
  return {
    label: "No Votes Recorded",
    tone: "neutral",
    icon: Info,
    bannerClass:
      "bg-[#F8FAFC] dark:bg-slate-800/60 border-[1.5px] border-[#94A3B8]/70 dark:border-slate-600/70 text-[#334155] dark:text-slate-200",
    description: "This election ended with zero votes cast and zero invalid records.",
  };
};

const ANOMALY_TYPE_LABELS = {
  incomplete_ballot: "Incomplete ballot",
  duplicate_vote: "Duplicate record",
  invalid_candidate: "Invalid candidate",
  orphan_voter: "Orphan voter vote",
};

const ReconciliationReportModal = ({ election, onClose }) => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const electionId = election?.id;

  const generateReport = useCallback(async (targetId) => {
    if (!targetId) return;
    setGenerating(true);
    setError("");
    try {
      const fresh = await api.post(
        `/elections/${encodeURIComponent(targetId)}/reconciliation-report`,
        {}
      );
      setReport(fresh);
      toast.success("Reconciliation report generated.");
    } catch (err) {
      setError(err.message || "Could not generate reconciliation report.");
      toast.error(err.message || "Could not generate reconciliation report.");
    } finally {
      setGenerating(false);
    }
  }, []);

  useEffect(() => {
    if (!electionId) {
      setReport(null);
      setError("");
      return undefined;
    }

    let active = true;
    const loadOrGenerate = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await api.get(
          `/elections/${encodeURIComponent(electionId)}/reconciliation-report`
        );
        if (active) setReport(data);
      } catch (err) {
        if (!active) return;
        if (err.status === 404) {
          try {
            const created = await api.post(
              `/elections/${encodeURIComponent(electionId)}/reconciliation-report`,
              {}
            );
            if (active) setReport(created);
          } catch (genErr) {
            if (active) setError(genErr.message || "Could not generate reconciliation report.");
          }
        } else {
          setError(err.message || "Could not load reconciliation report.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadOrGenerate();
    return () => {
      active = false;
    };
  }, [electionId]);

  useEffect(() => () => cleanupReconciliationPrintMode(), []);

  const handlePrint = () => {
    if (!report) return;
    const outcome = printReconciliationReport(report);
    if (!outcome.ok) {
      toast.error(
        "Your browser blocked printing in this window. Open the app in a separate tab and try again."
      );
    }
  };

  const statusConfig = getStatusConfig(report?.reconciliationStatus);
  const StatusIcon = statusConfig.icon;
  const totals = report?.totals || {};
  const anomalies = report?.anomalies || {};
  const positions = Array.isArray(report?.positions) ? report.positions : [];
  const rejectedBreakdown = Array.isArray(report?.rejectedBreakdown)
    ? report.rejectedBreakdown
    : [];
  const anomalyItems = Array.isArray(anomalies.items) ? anomalies.items : [];

  const summaryCards = [
    {
      label: "Total registered voters",
      value: Number(totals.totalRegisteredVoters ?? 0).toLocaleString(),
      hint: "All voter accounts",
      icon: Users,
      tone: "purple",
    },
    {
      label: "Total verified voters",
      value: Number(totals.totalVerifiedVoters ?? 0).toLocaleString(),
      hint: "Approved accounts",
      icon: ShieldCheck,
      tone: "blue",
    },
    {
      label: "Total eligible voters",
      value: Number(totals.totalEligibleVoters ?? 0).toLocaleString(),
      hint:
        totals.revokedWithoutVoteCount > 0
          ? `${totals.revokedWithoutVoteCount} revoked without voting`
          : "Eligible to vote",
      icon: ClipboardCheck,
      tone: "violet",
    },
    {
      label: "Voters participated",
      value: Number(totals.totalVotersParticipated ?? 0).toLocaleString(),
      hint: `${Number(totals.turnoutPct ?? 0).toFixed(1)}% turnout`,
      icon: Vote,
      tone: "blue",
    },
    {
      label: "Accepted ballots",
      value: Number(totals.totalAcceptedBallots ?? 0).toLocaleString(),
      hint: `${Number(totals.totalVoteRecords ?? 0).toLocaleString()} position votes`,
      icon: CheckCircle2,
      tone: "green",
    },
    {
      label: "Rejected submissions",
      value: Number(totals.totalRejectedSubmissions ?? 0).toLocaleString(),
      hint: "Blocked attempts",
      icon: XCircle,
      tone: Number(totals.totalRejectedSubmissions ?? 0) > 0 ? "rose" : "orange",
    },
  ];

  return (
    <>
    <Modal
      open={Boolean(election)}
      onClose={onClose}
      title={election ? `Reconciliation Report — ${election.title}` : "Reconciliation Report"}
      description="Official post-election audit summary generated for Super Admin review and printing."
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {election && (
            <Button
              variant="secondary"
              onClick={() => generateReport(election.id)}
              loading={generating}
              disabled={loading}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Refresh snapshot
            </Button>
          )}
          <Button onClick={handlePrint} disabled={!report || loading}>
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print report
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-20 w-full" />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
          <Skeleton className="h-44 w-full" />
        </div>
      ) : error ? (
        <div className="p-4 rounded-[12px] border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 text-[13.5px] text-rose-800 dark:text-rose-200">
          {error}
        </div>
      ) : report ? (
        <div className="space-y-5 text-left">
          {/* Status Banner */}
          <div className={`p-4 rounded-[14px] border ${statusConfig.bannerClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <StatusIcon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-extrabold">{statusConfig.label}</span>
                    <Badge tone={statusConfig.tone}>
                      {String(report.reconciliationStatus || "").replace("_", " ")}
                    </Badge>
                  </div>
                  <p className="text-[12.5px] opacity-90 leading-relaxed">
                    {statusConfig.description}
                  </p>
                </div>
              </div>
              <div className="text-[11.5px] tabular-nums shrink-0 sm:text-right space-y-0.5 opacity-85">
                <p className="font-mono break-all">ID: {report.id}</p>
                <p>Generated: {formatDateTime(report.generatedAt)}</p>
                <p>By: {report.generatedBy?.name || "Super Admin"}</p>
              </div>
            </div>
          </div>

          {/* 6 Core Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {summaryCards.map((item) => {
              const Icon = item.icon;
              const palette = getCardTone(item.tone);
              return (
                <div
                  key={item.label}
                  className={`p-4 rounded-[16px] border-[1.5px] flex flex-col justify-between gap-3 ${palette.surface} ${palette.border}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7.5 h-7.5 rounded-[9px] flex items-center justify-center shrink-0 ${palette.iconBox}`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <span className={`text-[12px] font-semibold leading-tight truncate ${palette.label}`}>
                      {item.label}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    <p className={`text-[22px] font-extrabold tabular-nums leading-none ${palette.value}`}>
                      {item.value}
                    </p>
                    <p className={`text-[11.5px] font-medium ${palette.hint}`}>{item.hint}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Votes Counted by Position */}
          <div className="space-y-3">
            <h3 className="text-[13.5px] font-bold text-[var(--sv-text)]">
              Votes counted for each position
            </h3>
            {positions.length === 0 ? (
              <p className="text-[12.5px] text-[var(--sv-text-muted)]">
                No positions were configured for this election.
              </p>
            ) : (
              positions.map((pos) => (
                <div
                  key={pos.position}
                  className="rounded-[12px] border border-[var(--sv-border)] overflow-hidden"
                >
                  <div className="px-4 py-2 bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-bold text-[var(--sv-text)]">{pos.position}</span>
                    <span className="font-semibold text-[var(--sv-text-secondary)] tabular-nums">
                      Valid: {Number(pos.validVotes ?? 0).toLocaleString()} · Invalid:{" "}
                      {Number(pos.invalidVotes ?? 0).toLocaleString()} · Total:{" "}
                      {Number(pos.votesCounted ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[var(--sv-border)] text-[var(--sv-text-muted)]">
                          <th className="py-2 pl-4 pr-3 font-medium">Candidate</th>
                          <th className="py-2 px-3 font-medium">Party</th>
                          <th className="py-2 px-3 text-right font-medium">Votes</th>
                          <th className="py-2 pl-3 pr-4 text-right font-medium">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--sv-border)]">
                        {(pos.candidates || []).map((cand) => (
                          <tr key={cand.id}>
                            <td className="py-2 pl-4 pr-3 font-semibold text-[var(--sv-text)]">
                              {cand.name}
                            </td>
                            <td className="py-2 px-3 text-[var(--sv-text-secondary)]">
                              {cand.party || "Independent"}
                            </td>
                            <td className="py-2 px-3 text-right font-bold tabular-nums text-[var(--sv-text)]">
                              {Number(cand.votes ?? 0).toLocaleString()}
                            </td>
                            <td className="py-2 pl-3 pr-4 text-right tabular-nums text-[var(--sv-text-secondary)]">
                              {Number(cand.sharePct ?? 0).toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Invalid / Incomplete Records & Rejected Submissions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 space-y-3 rounded-[16px] border-[1.5px] border-[#0D7EC1]/45 dark:border-sky-400/30 bg-[#F2F9FF] dark:bg-sky-500/[0.08] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-bold text-[#0B4A73] dark:text-sky-200">
                  Invalid or incomplete ballot records
                </h3>
                <Badge
                  tone={
                    Number(anomalies.totalInvalidOrIncomplete ?? 0) === 0 ? "success" : "danger"
                  }
                >
                  {Number(anomalies.totalInvalidOrIncomplete ?? 0).toLocaleString()} flagged
                </Badge>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11.5px]">
                <div className="p-2.5 rounded-[12px] bg-[#FFF5EB] dark:bg-orange-500/[0.11] border-[1.5px] border-[#E6732A]/45 dark:border-orange-400/30">
                  <p className="text-[#80553B] dark:text-orange-300/80 font-medium">Incomplete</p>
                  <p className="text-[16px] font-extrabold text-[#C24A06] dark:text-orange-300 tabular-nums">
                    {Number(anomalies.incompleteBallotsCount ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-2.5 rounded-[12px] bg-[#FFF1F3] dark:bg-rose-500/[0.11] border-[1.5px] border-[#E35776]/45 dark:border-rose-400/30">
                  <p className="text-[#874B5A] dark:text-rose-300/80 font-medium">Duplicate</p>
                  <p className="text-[16px] font-extrabold text-[#C02046] dark:text-rose-300 tabular-nums">
                    {Number(anomalies.duplicateVoteRecordsCount ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-2.5 rounded-[12px] bg-[#F3F0FF] dark:bg-violet-500/[0.11] border-[1.5px] border-[#8B74EC]/45 dark:border-violet-400/30">
                  <p className="text-[#5E528A] dark:text-violet-300/80 font-medium">Invalid cand.</p>
                  <p className="text-[16px] font-extrabold text-[#3F29B5] dark:text-violet-200 tabular-nums">
                    {Number(anomalies.invalidCandidateRecordsCount ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-2.5 rounded-[12px] bg-[#EBF6FF] dark:bg-sky-500/[0.11] border-[1.5px] border-[#1D8ECF]/45 dark:border-sky-400/30">
                  <p className="text-[#3F6885] dark:text-sky-300/80 font-medium">Orphan voter</p>
                  <p className="text-[16px] font-extrabold text-[#0769A6] dark:text-sky-300 tabular-nums">
                    {Number(anomalies.orphanVoterVotesCount ?? 0).toLocaleString()}
                  </p>
                </div>
              </div>
              {anomalyItems.length === 0 ? (
                <p className="text-[12.5px] font-medium text-[#0B4F39] dark:text-emerald-200 bg-[#ECFDF5] dark:bg-emerald-500/[0.11] border-[1.5px] border-[#149368]/60 dark:border-emerald-400/35 rounded-[12px] p-2.5">
                  Zero invalid or incomplete ballot records detected.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)]">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <tbody className="divide-y divide-[var(--sv-border)]">
                      {anomalyItems.map((item, idx) => (
                        <tr key={`${item.type}-${idx}`}>
                          <td className="py-2 pl-3 pr-2 font-semibold whitespace-nowrap text-[var(--sv-text)]">
                            {ANOMALY_TYPE_LABELS[item.type] || item.type}
                          </td>
                          <td className="py-2 px-2 font-mono text-[var(--sv-text-muted)] whitespace-nowrap">
                            {item.voterRef || "—"}
                          </td>
                          <td className="py-2 pl-2 pr-3 text-[var(--sv-text-secondary)]">
                            {item.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-3 rounded-[16px] border-[1.5px] border-[#E6732A]/45 dark:border-orange-400/30 bg-[#FFF9F2] dark:bg-orange-500/[0.08] p-4">
              <h3 className="text-[13.5px] font-bold text-[#7A3006] dark:text-orange-200">
                Rejected submissions
              </h3>
              {rejectedBreakdown.length === 0 ? (
                <p className="text-[12.5px] text-[#80553B] dark:text-orange-300/80 bg-white/70 dark:bg-black/20 border border-[#E6732A]/25 dark:border-orange-400/20 rounded-[12px] p-2.5">
                  No rejected submissions recorded for this election.
                </p>
              ) : (
                <div className="divide-y divide-[#E6732A]/20 dark:divide-orange-400/20 rounded-[12px] border border-[#E6732A]/35 dark:border-orange-400/25 bg-white/75 dark:bg-black/20 overflow-hidden">
                  {rejectedBreakdown.map((row) => (
                    <div
                      key={row.reason}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-[12.5px]"
                    >
                      <span className="text-[#7A3006] dark:text-orange-200 font-medium">
                        {row.label || row.reason}
                      </span>
                      <span className="font-bold text-[#C24A06] dark:text-orange-300 tabular-nums">
                        {Number(row.count ?? 0).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
    <ReconciliationPrintDocument report={report} />
    </>
  );
};

export default ReconciliationReportModal;
