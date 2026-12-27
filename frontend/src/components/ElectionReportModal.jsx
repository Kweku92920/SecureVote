import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  Fingerprint,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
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

const truncateHash = (hash) => {
  const s = String(hash || "");
  if (s.length <= 20) return s || "—";
  return `${s.slice(0, 12)}…${s.slice(-10)}`;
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
  const [copiedHash, setCopiedHash] = useState(false);

  const handleCopyHash = async () => {
    const hash = report?.tallyFingerprint?.tallyHash;
    if (!hash || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      setCopiedHash(false);
    }
  };

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `reconciliation-report-${slugify(report.electionTitle)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  const isReconciled = report?.reconciliationStatus === "reconciled";
  const anomalies = report?.invalidOrIncompleteRecords || {};
  const audit = report?.auditChainVerification || {};
  const tally = report?.tallyFingerprint || {};
  const positions = Array.isArray(report?.votesByPosition) ? report.votesByPosition : [];
  const issues = Array.isArray(report?.reconciliationIssues) ? report.reconciliationIssues : [];
  const rejectionEntries = Object.entries(report?.rejectionReasons || {}).sort(
    (a, b) => Number(b[1]) - Number(a[1])
  );

  const summaryItems = report
    ? [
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
      ]
    : [];

  const anomalyRows = [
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        report ? `Reconciliation Report — ${report.electionTitle}` : "Election Reconciliation Report"
      }
      description="Post-election verification snapshot covering voters, ballots, position totals, tally fingerprint, and audit-chain integrity. Contains no voter identities or ballot choices."
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2.5 w-full no-print">
          {canRegenerate && report && onRegenerate && (
            <Button
              variant="secondary"
              onClick={() => onRegenerate(report.electionId)}
              disabled={regenerating || loading}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${regenerating ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {regenerating ? "Re-verifying..." : "Regenerate report"}
            </Button>
          )}
          {report && (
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
      ) : !report ? (
        <div className="py-8 text-center space-y-2">
          <FileCheck2 className="w-8 h-8 mx-auto text-[var(--sv-text-muted)]" aria-hidden="true" />
          <p className="text-[14px] font-semibold text-[var(--sv-text)]">No report available</p>
          <p className="text-[13px] text-[var(--sv-text-muted)]">
            A reconciliation report is generated automatically when an election is closed.
          </p>
        </div>
      ) : (
        <div className="space-y-6 text-left sv-report-printable">
          {/* Print-only header */}
          <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
            <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
              SecureVote Post-Election Reconciliation Report
            </p>
            <h1 className="text-[22px] font-bold text-slate-900 mt-1">{report.electionTitle}</h1>
            <p className="text-[12px] text-slate-600 mt-1">
              Generated {formatTimestamp(report.generatedAt)} · {formatTrigger(report.trigger)}
            </p>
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
                    isReconciled ? "text-[var(--sv-success-text)]" : "text-[var(--sv-danger-text)]"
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
                  ? "Recorded votes match stored ballot totals across every position, no incomplete or invalid ballot records were found, and the audit log chain passed verification."
                  : "One or more integrity or counting discrepancies were detected. Review the flagged items below before certifying results."}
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
                  <p className="text-[12px] font-medium text-[var(--sv-text-muted)]">{item.label}</p>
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
                  {Number(report.sumOfPositionVotes ?? 0).toLocaleString()}
                </strong>{" "}
                · Stored vote rows:{" "}
                <strong className="text-[var(--sv-text)]">
                  {Number(report.totalVoteRowsInDb ?? 0).toLocaleString()}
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
                          <th className="py-2 pl-3 pr-4 font-medium text-right">Position share</th>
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

          {/* Tally fingerprint & audit-chain verification */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--sv-text)]">
                  <Fingerprint className="w-4 h-4 text-[var(--sv-accent)]" aria-hidden="true" />
                  Tally fingerprint ({tally.algorithm || "SHA-256"})
                </span>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--sv-accent)] hover:underline no-print"
                >
                  {copiedHash ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <p className="font-mono text-[11.5px] leading-relaxed text-[var(--sv-text)] break-all bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[10px] p-2.5">
                {tally.tallyHash || "—"}
              </p>
              <p className="text-[11.5px] text-[var(--sv-text-muted)] leading-relaxed">
                Computed from sorted per-position candidate totals only. Compare this hash later to
                confirm published results were not altered.
              </p>
            </div>

            <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--sv-text)]">
                  {audit.valid ? (
                    <ShieldCheck className="w-4 h-4 text-[var(--sv-success-text)]" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-[var(--sv-danger-text)]" aria-hidden="true" />
                  )}
                  Audit-chain verification
                </span>
                <Badge tone={audit.valid ? "success" : "danger"}>
                  {audit.valid ? "Verified" : "Broken"}
                </Badge>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                <div>
                  <dt className="text-[var(--sv-text-muted)]">Chained entries</dt>
                  <dd className="font-semibold text-[var(--sv-text)] tabular-nums">
                    {Number(audit.chainedEntries ?? 0).toLocaleString()}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--sv-text-muted)]">Total entries</dt>
                  <dd className="font-semibold text-[var(--sv-text)] tabular-nums">
                    {Number(audit.totalEntries ?? 0).toLocaleString()}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[var(--sv-text-muted)]">Head hash</dt>
                  <dd className="font-mono text-[11.5px] text-[var(--sv-text)] break-all">
                    {truncateHash(audit.headHash)}
                  </dd>
                </div>
              </dl>
              {!audit.valid && (
                <p className="text-[12px] font-medium text-[var(--sv-danger-text)]">
                  {audit.reason || "Hash chain verification failed."}
                  {audit.brokenAtSeq != null ? ` (Sequence #${audit.brokenAtSeq})` : ""}
                </p>
              )}
              {Number(audit.legacyUnchainedEntries ?? 0) > 0 && (
                <p className="text-[11.5px] text-[var(--sv-text-muted)]">
                  {Number(audit.legacyUnchainedEntries).toLocaleString()} legacy record(s) predate
                  hash-chaining.
                </p>
              )}
            </div>
          </section>

          {/* Metadata footer */}
          <div className="pt-3 border-t border-[var(--sv-border)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--sv-text-muted)]">
            <span>Generated {formatTimestamp(report.generatedAt)}</span>
            <span>
              {formatTrigger(report.trigger)} · By {report.generatedBy || "system"}
            </span>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default ElectionReportModal;
