import React from "react";
import { createPortal } from "react-dom";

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
    second: "2-digit",
  });
};

const getPrintStatusMeta = (status) => {
  if (status === "BALANCED") {
    return {
      label: "BALANCED — VERIFIED",
      bg: "#ECFDF5",
      color: "#057A55",
      border: "#149368",
      pillBg: "#FFFFFF",
      pillColor: "#047857",
      pillBorder: "#A7F3D0",
      bannerDesc:
        "Every participating voter maps to a complete accepted ballot, all position totals match, and zero invalid or duplicate records were detected.",
    };
  }
  if (status === "DISCREPANCY") {
    return {
      label: "DISCREPANCY DETECTED",
      bg: "#FFF1F3",
      color: "#C02046",
      border: "#DC3B5E",
      pillBg: "#FFFFFF",
      pillColor: "#BE123C",
      pillBorder: "#FECDD3",
      bannerDesc:
        "One or more reconciliation checks did not pass. Review the flagged records and audit checks below before certifying results.",
    };
  }
  return {
    label: "NO VOTES RECORDED",
    bg: "#F8FAFC",
    color: "#334155",
    border: "#94A3B8",
    pillBg: "#FFFFFF",
    pillColor: "#334155",
    pillBorder: "#CBD5E1",
    bannerDesc: "This election ended with zero votes cast and zero invalid records.",
  };
};

const POSITION_TONES = [
  { bg: "#F3F0FF", border: "#7C63E6", borderSoft: "#C9BCFF", label: "#3B268F", value: "#3F29B5", hint: "#5E528A", bar: "#6552F0", track: "#E4DEFF" },
  { bg: "#EBF6FF", border: "#0D7EC1", borderSoft: "#A5D7F8", label: "#0B4A73", value: "#0769A6", hint: "#3F6885", bar: "#0E83C9", track: "#D2ECFD" },
  { bg: "#ECFDF5", border: "#149368", borderSoft: "#A6E8CA", label: "#0B4F39", value: "#057A55", hint: "#3B6B5B", bar: "#0F9367", track: "#D3F7E7" },
  { bg: "#FFF5EB", border: "#D95D14", borderSoft: "#F8C69A", label: "#7A3006", value: "#C24A06", hint: "#80553B", bar: "#E25E10", track: "#FDE2C7" },
  { bg: "#F6F1FF", border: "#8B4CE6", borderSoft: "#D2B9FF", label: "#4C1D95", value: "#6D28D9", hint: "#65508A", bar: "#8442E6", track: "#E8D9FF" },
];

const ANOMALY_LABELS = {
  incomplete_ballot: "Incomplete ballot",
  duplicate_vote: "Duplicate record",
  invalid_candidate: "Invalid candidate",
  orphan_voter: "Orphan voter vote",
};

const ReconciliationPrintDocument = ({ report }) => {
  if (!report || typeof document === "undefined") return null;

  const totals = report.totals || {};
  const anomalies = report.anomalies || {};
  const positions = Array.isArray(report.positions) ? report.positions : [];
  const rejectedBreakdown = Array.isArray(report.rejectedBreakdown) ? report.rejectedBreakdown : [];
  const anomalyItems = Array.isArray(anomalies.items) ? anomalies.items : [];
  const statusMeta = getPrintStatusMeta(report.reconciliationStatus);

  const totalRegistered = Number(totals.totalRegisteredVoters ?? 0);
  const totalVerified = Number(totals.totalVerifiedVoters ?? 0);
  const totalEligible = Number(totals.totalEligibleVoters ?? 0);
  const totalParticipated = Number(totals.totalVotersParticipated ?? 0);
  const totalAccepted = Number(totals.totalAcceptedBallots ?? 0);
  const totalRejected = Number(totals.totalRejectedSubmissions ?? 0);
  const totalInvalid = Number(anomalies.totalInvalidOrIncomplete ?? 0);
  const turnoutPct = Math.min(Math.max(Number(totals.turnoutPct ?? 0), 0), 100);
  const remainingEligible = Math.max(totalEligible - totalParticipated, 0);

  const summaryCells = [
    { label: "Total Registered Voters", value: totalRegistered.toLocaleString(), bg: "#F3F0FF", border: "#7C63E6", text: "#3B268F", val: "#3F29B5" },
    { label: "Total Verified Voters", value: totalVerified.toLocaleString(), bg: "#EBF6FF", border: "#0D7EC1", text: "#0B4A73", val: "#0769A6" },
    { label: "Total Eligible Voters", value: totalEligible.toLocaleString(), bg: "#F6F1FF", border: "#8B4CE6", text: "#4C1D95", val: "#6D28D9" },
    { label: "Total Voters Participated", value: totalParticipated.toLocaleString(), bg: "#EBF6FF", border: "#0D7EC1", text: "#0B4A73", val: "#0769A6" },
    { label: "Total Accepted Ballots", value: totalAccepted.toLocaleString(), bg: "#ECFDF5", border: "#149368", text: "#0B4F39", val: "#057A55" },
    {
      label: "Total Rejected Submissions",
      value: totalRejected.toLocaleString(),
      bg: totalRejected > 0 ? "#FFF1F3" : "#FFF5EB",
      border: totalRejected > 0 ? "#DC3B5E" : "#D95D14",
      text: totalRejected > 0 ? "#831833" : "#7A3006",
      val: totalRejected > 0 ? "#C02046" : "#C24A06",
    },
    {
      label: "Invalid / Incomplete Records",
      value: totalInvalid.toLocaleString(),
      bg: totalInvalid > 0 ? "#FFF1F3" : "#ECFDF5",
      border: totalInvalid > 0 ? "#DC3B5E" : "#149368",
      text: totalInvalid > 0 ? "#831833" : "#0B4F39",
      val: totalInvalid > 0 ? "#C02046" : "#057A55",
    },
    { label: "Voter Turnout", value: `${turnoutPct.toFixed(1)}%`, bg: "#EEF2FF", border: "#4F46E5", text: "#3730A3", val: "#4F46E5" },
  ];

  const anomalyBoxes = [
    { label: "Incomplete Ballots", value: Number(anomalies.incompleteBallotsCount ?? 0).toLocaleString(), bg: "#FFF5EB", border: "#E6732A", text: "#7A3006", val: "#C24A06" },
    { label: "Duplicate Records", value: Number(anomalies.duplicateVoteRecordsCount ?? 0).toLocaleString(), bg: "#FFF1F3", border: "#E35776", text: "#831833", val: "#C02046" },
    { label: "Invalid Candidates", value: Number(anomalies.invalidCandidateRecordsCount ?? 0).toLocaleString(), bg: "#F6F1FF", border: "#9C65EC", text: "#4C1D95", val: "#6D28D9" },
    { label: "Orphan Voter Votes", value: Number(anomalies.orphanVoterVotesCount ?? 0).toLocaleString(), bg: "#EBF6FF", border: "#1D8ECF", text: "#0B4A73", val: "#0769A6" },
  ];

  const verificationChecks = [
    {
      label: "Participation matches accepted ballots",
      detail: `${totalParticipated.toLocaleString()} voters · ${totalAccepted.toLocaleString()} ballots`,
      passed: totalParticipated === totalAccepted,
    },
    {
      label: "Zero invalid or incomplete records",
      detail: `${totalInvalid.toLocaleString()} flagged`,
      passed: totalInvalid === 0,
    },
    {
      label: "Duplicate vote record check",
      detail: `${Number(anomalies.duplicateVoteRecordsCount ?? 0).toLocaleString()} duplicates`,
      passed: Number(anomalies.duplicateVoteRecordsCount ?? 0) === 0,
    },
    {
      label: "Rejected submission audit",
      detail: `${totalRejected.toLocaleString()} logged`,
      neutral: totalRejected > 0,
      passed: true,
    },
  ];

  return createPortal(
    <div id="sv-reconciliation-print-root" className="sv-reconciliation-print-root" aria-hidden="true">
      {/* Branded SecureVote Gradient Header */}
      <div className="sv-print-header">
        <div className="sv-print-header-brand">
          <span className="sv-print-logo-tile">
            <img src="/securevote-logo.png" alt="SecureVote" className="sv-print-logo-img" />
          </span>
          <div>
            <p className="sv-print-brand">SecureVote · Official Audit Document</p>
            <h1 className="sv-print-title">Election Reconciliation Report</h1>
            <p className="sv-print-subtitle">{report.electionTitle || "Untitled Election"}</p>
          </div>
        </div>
        <div
          className="sv-print-status"
          style={{
            backgroundColor: statusMeta.pillBg,
            color: statusMeta.pillColor,
            borderColor: statusMeta.pillBorder,
          }}
        >
          {statusMeta.label}
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="sv-print-meta-grid">
        <div>
          <p className="sv-print-meta-label">Report ID</p>
          <p className="sv-print-meta-value sv-print-mono">{report.id || "—"}</p>
        </div>
        <div>
          <p className="sv-print-meta-label">Election Status</p>
          <p className="sv-print-meta-value" style={{ color: "#4F46E5" }}>
            {String(report.electionStatus || "ended").toUpperCase()}
          </p>
        </div>
        <div>
          <p className="sv-print-meta-label">Generated At</p>
          <p className="sv-print-meta-value">{formatDateTime(report.generatedAt)}</p>
        </div>
        <div>
          <p className="sv-print-meta-label">Election Period Start</p>
          <p className="sv-print-meta-value">{formatDateTime(report.electionStartTime)}</p>
        </div>
        <div>
          <p className="sv-print-meta-label">Election Ended At</p>
          <p className="sv-print-meta-value">{formatDateTime(report.electionEndTime)}</p>
        </div>
        <div>
          <p className="sv-print-meta-label">Generated By</p>
          <p className="sv-print-meta-value">{report.generatedBy?.name || "Super Admin"}</p>
        </div>
      </div>

      {/* Status Verification Banner */}
      <div
        className="sv-print-status-banner"
        style={{
          backgroundColor: statusMeta.bg,
          borderColor: statusMeta.border,
          color: statusMeta.color,
        }}
      >
        <strong>{statusMeta.label}</strong> — {statusMeta.bannerDesc}
      </div>

      {/* Section 1: Summary Totals */}
      <h2 className="sv-print-heading">
        <span className="sv-print-step">1</span>
        Summary Totals
      </h2>
      <div className="sv-print-stats-grid">
        {summaryCells.map((cell) => (
          <div
            key={cell.label}
            className="sv-print-stat-box"
            style={{ backgroundColor: cell.bg, borderColor: cell.border }}
          >
            <p className="sv-print-stat-label" style={{ color: cell.text }}>{cell.label}</p>
            <p className="sv-print-stat-value" style={{ color: cell.val }}>{cell.value}</p>
          </div>
        ))}
      </div>

      {/* Voter Turnout Bar */}
      <div className="sv-print-turnout-card">
        <div className="sv-print-turnout-row">
          <strong style={{ color: "#0B4A73" }}>Voter Turnout &amp; Participation Progress</strong>
          <span style={{ color: "#0769A6", fontWeight: 700 }}>
            {totalParticipated.toLocaleString()} voted · {remainingEligible.toLocaleString()} did not vote ({turnoutPct.toFixed(1)}%)
          </span>
        </div>
        <div className="sv-print-bar-track" style={{ backgroundColor: "#DBEFFE", height: "9px" }}>
          <div
            className="sv-print-bar-fill"
            style={{
              width: `${turnoutPct}%`,
              background: "linear-gradient(90deg, #0E83C9 0%, #4F46E5 55%, #0F9367 100%)",
            }}
          />
        </div>
      </div>

      {/* Section 2: Votes Counted by Position */}
      <h2 className="sv-print-heading">
        <span className="sv-print-step">2</span>
        Votes Counted by Position
      </h2>
      {positions.length === 0 ? (
        <p className="sv-print-muted">No positions were configured for this election.</p>
      ) : (
        positions.map((pos, idx) => {
          const candidates = Array.isArray(pos.candidates) ? pos.candidates : [];
          const tone = POSITION_TONES[idx % POSITION_TONES.length];
          const validVotes = Number(pos.validVotes ?? 0);
          const invalidVotes = Number(pos.invalidVotes ?? 0);
          const votesCounted = Number(pos.votesCounted ?? 0);
          return (
            <div key={pos.position} className="sv-print-pos-block" style={{ borderColor: tone.borderSoft }}>
              <div
                className="sv-print-pos-header"
                style={{ backgroundColor: tone.bg, borderColor: tone.borderSoft }}
              >
                <strong style={{ color: tone.label }}>{pos.position}</strong>
                <span style={{ color: tone.hint }}>
                  Valid: <strong style={{ color: "#057A55" }}>{validVotes.toLocaleString()}</strong> · Invalid:{" "}
                  <strong style={{ color: invalidVotes > 0 ? "#C02046" : tone.label }}>{invalidVotes.toLocaleString()}</strong> · Total Counted:{" "}
                  <strong style={{ color: tone.value }}>{votesCounted.toLocaleString()}</strong>
                </span>
              </div>
              <table className="sv-print-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Party / Affiliation</th>
                    <th style={{ width: "110px" }}>Share Chart</th>
                    <th className="sv-print-num">Votes</th>
                    <th className="sv-print-num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="sv-print-muted">
                        No candidates recorded for this position.
                      </td>
                    </tr>
                  ) : (
                    candidates.map((cand, cIdx) => {
                      const share = Math.min(Math.max(Number(cand.sharePct ?? 0), 0), 100);
                      return (
                        <tr key={cand.id || cand.name} style={{ backgroundColor: cIdx % 2 === 1 ? "#F8F9FF" : "#FFFFFF" }}>
                          <td style={{ fontWeight: 600, color: "#0F172A" }}>{cand.name}</td>
                          <td style={{ color: "#434F6E" }}>{cand.party || "Independent"}</td>
                          <td>
                            <div className="sv-print-bar-track" style={{ backgroundColor: tone.track }}>
                              <div
                                className="sv-print-bar-fill"
                                style={{ width: `${share}%`, backgroundColor: tone.bar }}
                              />
                            </div>
                          </td>
                          <td className="sv-print-num" style={{ fontWeight: 700, color: "#0F172A" }}>
                            {Number(cand.votes ?? 0).toLocaleString()}
                          </td>
                          <td className="sv-print-num" style={{ fontWeight: 700, color: tone.value }}>
                            {Number(cand.sharePct ?? 0).toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="sv-print-total-row">
                    <td colSpan={3} style={{ color: tone.label }}>Position Total ({pos.position})</td>
                    <td className="sv-print-num" style={{ color: tone.value }}>{votesCounted.toLocaleString()}</td>
                    <td className="sv-print-num" style={{ color: tone.label }}>{validVotes > 0 ? "100.0%" : "0.0%"}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          );
        })
      )}

      {/* Section 3: Invalid or Incomplete Ballot Records */}
      <h2 className="sv-print-heading">
        <span className="sv-print-step">3</span>
        Invalid or Incomplete Ballot Records
      </h2>
      <div className="sv-print-anomaly-grid">
        {anomalyBoxes.map((box) => (
          <div
            key={box.label}
            className="sv-print-stat-box"
            style={{ backgroundColor: box.bg, borderColor: box.border }}
          >
            <p className="sv-print-stat-label" style={{ color: box.text }}>{box.label}</p>
            <p className="sv-print-stat-value" style={{ color: box.val }}>{box.value}</p>
          </div>
        ))}
      </div>
      <table className="sv-print-table">
        <thead>
          <tr>
            <th>Issue Type</th>
            <th>Voter Ref</th>
            <th>Position</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {anomalyItems.length === 0 ? (
            <tr style={{ backgroundColor: "#ECFDF5" }}>
              <td colSpan={4} style={{ color: "#0B4F39", fontWeight: 600 }}>
                Zero invalid or incomplete ballot records detected.
              </td>
            </tr>
          ) : (
            anomalyItems.map((item, idx) => (
              <tr key={`${item.type}-${idx}`} style={{ backgroundColor: idx % 2 === 1 ? "#FFF6F7" : "#FFFFFF" }}>
                <td style={{ color: "#831833", fontWeight: 600 }}>{ANOMALY_LABELS[item.type] || item.type}</td>
                <td className="sv-print-mono">{item.voterRef || "—"}</td>
                <td>{item.position || "—"}</td>
                <td>{item.detail}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* Section 4: Rejected Submissions Breakdown */}
      <h2 className="sv-print-heading">
        <span className="sv-print-step">4</span>
        Rejected Submissions Breakdown
      </h2>
      <table className="sv-print-table">
        <thead>
          <tr>
            <th>Rejection Reason</th>
            <th className="sv-print-num">Count</th>
          </tr>
        </thead>
        <tbody>
          {rejectedBreakdown.length === 0 ? (
            <tr style={{ backgroundColor: "#FFF9F2" }}>
              <td colSpan={2} style={{ color: "#7A3006", fontWeight: 600 }}>
                No rejected submissions recorded for this election.
              </td>
            </tr>
          ) : (
            rejectedBreakdown.map((row, idx) => (
              <tr key={row.reason} style={{ backgroundColor: idx % 2 === 1 ? "#FFF9F2" : "#FFFFFF" }}>
                <td style={{ color: "#7A3006", fontWeight: 500 }}>{row.label || row.reason}</td>
                <td className="sv-print-num" style={{ color: "#C24A06", fontWeight: 700 }}>
                  {Number(row.count ?? 0).toLocaleString()}
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr className="sv-print-total-row">
            <td style={{ color: "#7A3006" }}>Total Rejected Submissions</td>
            <td className="sv-print-num" style={{ color: "#C24A06" }}>{totalRejected.toLocaleString()}</td>
          </tr>
        </tfoot>
      </table>

      {/* Section 5: Verification Summary */}
      <h2 className="sv-print-heading">
        <span className="sv-print-step">5</span>
        Verification Summary
      </h2>
      <div className="sv-print-checks-grid">
        {verificationChecks.map((check) => (
          <div
            key={check.label}
            className="sv-print-check-box"
            style={
              check.neutral
                ? { backgroundColor: "#FFF9F2", borderColor: "#F8C69A" }
                : check.passed
                  ? { backgroundColor: "#F2FEF8", borderColor: "#A6E8CA" }
                  : { backgroundColor: "#FFF6F7", borderColor: "#F9BCC9" }
            }
          >
            <div>
              <p
                style={{
                  margin: 0,
                  fontWeight: 700,
                  fontSize: "10px",
                  color: check.neutral ? "#7A3006" : check.passed ? "#0B4F39" : "#831833",
                }}
              >
                {check.label}
              </p>
              <p
                style={{
                  margin: "1px 0 0",
                  fontSize: "9px",
                  color: check.neutral ? "#80553B" : check.passed ? "#3B6B5B" : "#874B5A",
                }}
              >
                {check.detail}
              </p>
            </div>
            <span
              className="sv-print-check-pill"
              style={{
                backgroundColor: check.neutral ? "#E25E10" : check.passed ? "#0F9367" : "#E0355B",
              }}
            >
              {check.neutral ? "LOGGED" : check.passed ? "PASS" : "FLAG"}
            </span>
          </div>
        ))}
      </div>

      {/* Signatures */}
      <div className="sv-print-signatures">
        <div className="sv-print-sig-line">
          <strong style={{ color: "#3B268F" }}>Super Admin / Election Officer Signature</strong>
          <br />
          Name &amp; Date
        </div>
        <div className="sv-print-sig-line">
          <strong style={{ color: "#3B268F" }}>Independent Observer / Auditor Signature</strong>
          <br />
          Name &amp; Date
        </div>
      </div>

      {/* Branded Footer */}
      <div className="sv-print-footer">
        <span style={{ color: "#4F46E5", fontWeight: 700 }}>
          SecureVote Formal Election Reconciliation Report
        </span>
        <span>Confidential — Super Admin Official Copy</span>
      </div>
    </div>,
    document.body
  );
};

export default ReconciliationPrintDocument;
