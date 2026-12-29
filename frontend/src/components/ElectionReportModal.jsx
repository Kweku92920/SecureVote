import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Printer,
  RefreshCw,
} from "lucide-react";
import { Badge, Button, Modal, Skeleton } from "./ui";

const formatTimestamp = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const formatTrigger = (trigger) => {
  if (trigger === "auto_on_end") return "Auto-generated when election ended";
  if (trigger === "manual_regenerate") return "Manually regenerated";
  if (trigger === "on_demand") return "Generated on demand";
  return trigger || "System generated";
};

const slugify = (value) =>
  String(value || "election")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "election";

const getCleanReport = (report) => {
  if (!report) return null;
  const clean = { ...report };
  delete clean.tallyFingerprint;
  delete clean.auditChainVerification;
  return clean;
};

const buildSummaryItems = (report) => [
  {
    label: "Total registered voters",
    value: Number(report.totalRegisteredVoters ?? 0).toLocaleString(),
  },
  {
    label: "Total verified voters",
    value: Number(report.totalVerifiedVoters ?? 0).toLocaleString(),
  },
  {
    label: "Total eligible voters",
    value: Number(report.totalEligibleVoters ?? 0).toLocaleString(),
  },
  {
    label: "Total participated",
    value: Number(report.totalVotersParticipated ?? 0).toLocaleString(),
    hint: `${Number(report.turnoutPct ?? 0).toFixed(1)}% turnout`,
  },
  {
    label: "Accepted ballots",
    value: Number(report.totalAcceptedBallots ?? 0).toLocaleString(),
  },
  {
    label: "Rejected submissions",
    value: Number(report.totalRejectedSubmissions ?? 0).toLocaleString(),
  },
];

const buildAnomalyRows = (anomalies) => [
  { label: "Incomplete ballots", value: Number(anomalies.incompleteBallots ?? 0) },
  { label: "Extra-vote ballots", value: Number(anomalies.extraVoteBallots ?? 0) },
  {
    label: "Duplicate voter-position records",
    value: Number(anomalies.duplicateVoterPositionRows ?? 0),
  },
  { label: "Votes for missing candidates", value: Number(anomalies.invalidCandidateVotes ?? 0) },
  { label: "Votes for undeclared positions", value: Number(anomalies.invalidPositionVotes ?? 0) },
  { label: "Orphaned voter vote records", value: Number(anomalies.orphanedVoterVotes ?? 0) },
];

const PrintableReportSheet = ({ report }) => {
  if (!report) return null;
  const isReconciled = report.reconciliationStatus === "reconciled";
  const anomalies = report.invalidOrIncompleteRecords || {};
  const positions = Array.isArray(report.votesByPosition) ? report.votesByPosition : [];
  const issues = Array.isArray(report.reconciliationIssues) ? report.reconciliationIssues : [];
  const rejectionEntries = Object.entries(report.rejectionReasons || {}).sort(
    (a, b) => Number(b[1]) - Number(a[1])
  );
  const summaryItems = buildSummaryItems(report);
  const anomalyRows = buildAnomalyRows(anomalies);

  return (
    <div className="sv-report-print-portal hidden print:block bg-white text-slate-900 font-sans">
      <div className="space-y-6 text-left">
        {/* Header */}
        <header className="border-b-2 border-slate-900 pb-4 sv-print-avoid-break">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
            SecureVote · Post-Election Reconciliation Report
          </p>
          <h1 className="text-[24px] font-bold text-slate-900 mt-1 leading-tight">
            {report.electionTitle}
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-600 mt-2">
            <span>Generated: {formatTimestamp(report.generatedAt)}</span>
            <span>
              {formatTrigger(report.trigger)} · By {report.generatedBy || "system"}
            </span>
          </div>
        </header>

        {/* Reconciliation status */}
        <section
          className={`rounded-lg border-2 p-4 sv-print-avoid-break ${
            isReconciled ? "border-emerald-700 bg-emerald-50" : "border-rose-700 bg-rose-50"
          }`}
        >
          <p
            className={`text-[15px] font-bold ${
              isReconciled ? "text-emerald-900" : "text-rose-900"
            }`}
          >
            Reconciliation status: {isReconciled ? "Reconciled" : "Discrepancy detected"}
          </p>
          <p className="text-[12.5px] text-slate-700 mt-1 leading-relaxed">
            {isReconciled
              ? "Recorded votes match stored ballot totals across every position and no incomplete or invalid ballot records were found."
              : "One or more counting or ballot-record discrepancies were detected. Review the flagged items below before certifying results."}
          </p>
          {issues.length > 0 && (
            <ul className="list-disc pl-5 mt-2 space-y-1 text-[12px] font-medium text-rose-900">
              {issues.map((issue, idx) => (
                <li key={idx}>{issue}</li>
              ))}
            </ul>
          )}
        </section>

        {/* Voter & ballot summary */}
        <section className="space-y-2.5 sv-print-avoid-break">
          <h2 className="text-[12px] font-bold uppercase tracking-wider text-slate-600">
            Voter &amp; Ballot Summary
          </h2>
          <div className="grid grid-cols-3 gap-3">
            {summaryItems.map((item) => (
              <div key={item.label} className="rounded-lg border border-slate-300 p-3">
                <p className="text-[11px] font-medium text-slate-600">{item.label}</p>
                <p className="text-[20px] font-bold text-slate-900 mt-1 tabular-nums leading-tight">
                  {item.value}
                </p>
                {item.hint && (
                  <p className="text-[11px] font-semibold text-slate-700 mt-0.5 tabular-nums">
                    {item.hint}
                  </p>
                )}
              </div>
            ))}
          </div>
          {rejectionEntries.length > 0 && (
            <div className="rounded-lg border border-slate-300 p-3 space-y-1.5 mt-2">
              <p className="text-[11.5px] font-bold text-slate-700">
                Rejected submission breakdown (anonymous)
              </p>
              <table className="w-full text-[12px] border-collapse">
                <tbody className="divide-y divide-slate-200">
                  {rejectionEntries.map(([reason, count]) => (
                    <tr key={reason}>
                      <td className="py-1 text-slate-700">{reason}</td>
                      <td className="py-1 text-right font-semibold text-slate-900 tabular-nums">
                        {Number(count).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Votes counted by position */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-slate-300 pb-1.5">
            <h2 className="text-[12px] font-bold uppercase tracking-wider text-slate-600">
              Votes Counted by Position
            </h2>
            <p className="text-[11.5px] text-slate-600 tabular-nums">
              Position total sum:{" "}
              <strong className="text-slate-900">
                {Number(report.sumOfPositionVotes ?? 0).toLocaleString()}
              </strong>{" "}
              · Stored vote rows:{" "}
              <strong className="text-slate-900">
                {Number(report.totalVoteRowsInDb ?? 0).toLocaleString()}
              </strong>
            </p>
          </div>
          {positions.length === 0 ? (
            <p className="text-[12.5px] text-slate-600">
              No positions or candidates recorded for this election.
            </p>
          ) : (
            <div className="space-y-3">
              {positions.map((pos) => (
                <div
                  key={pos.position}
                  className="rounded-lg border border-slate-300 overflow-hidden sv-print-avoid-break"
                >
                  <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-300 flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-slate-900">{pos.position}</span>
                    <span className="text-[11.5px] font-semibold text-slate-700 tabular-nums">
                      {Number(pos.totalVotes ?? 0).toLocaleString()} valid{" "}
                      {Number(pos.totalVotes) === 1 ? "vote" : "votes"}
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse text-[12.5px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-600">
                        <th className="py-1.5 pl-3.5 pr-3 font-semibold">Candidate</th>
                        <th className="py-1.5 px-3 font-semibold text-right">Votes</th>
                        <th className="py-1.5 pl-3 pr-3.5 font-semibold text-right">
                          Position share
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(pos.candidates || []).map((cand) => (
                        <tr key={cand.candidateId}>
                          <td className="py-1.5 pl-3.5 pr-3 font-medium text-slate-900">
                            {cand.name}
                          </td>
                          <td className="py-1.5 px-3 text-right font-semibold text-slate-900 tabular-nums">
                            {Number(cand.votes ?? 0).toLocaleString()}
                          </td>
                          <td className="py-1.5 pl-3 pr-3.5 text-right text-slate-700 tabular-nums">
                            {Number(cand.sharePct ?? 0).toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Invalid or incomplete ballot records */}
        <section className="space-y-2.5 sv-print-avoid-break">
          <div className="flex items-center justify-between gap-2 border-b border-slate-300 pb-1.5">
            <h2 className="text-[12px] font-bold uppercase tracking-wider text-slate-600">
              Invalid or Incomplete Ballot Records
            </h2>
            <span className="text-[12px] font-bold text-slate-900 tabular-nums">
              {Number(anomalies.total ?? 0)} total
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {anomalyRows.map((row) => (
              <div
                key={row.label}
                className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-[11.5px] ${
                  row.value > 0
                    ? "border-rose-700 bg-rose-50 text-rose-900"
                    : "border-slate-300 text-slate-700"
                }`}
              >
                <span>{row.label}</span>
                <span className="font-bold tabular-nums shrink-0">{row.value}</span>
              </div>
            ))}
          </div>
        </section>

        <footer className="pt-3 border-t border-slate-300 flex items-center justify-between text-[11px] text-slate-500">
          <span>Contains aggregate counts only — no voter identities or ballot choices.</span>
          <span>Printed from SecureVote</span>
        </footer>
      </div>
    </div>
  );
};

const ElectionReportModal = ({
  open,
  report,
  loading = false,
  regenerating = false,
  canRegenerate = false,
  onClose,
  onRegenerate,
}) => {
  const cleanReport = getCleanReport(report);
  const hasReport = Boolean(cleanReport);

  // Mark document body so @media print hides app chrome and prints only the clean report portal
  useEffect(() => {
    if (!open || !hasReport) return undefined;
    document.body.classList.add("sv-printing-report");
    return () => {
      document.body.classList.remove("sv-printing-report");
    };
  }, [open, hasReport]);

  const handleExportJson = () => {
    if (!cleanReport) return;
    const blob = new Blob([JSON.stringify(cleanReport, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `reconciliation-report-${slugify(cleanReport.electionTitle)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    if (!cleanReport) return;
    document.body.classList.add("sv-printing-report");
    window.print();
  };

  const isReconciled = cleanReport?.reconciliationStatus === "reconciled";
  const anomalies = cleanReport?.invalidOrIncompleteRecords || {};
  const positions = Array.isArray(cleanReport?.votesByPosition) ? cleanReport.votesByPosition : [];
  const issues = Array.isArray(cleanReport?.reconciliationIssues)
    ? cleanReport.reconciliationIssues
    : [];
  const rejectionEntries = Object.entries(cleanReport?.rejectionReasons || {}).sort(
    (a, b) => Number(b[1]) - Number(a[1])
  );
  const summaryItems = cleanReport ? buildSummaryItems(cleanReport) : [];
  const anomalyRows = buildAnomalyRows(anomalies);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        title={
          cleanReport
            ? `Reconciliation Report — ${cleanReport.electionTitle}`
            : "Election Reconciliation Report"
        }
        description="Post-election verification snapshot covering voters, ballots, position totals, and ballot-record anomalies. Contains no voter identities or ballot choices."
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2.5 w-full no-print">
            {canRegenerate && cleanReport && onRegenerate && (
              <Button
                variant="secondary"
                onClick={() => onRegenerate(cleanReport.electionId)}
                disabled={regenerating || loading}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${regenerating ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {regenerating ? "Re-verifying..." : "Regenerate report"}
              </Button>
            )}
            {cleanReport && (
              <>
                <Button variant="secondary" onClick={handleExportJson} disabled={loading}>
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export JSON
                </Button>
                <Button variant="secondary" onClick={handlePrint} disabled={loading}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print report
                </Button>
              </>
            )}
            <Button onClick={onClose}>Close</Button>
          </div>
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
        ) : !cleanReport ? (
          <div className="py-8 text-center space-y-2">
            <FileCheck2 className="w-8 h-8 mx-auto text-[var(--sv-text-muted)]" aria-hidden="true" />
            <p className="text-[14px] font-semibold text-[var(--sv-text)]">No report available</p>
            <p className="text-[13px] text-[var(--sv-text-muted)]">
              A reconciliation report is generated automatically when an election is closed.
            </p>
          </div>
        ) : (
          <div className="space-y-6 text-left">
            {/* Quick print/export bar visible immediately without scrolling */}
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <p className="text-[12px] text-[var(--sv-text-muted)]">
                Generated {formatTimestamp(cleanReport.generatedAt)}
              </p>
              <div className="inline-flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={handlePrint}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print report
                </Button>
                <Button variant="ghost" size="sm" onClick={handleExportJson}>
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export JSON
                </Button>
              </div>
            </div>

            {/* Reconciliation status banner */}
            <div
              className={`rounded-[16px] border p-4 flex flex-col sm:flex-row sm:items-start gap-3 ${
                isReconciled
                  ? "bg-[var(--sv-success-soft)] border-[var(--sv-success-border)]"
                  : "bg-[var(--sv-danger-soft)] border-[var(--sv-danger-border)]"
              }`}
            >
              {isReconciled ? (
                <CheckCircle2
                  className="w-5 h-5 text-[var(--sv-success-text)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="w-5 h-5 text-[var(--sv-danger-text)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p
                    className={`text-[14.5px] font-bold ${
                      isReconciled
                        ? "text-[var(--sv-success-text)]"
                        : "text-[var(--sv-danger-text)]"
                    }`}
                  >
                    {isReconciled
                      ? "Reconciliation status: Reconciled"
                      : "Reconciliation status: Discrepancy detected"}
                  </p>
                  <Badge tone={isReconciled ? "success" : "danger"}>
                    {isReconciled ? "Verified" : "Review required"}
                  </Badge>
                </div>
                <p className="text-[13px] text-[var(--sv-text-secondary)] leading-relaxed">
                  {isReconciled
                    ? "Recorded votes match stored ballot totals across every position and no incomplete or invalid ballot records were found."
                    : "One or more counting or ballot-record discrepancies were detected. Review the flagged items below before certifying results."}
                </p>
                {issues.length > 0 && (
                  <ul className="list-disc pl-5 pt-1.5 space-y-1 text-[12.5px] font-medium text-[var(--sv-danger-text)]">
                    {issues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Participation & ballot summary */}
            <section className="space-y-2.5">
              <h3 className="text-[13px] font-bold uppercase tracking-wider text-[var(--sv-text-muted)]">
                Voter &amp; ballot summary
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {summaryItems.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-3.5"
                  >
                    <p className="text-[12px] font-medium text-[var(--sv-text-muted)]">
                      {item.label}
                    </p>
                    <p className="text-[22px] font-bold text-[var(--sv-text)] mt-1 tabular-nums leading-tight">
                      {item.value}
                    </p>
                    {item.hint && (
                      <p className="text-[12px] font-semibold text-[var(--sv-text-secondary)] mt-0.5 tabular-nums">
                        {item.hint}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              {rejectionEntries.length > 0 && (
                <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-3.5 space-y-2">
                  <p className="text-[12px] font-semibold text-[var(--sv-text-secondary)]">
                    Rejected submission breakdown (anonymous)
                  </p>
                  <div className="divide-y divide-[var(--sv-border)]">
                    {rejectionEntries.map(([reason, count]) => (
                      <div
                        key={reason}
                        className="py-1.5 flex items-center justify-between gap-3 text-[12.5px]"
                      >
                        <span className="text-[var(--sv-text-secondary)]">{reason}</span>
                        <span className="font-semibold text-[var(--sv-text)] tabular-nums shrink-0">
                          {Number(count).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Votes counted per position */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-bold uppercase tracking-wider text-[var(--sv-text-muted)]">
                  Votes counted by position
                </h3>
                <p className="text-[12px] text-[var(--sv-text-muted)] tabular-nums">
                  Position total sum:{" "}
                  <strong className="text-[var(--sv-text)]">
                    {Number(cleanReport.sumOfPositionVotes ?? 0).toLocaleString()}
                  </strong>{" "}
                  · Stored vote rows:{" "}
                  <strong className="text-[var(--sv-text)]">
                    {Number(cleanReport.totalVoteRowsInDb ?? 0).toLocaleString()}
                  </strong>
                </p>
              </div>

              {positions.length === 0 ? (
                <p className="text-[13px] text-[var(--sv-text-muted)] rounded-[14px] border border-[var(--sv-border)] p-4">
                  No positions or candidates recorded for this election.
                </p>
              ) : (
                <div className="space-y-3">
                  {positions.map((pos) => (
                    <div
                      key={pos.position}
                      className="rounded-[14px] border border-[var(--sv-border)] overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-bold text-[var(--sv-text)]">
                          {pos.position}
                        </span>
                        <span className="text-[12px] font-semibold text-[var(--sv-text-secondary)] tabular-nums">
                          {Number(pos.totalVotes ?? 0).toLocaleString()} valid{" "}
                          {Number(pos.totalVotes) === 1 ? "vote" : "votes"}
                        </span>
                      </div>
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="text-[11.5px] text-[var(--sv-text-muted)] border-b border-[var(--sv-border)]">
                            <th className="py-2 pl-4 pr-3 font-medium">Candidate</th>
                            <th className="py-2 px-3 font-medium text-right">Votes</th>
                            <th className="py-2 pl-3 pr-4 font-medium text-right">
                              Position share
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--sv-border)] text-[13px]">
                          {(pos.candidates || []).map((cand) => (
                            <tr key={cand.candidateId}>
                              <td className="py-2 pl-4 pr-3 font-medium text-[var(--sv-text)]">
                                {cand.name}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold text-[var(--sv-text)] tabular-nums">
                                {Number(cand.votes ?? 0).toLocaleString()}
                              </td>
                              <td className="py-2 pl-3 pr-4 text-right text-[var(--sv-text-secondary)] tabular-nums">
                                {Number(cand.sharePct ?? 0).toFixed(1)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Invalid or incomplete ballot records */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-bold uppercase tracking-wider text-[var(--sv-text-muted)]">
                  Invalid or incomplete ballot records
                </h3>
                <Badge tone={Number(anomalies.total ?? 0) === 0 ? "success" : "danger"}>
                  {Number(anomalies.total ?? 0)} total
                </Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {anomalyRows.map((row) => (
                  <div
                    key={row.label}
                    className={`rounded-[12px] border px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] ${
                      row.value > 0
                        ? "border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] text-[var(--sv-danger-text)]"
                        : "border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-secondary)]"
                    }`}
                  >
                    <span>{row.label}</span>
                    <span className="font-bold tabular-nums shrink-0">{row.value}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Metadata footer */}
            <div className="pt-3 border-t border-[var(--sv-border)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--sv-text-muted)]">
              <span>Generated {formatTimestamp(cleanReport.generatedAt)}</span>
              <span>
                {formatTrigger(cleanReport.trigger)} · By {cleanReport.generatedBy || "system"}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {open &&
        cleanReport &&
        typeof document !== "undefined" &&
        createPortal(<PrintableReportSheet report={cleanReport} />, document.body)}
    </>
  );
};

export default ElectionReportModal;
