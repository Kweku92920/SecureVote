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
import { Button, Modal, Skeleton } from "./ui";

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

// Official SecureVote design-system palettes (always light-theme independent for official reports)
const REPORT_TONES = {
  purple: {
    bg: "#F3F0FF",
    border: "#7C63E6",
    borderSoft: "#C9BCFF",
    iconBg: "#6552F0",
    label: "#3B268F",
    value: "#3F29B5",
    hint: "#5E528A",
    bar: "#6552F0",
    track: "#E4DEFF",
    headerBg: "#F3F0FF",
  },
  green: {
    bg: "#ECFDF5",
    border: "#149368",
    borderSoft: "#A6E8CA",
    iconBg: "#0F9367",
    label: "#0B4F39",
    value: "#057A55",
    hint: "#3B6B5B",
    bar: "#0F9367",
    track: "#D3F7E7",
    headerBg: "#ECFDF5",
  },
  blue: {
    bg: "#EBF6FF",
    border: "#0D7EC1",
    borderSoft: "#A5D7F8",
    iconBg: "#0E83C9",
    label: "#0B4A73",
    value: "#0769A6",
    hint: "#3F6885",
    bar: "#0E83C9",
    track: "#D2ECFD",
    headerBg: "#EBF6FF",
  },
  orange: {
    bg: "#FFF5EB",
    border: "#D95D14",
    borderSoft: "#F8C69A",
    iconBg: "#E25E10",
    label: "#7A3006",
    value: "#C24A06",
    hint: "#80553B",
    bar: "#E25E10",
    track: "#FDE2C7",
    headerBg: "#FFF5EB",
  },
  rose: {
    bg: "#FFF1F3",
    border: "#DC3B5E",
    borderSoft: "#F9BCC9",
    iconBg: "#E0355B",
    label: "#831833",
    value: "#C02046",
    hint: "#874B5A",
    bar: "#E0355B",
    track: "#FDD9E1",
    headerBg: "#FFF1F3",
  },
  violet: {
    bg: "#F6F1FF",
    border: "#8B4CE6",
    borderSoft: "#D2B9FF",
    iconBg: "#8442E6",
    label: "#4C1D95",
    value: "#6D28D9",
    hint: "#65508A",
    bar: "#8442E6",
    track: "#E8D9FF",
    headerBg: "#F6F1FF",
  },
};

const POSITION_PALETTE_KEYS = ["purple", "blue", "green", "orange", "violet"];

const getStatusConfig = (status) => {
  if (status === "BALANCED") {
    return {
      label: "Balanced & Verified",
      badgeText: "BALANCED",
      icon: CheckCircle2,
      bg: "#ECFDF5",
      border: "#149368",
      text: "#0B4F39",
      accent: "#057A55",
      iconBg: "#0F9367",
      pillBg: "#FFFFFF",
      pillText: "#047857",
      pillBorder: "#A7F3D0",
      description:
        "Every participating voter maps to a complete accepted ballot, all position totals match, and zero invalid or duplicate records were detected.",
    };
  }
  if (status === "DISCREPANCY") {
    return {
      label: "Discrepancy Detected",
      badgeText: "DISCREPANCY",
      icon: AlertTriangle,
      bg: "#FFF1F3",
      border: "#DC3B5E",
      text: "#831833",
      accent: "#C02046",
      iconBg: "#E0355B",
      pillBg: "#FFFFFF",
      pillText: "#BE123C",
      pillBorder: "#FECDD3",
      description:
        "One or more reconciliation checks did not pass. Review the flagged records and audit checks below before certifying results.",
    };
  }
  return {
    label: "No Votes Recorded",
    badgeText: "NO VOTES",
    icon: Info,
    bg: "#F8FAFC",
    border: "#94A3B8",
    text: "#334155",
    accent: "#475569",
    iconBg: "#475569",
    pillBg: "#FFFFFF",
    pillText: "#334155",
    pillBorder: "#CBD5E1",
    description: "This election ended with zero votes cast and zero invalid records.",
  };
};

const ANOMALY_TYPE_LABELS = {
  incomplete_ballot: "Incomplete ballot",
  duplicate_vote: "Duplicate record",
  invalid_candidate: "Invalid candidate",
  orphan_voter: "Orphan voter vote",
};

const SectionHeading = ({ index, title, rightContent }) => (
  <div
    className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b"
    style={{ borderColor: "#CDD5F0" }}
  >
    <div className="flex items-center gap-2 min-w-0">
      <span
        className="inline-flex items-center justify-center w-6 h-6 rounded-[7px] text-[11px] font-extrabold text-white shrink-0"
        style={{ background: "linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)" }}
      >
        {index}
      </span>
      <h3
        className="text-[13px] font-extrabold uppercase tracking-[0.04em]"
        style={{ color: "#3B268F" }}
      >
        {title}
      </h3>
    </div>
    {rightContent}
  </div>
);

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

  const totalRegistered = Number(totals.totalRegisteredVoters ?? 0);
  const totalVerified = Number(totals.totalVerifiedVoters ?? 0);
  const totalEligible = Number(totals.totalEligibleVoters ?? 0);
  const totalParticipated = Number(totals.totalVotersParticipated ?? 0);
  const totalAccepted = Number(totals.totalAcceptedBallots ?? 0);
  const totalRejected = Number(totals.totalRejectedSubmissions ?? 0);
  const totalVoteRecords = Number(totals.totalVoteRecords ?? 0);
  const totalInvalid = Number(anomalies.totalInvalidOrIncomplete ?? 0);
  const turnoutPct = Math.min(Math.max(Number(totals.turnoutPct ?? 0), 0), 100);
  const remainingEligible = Math.max(totalEligible - totalParticipated, 0);

  const summaryCards = [
    {
      label: "Total registered voters",
      value: totalRegistered.toLocaleString(),
      hint: "All voter accounts",
      icon: Users,
      tone: "purple",
    },
    {
      label: "Total verified voters",
      value: totalVerified.toLocaleString(),
      hint: "Approved accounts",
      icon: ShieldCheck,
      tone: "blue",
    },
    {
      label: "Total eligible voters",
      value: totalEligible.toLocaleString(),
      hint:
        totals.revokedWithoutVoteCount > 0
          ? `${totals.revokedWithoutVoteCount} revoked without voting`
          : "Eligible to vote",
      icon: ClipboardCheck,
      tone: "violet",
    },
    {
      label: "Voters participated",
      value: totalParticipated.toLocaleString(),
      hint: `${turnoutPct.toFixed(1)}% turnout`,
      icon: Vote,
      tone: "blue",
    },
    {
      label: "Accepted ballots",
      value: totalAccepted.toLocaleString(),
      hint: `${totalVoteRecords.toLocaleString()} position votes`,
      icon: CheckCircle2,
      tone: "green",
    },
    {
      label: "Rejected submissions",
      value: totalRejected.toLocaleString(),
      hint: "Blocked attempts",
      icon: XCircle,
      tone: totalRejected > 0 ? "rose" : "orange",
    },
  ];

  const verificationChecks = [
    {
      label: "Participation matches accepted ballots",
      detail: `${totalParticipated.toLocaleString()} voters · ${totalAccepted.toLocaleString()} ballots`,
      passed: totalParticipated === totalAccepted,
    },
    {
      label: "Zero invalid or incomplete records",
      detail: `${totalInvalid.toLocaleString()} flagged record${totalInvalid === 1 ? "" : "s"}`,
      passed: totalInvalid === 0,
    },
    {
      label: "Duplicate vote record check",
      detail: `${Number(anomalies.duplicateVoteRecordsCount ?? 0).toLocaleString()} duplicate${Number(anomalies.duplicateVoteRecordsCount ?? 0) === 1 ? "" : "s"} detected`,
      passed: Number(anomalies.duplicateVoteRecordsCount ?? 0) === 0,
    },
    {
      label: "Rejected submission audit",
      detail: `${totalRejected.toLocaleString()} blocked attempt${totalRejected === 1 ? "" : "s"} logged`,
      passed: true,
      neutral: totalRejected > 0,
    },
  ];

  return (
    <>
      <Modal
        open={Boolean(election)}
        onClose={onClose}
        title={election ? `Reconciliation Report — ${election.title}` : "Reconciliation Report"}
        description="Official post-election audit summary styled with SecureVote branding for review, printing, and PDF export."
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
            <Skeleton className="h-28 w-full" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
            <Skeleton className="h-44 w-full" />
          </div>
        ) : error ? (
          <div
            className="p-4 rounded-[12px] border text-[13.5px]"
            style={{
              borderColor: "#DC3B5E",
              backgroundColor: "#FFF1F3",
              color: "#831833",
            }}
          >
            {error}
          </div>
        ) : report ? (
          /* Theme-independent branded official paper sheet (always light SecureVote colours) */
          <div
            className="rounded-[16px] overflow-hidden border text-left"
            style={{
              backgroundColor: "#FFFFFF",
              borderColor: "#CDD5F0",
              color: "#0F172A",
              colorScheme: "light",
              boxShadow: "0 4px 18px -6px rgba(79, 70, 229, 0.12), 0 1px 3px rgba(15, 23, 42, 0.05)",
            }}
          >
            {/* Branded SecureVote Gradient Banner */}
            <div
              className="px-5 py-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{
                background: "linear-gradient(135deg, #4F46E5 0%, #6366F1 52%, #7C3AED 100%)",
                color: "#FFFFFF",
              }}
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <span
                  className="w-12 h-12 rounded-[12px] flex items-center justify-center shrink-0 overflow-hidden shadow-md"
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid rgba(255,255,255,0.45)",
                  }}
                >
                  <img
                    src="/securevote-logo.png"
                    alt="SecureVote"
                    className="w-full h-full object-contain scale-[1.24]"
                  />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <p
                    className="text-[11px] font-bold uppercase tracking-[0.09em]"
                    style={{ color: "#E0E7FF" }}
                  >
                    SecureVote · Official Audit Document
                  </p>
                  <h2
                    className="text-[19px] sm:text-[21px] font-extrabold tracking-[-0.02em] leading-tight"
                    style={{ color: "#FFFFFF" }}
                  >
                    Election Reconciliation Report
                  </h2>
                  <p className="text-[13px] font-medium truncate" style={{ color: "#EEF2FF" }}>
                    {report.electionTitle || election?.title || "Untitled Election"}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-[11px] font-extrabold uppercase tracking-[0.05em] border"
                  style={{
                    backgroundColor: statusConfig.pillBg,
                    color: statusConfig.pillText,
                    borderColor: statusConfig.pillBorder,
                  }}
                >
                  <StatusIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {statusConfig.badgeText}
                </span>
                <p
                  className="text-[11px] tabular-nums"
                  style={{ color: "rgba(255,255,255,0.88)" }}
                >
                  Generated {formatDateTime(report.generatedAt)}
                </p>
              </div>
            </div>

            {/* Metadata Strip */}
            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-3 px-5 py-3.5 sm:px-6 border-b text-[11.5px]"
              style={{
                backgroundColor: "#F8F9FF",
                borderColor: "#E3E8F8",
              }}
            >
              <div className="min-w-0 col-span-2 sm:col-span-1 lg:col-span-2">
                <p className="font-semibold uppercase tracking-[0.04em] text-[10px]" style={{ color: "#647194" }}>
                  Report ID
                </p>
                <p
                  className="font-bold truncate mt-0.5 tabular-nums"
                  style={{
                    color: "#0F172A",
                    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: "11px",
                  }}
                  title={report.id}
                >
                  {report.id || "—"}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase tracking-[0.04em] text-[10px]" style={{ color: "#647194" }}>
                  Election Status
                </p>
                <p className="font-bold mt-0.5 uppercase" style={{ color: "#4F46E5" }}>
                  {String(report.electionStatus || "ended")}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase tracking-[0.04em] text-[10px]" style={{ color: "#647194" }}>
                  Period Start
                </p>
                <p className="font-semibold mt-0.5 tabular-nums" style={{ color: "#0F172A" }}>
                  {formatDateTime(report.electionStartTime)}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase tracking-[0.04em] text-[10px]" style={{ color: "#647194" }}>
                  Election Ended
                </p>
                <p className="font-semibold mt-0.5 tabular-nums" style={{ color: "#0F172A" }}>
                  {formatDateTime(report.electionEndTime)}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase tracking-[0.04em] text-[10px]" style={{ color: "#647194" }}>
                  Prepared By
                </p>
                <p className="font-semibold mt-0.5 truncate" style={{ color: "#0F172A" }}>
                  {report.generatedBy?.name || "Super Admin"}
                </p>
              </div>
            </div>

            {/* Report Body */}
            <div className="p-5 sm:p-6 space-y-6">
              {/* Reconciliation Status Verification Banner */}
              <div
                className="p-4 rounded-[14px] border-[1.5px] flex items-start gap-3"
                style={{
                  backgroundColor: statusConfig.bg,
                  borderColor: statusConfig.border,
                  color: statusConfig.text,
                }}
              >
                <span
                  className="w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 mt-0.5 text-white"
                  style={{ backgroundColor: statusConfig.iconBg }}
                >
                  <StatusIcon className="w-4.5 h-4.5" aria-hidden="true" />
                </span>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[14.5px] font-extrabold leading-snug">{statusConfig.label}</p>
                  <p className="text-[12.5px] leading-relaxed" style={{ opacity: 0.92 }}>
                    {statusConfig.description}
                  </p>
                </div>
              </div>

              {/* Section 1: Summary Totals & Turnout Bar */}
              <div>
                <SectionHeading
                  index="1"
                  title="Summary Totals"
                  rightContent={
                    <span
                      className="text-[12px] font-bold tabular-nums"
                      style={{ color: "#0769A6" }}
                    >
                      {turnoutPct.toFixed(1)}% Overall Turnout
                    </span>
                  }
                />

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {summaryCards.map((item) => {
                    const Icon = item.icon;
                    const tone = REPORT_TONES[item.tone];
                    return (
                      <div
                        key={item.label}
                        className="p-3.5 rounded-[14px] border-[1.5px] flex flex-col justify-between gap-2.5"
                        style={{
                          backgroundColor: tone.bg,
                          borderColor: tone.border,
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7.5 h-7.5 rounded-[9px] flex items-center justify-center shrink-0 text-white"
                            style={{ backgroundColor: tone.iconBg }}
                          >
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <span
                            className="text-[11.5px] font-semibold leading-tight"
                            style={{ color: tone.label }}
                          >
                            {item.label}
                          </span>
                        </div>
                        <div className="space-y-0.5">
                          <p
                            className="text-[22px] font-extrabold tabular-nums leading-none"
                            style={{ color: tone.value }}
                          >
                            {item.value}
                          </p>
                          <p className="text-[11px] font-medium" style={{ color: tone.hint }}>
                            {item.hint}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Voter Turnout Visual Bar */}
                <div
                  className="mt-3 p-3.5 rounded-[12px] border space-y-2"
                  style={{
                    backgroundColor: "#F2F9FF",
                    borderColor: "#A5D7F8",
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-bold" style={{ color: "#0B4A73" }}>
                      Voter Turnout &amp; Participation Progress
                    </span>
                    <span className="font-semibold tabular-nums" style={{ color: "#0769A6" }}>
                      {totalParticipated.toLocaleString()} voted · {remainingEligible.toLocaleString()} did not vote
                    </span>
                  </div>
                  <div
                    className="w-full h-3 rounded-full overflow-hidden"
                    style={{ backgroundColor: "#DBEFFE" }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${turnoutPct}%`,
                        background: "linear-gradient(90deg, #0E83C9 0%, #4F46E5 55%, #0F9367 100%)",
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Votes Counted by Position */}
              <div>
                <SectionHeading
                  index="2"
                  title="Votes Counted by Position"
                  rightContent={
                    <span className="text-[12px] font-semibold tabular-nums" style={{ color: "#647194" }}>
                      {positions.length} {positions.length === 1 ? "position" : "positions"}
                    </span>
                  }
                />

                {positions.length === 0 ? (
                  <p className="text-[12.5px] italic" style={{ color: "#647194" }}>
                    No positions were configured for this election.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {positions.map((pos, idx) => {
                      const tone = REPORT_TONES[POSITION_PALETTE_KEYS[idx % POSITION_PALETTE_KEYS.length]];
                      const candidates = Array.isArray(pos.candidates) ? pos.candidates : [];
                      const validVotes = Number(pos.validVotes ?? 0);
                      const invalidVotes = Number(pos.invalidVotes ?? 0);
                      const votesCounted = Number(pos.votesCounted ?? 0);

                      return (
                        <div
                          key={pos.position}
                          className="rounded-[12px] border-[1.5px] overflow-hidden"
                          style={{ borderColor: tone.borderSoft }}
                        >
                          <div
                            className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
                            style={{
                              backgroundColor: tone.headerBg,
                              borderColor: tone.borderSoft,
                            }}
                          >
                            <span className="font-extrabold" style={{ color: tone.label }}>
                              {pos.position}
                            </span>
                            <span
                              className="font-semibold tabular-nums text-[11.5px]"
                              style={{ color: tone.hint }}
                            >
                              Valid: <strong style={{ color: "#057A55" }}>{validVotes.toLocaleString()}</strong> ·{" "}
                              Invalid:{" "}
                              <strong style={{ color: invalidVotes > 0 ? "#C02046" : tone.label }}>
                                {invalidVotes.toLocaleString()}
                              </strong>{" "}
                              · Total: <strong style={{ color: tone.value }}>{votesCounted.toLocaleString()}</strong>
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-[12.5px]">
                              <thead>
                                <tr
                                  className="border-b text-[10.5px] font-bold uppercase tracking-[0.04em]"
                                  style={{
                                    backgroundColor: "#EEF1FD",
                                    borderColor: "#E3E8F8",
                                    color: "#434F6E",
                                  }}
                                >
                                  <th className="py-2 pl-4 pr-3">Candidate</th>
                                  <th className="py-2 px-3">Party / Affiliation</th>
                                  <th className="py-2 px-3 w-[150px]">Share Chart</th>
                                  <th className="py-2 px-3 text-right">Votes</th>
                                  <th className="py-2 pl-3 pr-4 text-right">Share</th>
                                </tr>
                              </thead>
                              <tbody>
                                {candidates.length === 0 ? (
                                  <tr>
                                    <td colSpan={5} className="py-3 px-4 italic" style={{ color: "#647194" }}>
                                      No candidates recorded for this position.
                                    </td>
                                  </tr>
                                ) : (
                                  candidates.map((cand, cIdx) => {
                                    const share = Math.min(Math.max(Number(cand.sharePct ?? 0), 0), 100);
                                    return (
                                      <tr
                                        key={cand.id || cand.name}
                                        className="border-b last:border-b-0"
                                        style={{
                                          borderColor: "#E3E8F8",
                                          backgroundColor: cIdx % 2 === 1 ? "#F8F9FF" : "#FFFFFF",
                                        }}
                                      >
                                        <td className="py-2 pl-4 pr-3 font-semibold" style={{ color: "#0F172A" }}>
                                          {cand.name}
                                        </td>
                                        <td className="py-2 px-3" style={{ color: "#434F6E" }}>
                                          {cand.party || "Independent"}
                                        </td>
                                        <td className="py-2 px-3">
                                          <div
                                            className="w-full h-2 rounded-full overflow-hidden"
                                            style={{ backgroundColor: tone.track }}
                                          >
                                            <div
                                              className="h-full rounded-full"
                                              style={{
                                                width: `${share}%`,
                                                backgroundColor: tone.bar,
                                              }}
                                            />
                                          </div>
                                        </td>
                                        <td className="py-2 px-3 text-right font-bold tabular-nums" style={{ color: "#0F172A" }}>
                                          {Number(cand.votes ?? 0).toLocaleString()}
                                        </td>
                                        <td className="py-2 pl-3 pr-4 text-right font-semibold tabular-nums" style={{ color: tone.value }}>
                                          {Number(cand.sharePct ?? 0).toFixed(1)}%
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                              <tfoot>
                                <tr
                                  className="border-t font-bold"
                                  style={{
                                    backgroundColor: "#F8F9FF",
                                    borderColor: tone.borderSoft,
                                    color: "#0F172A",
                                  }}
                                >
                                  <td colSpan={3} className="py-2 pl-4 pr-3 text-[11.5px] uppercase tracking-[0.03em]" style={{ color: tone.label }}>
                                    Position Total ({pos.position})
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums" style={{ color: tone.value }}>
                                    {votesCounted.toLocaleString()}
                                  </td>
                                  <td className="py-2 pl-3 pr-4 text-right tabular-nums" style={{ color: tone.label }}>
                                    {validVotes > 0 ? "100.0%" : "0.0%"}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 3 & 4: Anomalies and Rejected Submissions */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7">
                  <SectionHeading
                    index="3"
                    title="Invalid or Incomplete Records"
                    rightContent={
                      <span
                        className="px-2 py-0.5 rounded-[7px] text-[11px] font-bold border tabular-nums"
                        style={
                          totalInvalid === 0
                            ? { backgroundColor: "#ECFDF5", borderColor: "#A6E8CA", color: "#057A55" }
                            : { backgroundColor: "#FFF1F3", borderColor: "#F9BCC9", color: "#C02046" }
                        }
                      >
                        {totalInvalid.toLocaleString()} flagged
                      </span>
                    }
                  />

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11.5px] mb-3">
                    {[
                      { label: "Incomplete", value: anomalies.incompleteBallotsCount, tone: REPORT_TONES.orange },
                      { label: "Duplicate", value: anomalies.duplicateVoteRecordsCount, tone: REPORT_TONES.rose },
                      { label: "Invalid cand.", value: anomalies.invalidCandidateRecordsCount, tone: REPORT_TONES.violet },
                      { label: "Orphan voter", value: anomalies.orphanVoterVotesCount, tone: REPORT_TONES.blue },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="p-2.5 rounded-[10px] border-[1.5px]"
                        style={{
                          backgroundColor: stat.tone.bg,
                          borderColor: stat.tone.borderSoft,
                        }}
                      >
                        <p className="font-semibold text-[11px]" style={{ color: stat.tone.label }}>
                          {stat.label}
                        </p>
                        <p className="text-[17px] font-extrabold tabular-nums mt-0.5" style={{ color: stat.tone.value }}>
                          {Number(stat.value ?? 0).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>

                  {anomalyItems.length === 0 ? (
                    <div
                      className="rounded-[10px] border-[1.5px] px-3.5 py-2.5 text-[12.5px] font-medium flex items-center gap-2"
                      style={{
                        backgroundColor: "#ECFDF5",
                        borderColor: "#A6E8CA",
                        color: "#0B4F39",
                      }}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "#0F9367" }} aria-hidden="true" />
                      Zero invalid or incomplete ballot records detected.
                    </div>
                  ) : (
                    <div
                      className="overflow-x-auto rounded-[10px] border"
                      style={{ borderColor: "#E3E8F8" }}
                    >
                      <table className="w-full text-left border-collapse text-[12px]">
                        <thead>
                          <tr
                            className="border-b text-[10.5px] font-bold uppercase tracking-[0.04em]"
                            style={{ backgroundColor: "#FFF1F3", borderColor: "#F9BCC9", color: "#831833" }}
                          >
                            <th className="py-2 pl-3 pr-2">Issue</th>
                            <th className="py-2 px-2">Voter Ref</th>
                            <th className="py-2 pl-2 pr-3">Details</th>
                          </tr>
                        </thead>
                        <tbody>
                          {anomalyItems.map((item, idx) => (
                            <tr
                              key={`${item.type}-${idx}`}
                              className="border-b last:border-b-0"
                              style={{
                                borderColor: "#E3E8F8",
                                backgroundColor: idx % 2 === 1 ? "#FFF6F7" : "#FFFFFF",
                              }}
                            >
                              <td className="py-2 pl-3 pr-2 font-semibold whitespace-nowrap" style={{ color: "#831833" }}>
                                {ANOMALY_TYPE_LABELS[item.type] || item.type}
                              </td>
                              <td
                                className="py-2 px-2 whitespace-nowrap tabular-nums"
                                style={{
                                  color: "#434F6E",
                                  fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
                                  fontSize: "11px",
                                }}
                              >
                                {item.voterRef || "—"}
                              </td>
                              <td className="py-2 pl-2 pr-3" style={{ color: "#434F6E" }}>
                                {item.detail}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5">
                  <SectionHeading
                    index="4"
                    title="Rejected Submissions"
                    rightContent={
                      <span
                        className="px-2 py-0.5 rounded-[7px] text-[11px] font-bold border tabular-nums"
                        style={
                          totalRejected === 0
                            ? { backgroundColor: "#ECFDF5", borderColor: "#A6E8CA", color: "#057A55" }
                            : { backgroundColor: "#FFF5EB", borderColor: "#F8C69A", color: "#C24A06" }
                        }
                      >
                        {totalRejected.toLocaleString()} total
                      </span>
                    }
                  />

                  {rejectedBreakdown.length === 0 ? (
                    <div
                      className="rounded-[10px] border-[1.5px] px-3.5 py-2.5 text-[12.5px] font-medium flex items-center gap-2"
                      style={{
                        backgroundColor: "#FFF9F2",
                        borderColor: "#F8C69A",
                        color: "#7A3006",
                      }}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "#E25E10" }} aria-hidden="true" />
                      No rejected submissions recorded for this election.
                    </div>
                  ) : (
                    <div
                      className="rounded-[10px] border overflow-hidden"
                      style={{ borderColor: "#F8C69A" }}
                    >
                      <table className="w-full text-left border-collapse text-[12.5px]">
                        <thead>
                          <tr
                            className="border-b text-[10.5px] font-bold uppercase tracking-[0.04em]"
                            style={{ backgroundColor: "#FFF5EB", borderColor: "#F8C69A", color: "#7A3006" }}
                          >
                            <th className="py-2 pl-3 pr-2">Reason</th>
                            <th className="py-2 pl-2 pr-3 text-right">Count</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rejectedBreakdown.map((row, idx) => (
                            <tr
                              key={row.reason}
                              className="border-b last:border-b-0"
                              style={{
                                borderColor: "#FDE2C7",
                                backgroundColor: idx % 2 === 1 ? "#FFF9F2" : "#FFFFFF",
                              }}
                            >
                              <td className="py-2 pl-3 pr-2 font-medium" style={{ color: "#7A3006" }}>
                                {row.label || row.reason}
                              </td>
                              <td className="py-2 pl-2 pr-3 text-right font-bold tabular-nums" style={{ color: "#C24A06" }}>
                                {Number(row.count ?? 0).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr
                            className="border-t font-bold"
                            style={{ backgroundColor: "#FFF5EB", borderColor: "#F8C69A", color: "#7A3006" }}
                          >
                            <td className="py-2 pl-3 pr-2 text-[11.5px] uppercase tracking-[0.03em]">
                              Total Rejected
                            </td>
                            <td className="py-2 pl-2 pr-3 text-right tabular-nums" style={{ color: "#C24A06" }}>
                              {totalRejected.toLocaleString()}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Section 5: Verification Summary */}
              <div>
                <SectionHeading index="5" title="Verification Summary" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {verificationChecks.map((check) => (
                    <div
                      key={check.label}
                      className="px-3.5 py-2.5 rounded-[10px] border flex items-center justify-between gap-3 text-[12px]"
                      style={
                        check.neutral
                          ? { backgroundColor: "#FFF9F2", borderColor: "#F8C69A" }
                          : check.passed
                            ? { backgroundColor: "#F2FEF8", borderColor: "#A6E8CA" }
                            : { backgroundColor: "#FFF6F7", borderColor: "#F9BCC9" }
                      }
                    >
                      <div className="min-w-0">
                        <p
                          className="font-bold truncate"
                          style={{
                            color: check.neutral ? "#7A3006" : check.passed ? "#0B4F39" : "#831833",
                          }}
                        >
                          {check.label}
                        </p>
                        <p
                          className="text-[11px] tabular-nums"
                          style={{
                            color: check.neutral ? "#80553B" : check.passed ? "#3B6B5B" : "#874B5A",
                          }}
                        >
                          {check.detail}
                        </p>
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-[6px] text-[10px] font-extrabold uppercase tracking-[0.04em] shrink-0 text-white"
                        style={{
                          backgroundColor: check.neutral ? "#E25E10" : check.passed ? "#0F9367" : "#E0355B",
                        }}
                      >
                        {check.neutral ? "Logged" : check.passed ? "Pass" : "Flag"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Branded Report Footer */}
              <div
                className="pt-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]"
                style={{ borderColor: "#E3E8F8", color: "#647194" }}
              >
                <span className="font-semibold" style={{ color: "#4F46E5" }}>
                  SecureVote Formal Election Reconciliation Report
                </span>
                <span>Confidential — Official Super Admin Stakeholder Copy</span>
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
