/**
 * Generates and prints a formal, self-contained HTML election reconciliation report
 * inside a hidden same-origin iframe so layout chrome and dark mode never interfere.
 * Falls back cleanly to window.print() if the iframe print call is blocked.
 */

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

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

const statusMeta = (status) => {
  if (status === "BALANCED") {
    return { label: "BALANCED — VERIFIED", bg: "#ecfdf5", color: "#065f46", border: "#6ee7b7" };
  }
  if (status === "DISCREPANCY") {
    return { label: "DISCREPANCY DETECTED", bg: "#fef2f2", color: "#991b1b", border: "#fca5a5" };
  }
  return { label: "NO VOTES RECORDED", bg: "#f1f5f9", color: "#334155", border: "#cbd5e1" };
};

export const buildReconciliationPrintHtml = (report) => {
  const totals = report?.totals || {};
  const anomalies = report?.anomalies || {};
  const positions = Array.isArray(report?.positions) ? report.positions : [];
  const rejectedBreakdown = Array.isArray(report?.rejectedBreakdown) ? report.rejectedBreakdown : [];
  const anomalyItems = Array.isArray(anomalies?.items) ? anomalies.items : [];
  const badge = statusMeta(report?.reconciliationStatus);

  const summaryCells = [
    ["Total Registered Voters", Number(totals.totalRegisteredVoters ?? 0).toLocaleString()],
    ["Total Verified Voters", Number(totals.totalVerifiedVoters ?? 0).toLocaleString()],
    ["Total Eligible Voters", Number(totals.totalEligibleVoters ?? 0).toLocaleString()],
    ["Total Voters Participated", Number(totals.totalVotersParticipated ?? 0).toLocaleString()],
    ["Total Accepted Ballots", Number(totals.totalAcceptedBallots ?? 0).toLocaleString()],
    ["Total Rejected Submissions", Number(totals.totalRejectedSubmissions ?? 0).toLocaleString()],
    ["Invalid / Incomplete Records", Number(anomalies.totalInvalidOrIncomplete ?? 0).toLocaleString()],
    ["Voter Turnout", `${Number(totals.turnoutPct ?? 0).toFixed(1)}%`],
  ]
    .map(
      ([label, val]) => `
        <div class="stat-box">
          <div class="stat-label">${escapeHtml(label)}</div>
          <div class="stat-value">${escapeHtml(val)}</div>
        </div>`
    )
    .join("");

  const positionSections = positions.length
    ? positions
        .map((pos) => {
          const candRows = (Array.isArray(pos.candidates) ? pos.candidates : [])
            .map(
              (c) => `
                <tr>
                  <td>${escapeHtml(c.name)}</td>
                  <td>${escapeHtml(c.party || "Independent")}</td>
                  <td class="num">${escapeHtml(Number(c.votes ?? 0).toLocaleString())}</td>
                  <td class="num">${escapeHtml(Number(c.sharePct ?? 0).toFixed(1))}%</td>
                </tr>`
            )
            .join("");

          return `
            <div class="pos-block">
              <div class="pos-header">
                <strong>${escapeHtml(pos.position)}</strong>
                <span>Valid: ${escapeHtml(Number(pos.validVotes ?? 0).toLocaleString())} · Invalid: ${escapeHtml(Number(pos.invalidVotes ?? 0).toLocaleString())} · Total Counted: ${escapeHtml(Number(pos.votesCounted ?? 0).toLocaleString())}</span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Party / Affiliation</th>
                    <th class="num">Votes</th>
                    <th class="num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  ${candRows || '<tr><td colspan="4" class="muted">No candidates recorded for this position.</td></tr>'}
                </tbody>
              </table>
            </div>`;
        })
        .join("")
    : '<p class="muted">No positions were configured for this election.</p>';

  const rejectedRows = rejectedBreakdown.length
    ? rejectedBreakdown
        .map(
          (row) => `
            <tr>
              <td>${escapeHtml(row.label || row.reason)}</td>
              <td class="num">${escapeHtml(Number(row.count ?? 0).toLocaleString())}</td>
            </tr>`
        )
        .join("")
    : '<tr><td colspan="2" class="muted">No rejected submissions recorded for this election.</td></tr>';

  const anomalyRows = anomalyItems.length
    ? anomalyItems
        .map(
          (item) => `
            <tr>
              <td>${escapeHtml(item.type)}</td>
              <td>${escapeHtml(item.voterRef || "—")}</td>
              <td>${escapeHtml(item.position || "—")}</td>
              <td>${escapeHtml(item.detail)}</td>
            </tr>`
        )
        .join("")
    : '<tr><td colspan="4" class="muted">Zero invalid or incomplete ballot records detected.</td></tr>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Election Reconciliation Report — ${escapeHtml(report?.electionTitle || "SecureVote")}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..800;1,9..40,400..700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: "DM Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-variant-numeric: tabular-nums;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.45;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 14px;
      gap: 16px;
    }
    .brand { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #4f46e5; margin-bottom: 4px; }
    h1 { font-size: 20px; margin: 0 0 4px; letter-spacing: -0.02em; }
    .subtitle { color: #475569; font-size: 11px; margin: 0; }
    .status-pill {
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 10.5px;
      font-weight: 800;
      letter-spacing: 0.05em;
      white-space: nowrap;
      background: ${badge.bg};
      color: ${badge.color};
      border: 1px solid ${badge.border};
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px 16px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 16px;
      font-size: 10.5px;
    }
    .meta-label { color: #64748b; font-weight: 600; }
    .meta-value { color: #0f172a; font-weight: 700; }
    h2 {
      font-size: 12.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1e293b;
      margin: 16px 0 8px;
      padding-bottom: 4px;
      border-bottom: 1px solid #cbd5e1;
      page-break-after: avoid;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .stat-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .stat-label { font-size: 9.5px; color: #475569; font-weight: 600; margin-bottom: 3px; }
    .stat-value { font-size: 16px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 10.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .center { text-align: center; white-space: nowrap; }
    .pass { color: #065f46; font-weight: 800; background: #ecfdf5; }
    .fail { color: #991b1b; font-weight: 800; background: #fef2f2; }
    .muted { color: #64748b; font-style: italic; }
    .pos-block { margin-bottom: 12px; page-break-inside: avoid; }
    .pos-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #e2e8f0;
      padding: 6px 10px;
      border-radius: 4px 4px 0 0;
      border: 1px solid #cbd5e1;
      border-bottom: none;
      font-size: 10.5px;
      gap: 10px;
    }
    .anomaly-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 10px;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 28px;
      margin-top: 28px;
      page-break-inside: avoid;
    }
    .sig-line { border-top: 1px solid #0f172a; padding-top: 6px; font-size: 10px; color: #334155; }
    .footer {
      margin-top: 18px;
      border-top: 1px solid #e2e8f0;
      padding-top: 8px;
      font-size: 9.5px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">SecureVote · Official Audit Document</div>
      <h1>Election Reconciliation Report</h1>
      <p class="subtitle">${escapeHtml(report?.electionTitle || "Untitled Election")}</p>
    </div>
    <div class="status-pill">${escapeHtml(badge.label)}</div>
  </div>

  <div class="meta-grid">
    <div><div class="meta-label">Report ID</div><div class="meta-value">${escapeHtml(report?.id || "—")}</div></div>
    <div><div class="meta-label">Election Status</div><div class="meta-value">${escapeHtml(String(report?.electionStatus || "ended").toUpperCase())}</div></div>
    <div><div class="meta-label">Generated At</div><div class="meta-value">${escapeHtml(formatDateTime(report?.generatedAt))}</div></div>
    <div><div class="meta-label">Election Period Start</div><div class="meta-value">${escapeHtml(formatDateTime(report?.electionStartTime))}</div></div>
    <div><div class="meta-label">Election Ended At</div><div class="meta-value">${escapeHtml(formatDateTime(report?.electionEndTime))}</div></div>
    <div><div class="meta-label">Generated By</div><div class="meta-value">${escapeHtml(report?.generatedBy?.name || "Super Admin")}</div></div>
  </div>

  <h2>1. Summary Totals</h2>
  <div class="stats-grid">${summaryCells}</div>

  <h2>2. Votes Counted by Position</h2>
  ${positionSections}

  <h2>3. Invalid or Incomplete Ballot Records</h2>
  <div class="anomaly-grid">
    <div class="stat-box"><div class="stat-label">Incomplete Ballots</div><div class="stat-value">${escapeHtml(Number(anomalies.incompleteBallotsCount ?? 0).toLocaleString())}</div></div>
    <div class="stat-box"><div class="stat-label">Duplicate Records</div><div class="stat-value">${escapeHtml(Number(anomalies.duplicateVoteRecordsCount ?? 0).toLocaleString())}</div></div>
    <div class="stat-box"><div class="stat-label">Invalid Candidates</div><div class="stat-value">${escapeHtml(Number(anomalies.invalidCandidateRecordsCount ?? 0).toLocaleString())}</div></div>
    <div class="stat-box"><div class="stat-label">Orphan Voter Votes</div><div class="stat-value">${escapeHtml(Number(anomalies.orphanVoterVotesCount ?? 0).toLocaleString())}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Issue Type</th>
        <th>Voter Ref</th>
        <th>Position</th>
        <th>Details</th>
      </tr>
    </thead>
    <tbody>${anomalyRows}</tbody>
  </table>

  <h2>4. Rejected Submissions Breakdown</h2>
  <table>
    <thead>
      <tr>
        <th>Rejection Reason</th>
        <th class="num">Count</th>
      </tr>
    </thead>
    <tbody>${rejectedRows}</tbody>
  </table>

  <div class="signatures">
    <div class="sig-line"><strong>Super Admin / Election Officer Signature</strong><br/>Name & Date</div>
    <div class="sig-line"><strong>Independent Observer / Auditor Signature</strong><br/>Name & Date</div>
  </div>

  <div class="footer">
    <span>SecureVote Formal Election Reconciliation Report</span>
    <span>Confidential — Super Admin Official Copy</span>
  </div>
</body>
</html>`;
};

let activeCleanup = null;

export const cleanupReconciliationPrintMode = () => {
  if (typeof activeCleanup === "function") {
    activeCleanup();
    activeCleanup = null;
  } else if (typeof document !== "undefined") {
    document.body.classList.remove("sv-printing-reconciliation");
  }
};

export const printReconciliationReport = (report) => {
  if (!report || typeof window === "undefined" || typeof document === "undefined") {
    return { ok: false, method: "none" };
  }

  cleanupReconciliationPrintMode();

  const previousTitle = document.title;
  const safeTitle = String(report.electionTitle || "SecureVote")
    .replace(/[\r\n]+/g, " ")
    .trim();

  const mediaQuery = window.matchMedia ? window.matchMedia("print") : null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.body.classList.remove("sv-printing-reconciliation");
    document.title = previousTitle;
    window.removeEventListener("afterprint", cleanup);
    if (mediaQuery?.removeEventListener) {
      mediaQuery.removeEventListener("change", onMediaChange);
    }
    if (activeCleanup === cleanup) activeCleanup = null;
  };

  const onMediaChange = (event) => {
    if (!event.matches) cleanup();
  };

  activeCleanup = cleanup;

  try {
    document.body.classList.add("sv-printing-reconciliation");
    document.title = `Election Reconciliation Report — ${safeTitle}`;
    window.addEventListener("afterprint", cleanup, { once: true });
    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener("change", onMediaChange);
    }

    if (typeof window.print !== "function") {
      cleanup();
      return { ok: false, method: "unsupported" };
    }

    window.print();
    return { ok: true, method: "window" };
  } catch {
    cleanup();
    return { ok: false, method: "blocked" };
  }
};
