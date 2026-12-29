/**
 * Generates and prints a formal, self-contained HTML election reconciliation report
 * styled exclusively with SecureVote's official brand palette and logo so browser
 * light/dark theme settings never alter the generated document.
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
    return {
      label: "BALANCED — VERIFIED",
      bg: "#ECFDF5",
      color: "#057A55",
      border: "#149368",
      pillBg: "#FFFFFF",
      pillColor: "#047857",
      pillBorder: "#A7F3D0",
      desc: "Every participating voter maps to a complete accepted ballot, all position totals match, and zero invalid or duplicate records were detected.",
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
      desc: "One or more reconciliation checks did not pass. Review the flagged records and audit checks below before certifying results.",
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
    desc: "This election ended with zero votes cast and zero invalid records.",
  };
};

const POSITION_TONES = [
  { bg: "#F3F0FF", borderSoft: "#C9BCFF", label: "#3B268F", value: "#3F29B5", hint: "#5E528A", bar: "#6552F0", track: "#E4DEFF" },
  { bg: "#EBF6FF", borderSoft: "#A5D7F8", label: "#0B4A73", value: "#0769A6", hint: "#3F6885", bar: "#0E83C9", track: "#D2ECFD" },
  { bg: "#ECFDF5", borderSoft: "#A6E8CA", label: "#0B4F39", value: "#057A55", hint: "#3B6B5B", bar: "#0F9367", track: "#D3F7E7" },
  { bg: "#FFF5EB", borderSoft: "#F8C69A", label: "#7A3006", value: "#C24A06", hint: "#80553B", bar: "#E25E10", track: "#FDE2C7" },
  { bg: "#F6F1FF", borderSoft: "#D2B9FF", label: "#4C1D95", value: "#6D28D9", hint: "#65508A", bar: "#8442E6", track: "#E8D9FF" },
];

const ANOMALY_LABELS = {
  incomplete_ballot: "Incomplete ballot",
  duplicate_vote: "Duplicate record",
  invalid_candidate: "Invalid candidate",
  orphan_voter: "Orphan voter vote",
};

export const buildReconciliationPrintHtml = (report) => {
  const totals = report?.totals || {};
  const anomalies = report?.anomalies || {};
  const positions = Array.isArray(report?.positions) ? report.positions : [];
  const rejectedBreakdown = Array.isArray(report?.rejectedBreakdown) ? report.rejectedBreakdown : [];
  const anomalyItems = Array.isArray(anomalies?.items) ? anomalies.items : [];
  const badge = statusMeta(report?.reconciliationStatus);

  const logoSrc =
    typeof window !== "undefined" && window.location?.origin
      ? `${window.location.origin}/securevote-logo.png`
      : "/securevote-logo.png";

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
    ["Total Registered Voters", totalRegistered.toLocaleString(), "#F3F0FF", "#7C63E6", "#3B268F", "#3F29B5"],
    ["Total Verified Voters", totalVerified.toLocaleString(), "#EBF6FF", "#0D7EC1", "#0B4A73", "#0769A6"],
    ["Total Eligible Voters", totalEligible.toLocaleString(), "#F6F1FF", "#8B4CE6", "#4C1D95", "#6D28D9"],
    ["Total Voters Participated", totalParticipated.toLocaleString(), "#EBF6FF", "#0D7EC1", "#0B4A73", "#0769A6"],
    ["Total Accepted Ballots", totalAccepted.toLocaleString(), "#ECFDF5", "#149368", "#0B4F39", "#057A55"],
    [
      "Total Rejected Submissions",
      totalRejected.toLocaleString(),
      totalRejected > 0 ? "#FFF1F3" : "#FFF5EB",
      totalRejected > 0 ? "#DC3B5E" : "#D95D14",
      totalRejected > 0 ? "#831833" : "#7A3006",
      totalRejected > 0 ? "#C02046" : "#C24A06",
    ],
    [
      "Invalid / Incomplete Records",
      totalInvalid.toLocaleString(),
      totalInvalid > 0 ? "#FFF1F3" : "#ECFDF5",
      totalInvalid > 0 ? "#DC3B5E" : "#149368",
      totalInvalid > 0 ? "#831833" : "#0B4F39",
      totalInvalid > 0 ? "#C02046" : "#057A55",
    ],
    ["Voter Turnout", `${turnoutPct.toFixed(1)}%`, "#EEF2FF", "#4F46E5", "#3730A3", "#4F46E5"],
  ]
    .map(
      ([label, val, bg, border, textColor, valColor]) => `
        <div class="stat-box" style="background:${bg};border-color:${border};">
          <div class="stat-label" style="color:${textColor};">${escapeHtml(label)}</div>
          <div class="stat-value" style="color:${valColor};">${escapeHtml(val)}</div>
        </div>`
    )
    .join("");

  const positionSections = positions.length
    ? positions
        .map((pos, idx) => {
          const tone = POSITION_TONES[idx % POSITION_TONES.length];
          const validVotes = Number(pos.validVotes ?? 0);
          const invalidVotes = Number(pos.invalidVotes ?? 0);
          const votesCounted = Number(pos.votesCounted ?? 0);
          const candRows = (Array.isArray(pos.candidates) ? pos.candidates : [])
            .map((c, cIdx) => {
              const share = Math.min(Math.max(Number(c.sharePct ?? 0), 0), 100);
              return `
                <tr style="background:${cIdx % 2 === 1 ? "#F8F9FF" : "#FFFFFF"};">
                  <td style="font-weight:600;color:#0F172A;">${escapeHtml(c.name)}</td>
                  <td style="color:#434F6E;">${escapeHtml(c.party || "Independent")}</td>
                  <td>
                    <div class="bar-track" style="background:${tone.track};">
                      <div class="bar-fill" style="width:${share}%;background:${tone.bar};"></div>
                    </div>
                  </td>
                  <td class="num" style="font-weight:700;color:#0F172A;">${escapeHtml(Number(c.votes ?? 0).toLocaleString())}</td>
                  <td class="num" style="font-weight:700;color:${tone.value};">${escapeHtml(Number(c.sharePct ?? 0).toFixed(1))}%</td>
                </tr>`;
            })
            .join("");

          return `
            <div class="pos-block" style="border-color:${tone.borderSoft};">
              <div class="pos-header" style="background:${tone.bg};border-color:${tone.borderSoft};">
                <strong style="color:${tone.label};">${escapeHtml(pos.position)}</strong>
                <span style="color:${tone.hint};">Valid: <strong style="color:#057A55;">${escapeHtml(validVotes.toLocaleString())}</strong> · Invalid: <strong style="color:${invalidVotes > 0 ? "#C02046" : tone.label};">${escapeHtml(invalidVotes.toLocaleString())}</strong> · Total Counted: <strong style="color:${tone.value};">${escapeHtml(votesCounted.toLocaleString())}</strong></span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Party / Affiliation</th>
                    <th style="width:110px;">Share Chart</th>
                    <th class="num">Votes</th>
                    <th class="num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  ${candRows || '<tr><td colspan="5" class="muted">No candidates recorded for this position.</td></tr>'}
                </tbody>
                <tfoot>
                  <tr class="total-row">
                    <td colspan="3" style="color:${tone.label};">Position Total (${escapeHtml(pos.position)})</td>
                    <td class="num" style="color:${tone.value};">${escapeHtml(votesCounted.toLocaleString())}</td>
                    <td class="num" style="color:${tone.label};">${validVotes > 0 ? "100.0%" : "0.0%"}</td>
                  </tr>
                </tfoot>
              </table>
            </div>`;
        })
        .join("")
    : '<p class="muted">No positions were configured for this election.</p>';

  const rejectedRows = rejectedBreakdown.length
    ? rejectedBreakdown
        .map(
          (row, idx) => `
            <tr style="background:${idx % 2 === 1 ? "#FFF9F2" : "#FFFFFF"};">
              <td style="color:#7A3006;font-weight:500;">${escapeHtml(row.label || row.reason)}</td>
              <td class="num" style="color:#C24A06;font-weight:700;">${escapeHtml(Number(row.count ?? 0).toLocaleString())}</td>
            </tr>`
        )
        .join("")
    : '<tr style="background:#FFF9F2;"><td colspan="2" style="color:#7A3006;font-weight:600;">No rejected submissions recorded for this election.</td></tr>';

  const anomalyRows = anomalyItems.length
    ? anomalyItems
        .map(
          (item, idx) => `
            <tr style="background:${idx % 2 === 1 ? "#FFF6F7" : "#FFFFFF"};">
              <td style="color:#831833;font-weight:600;">${escapeHtml(ANOMALY_LABELS[item.type] || item.type)}</td>
              <td class="mono">${escapeHtml(item.voterRef || "—")}</td>
              <td>${escapeHtml(item.position || "—")}</td>
              <td>${escapeHtml(item.detail)}</td>
            </tr>`
        )
        .join("")
    : '<tr style="background:#ECFDF5;"><td colspan="4" style="color:#0B4F39;font-weight:600;">Zero invalid or incomplete ballot records detected.</td></tr>';

  const checksHtml = [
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
  ]
    .map((check) => {
      const bg = check.neutral ? "#FFF9F2" : check.passed ? "#F2FEF8" : "#FFF6F7";
      const border = check.neutral ? "#F8C69A" : check.passed ? "#A6E8CA" : "#F9BCC9";
      const fg = check.neutral ? "#7A3006" : check.passed ? "#0B4F39" : "#831833";
      const sub = check.neutral ? "#80553B" : check.passed ? "#3B6B5B" : "#874B5A";
      const pill = check.neutral ? "#E25E10" : check.passed ? "#0F9367" : "#E0355B";
      const pillLabel = check.neutral ? "LOGGED" : check.passed ? "PASS" : "FLAG";
      return `
        <div class="check-box" style="background:${bg};border-color:${border};">
          <div>
            <div style="font-weight:700;font-size:10px;color:${fg};">${escapeHtml(check.label)}</div>
            <div style="font-size:9px;color:${sub};margin-top:1px;">${escapeHtml(check.detail)}</div>
          </div>
          <span class="check-pill" style="background:${pill};">${pillLabel}</span>
        </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Election Reconciliation Report — ${escapeHtml(report?.electionTitle || "SecureVote")}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..800;1,9..40,400..700&family=JetBrains+Mono:wght@500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 11mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { color-scheme: light !important; }
    body {
      font-family: "DM Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-variant-numeric: tabular-nums;
      color: #0F172A;
      background: #FFFFFF;
      margin: 0;
      padding: 0;
      font-size: 10.5px;
      line-height: 1.45;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: linear-gradient(135deg, #4F46E5 0%, #6366F1 52%, #7C3AED 100%);
      color: #FFFFFF;
      border-radius: 10px 10px 0 0;
      padding: 14px 16px;
      gap: 14px;
    }
    .header-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .logo-tile {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      background: #FFFFFF;
      border: 1px solid rgba(255,255,255,0.5);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
    }
    .logo-tile img { width: 100%; height: 100%; object-fit: contain; transform: scale(1.24); }
    .brand { font-size: 9.5px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: #E0E7FF; margin: 0 0 2px; }
    h1 { font-size: 18px; margin: 0 0 2px; letter-spacing: -0.02em; color: #FFFFFF; font-weight: 800; }
    .subtitle { color: #EEF2FF; font-size: 11px; margin: 0; font-weight: 500; }
    .status-pill {
      padding: 6px 11px;
      border-radius: 7px;
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.05em;
      white-space: nowrap;
      background: ${badge.pillBg};
      color: ${badge.pillColor};
      border: 1px solid ${badge.pillBorder};
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px 16px;
      background: #F8F9FF;
      border: 1px solid #E3E8F8;
      border-top: none;
      border-radius: 0 0 10px 10px;
      padding: 10px 14px;
      margin-bottom: 12px;
      font-size: 10px;
    }
    .meta-label { color: #647194; font-weight: 700; text-transform: uppercase; font-size: 8.5px; letter-spacing: 0.04em; }
    .meta-value { color: #0F172A; font-weight: 700; margin-top: 1px; word-break: break-word; }
    .mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9.5px; }
    .status-banner {
      border: 1.5px solid ${badge.border};
      background: ${badge.bg};
      color: ${badge.color};
      border-radius: 8px;
      padding: 8px 12px;
      margin-bottom: 12px;
      font-size: 10px;
      line-height: 1.4;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.045em;
      color: #3B268F;
      margin: 14px 0 8px;
      padding-bottom: 4px;
      border-bottom: 1.5px solid #CDD5F0;
      page-break-after: avoid;
    }
    .step-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border-radius: 5px;
      background: linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%);
      color: #FFFFFF;
      font-size: 9.5px;
      font-weight: 800;
    }
    .stats-grid, .anomaly-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 7px;
      margin-bottom: 10px;
    }
    .stat-box {
      border: 1.5px solid #CDD5F0;
      border-radius: 8px;
      padding: 7px 9px;
      page-break-inside: avoid;
    }
    .stat-label { font-size: 8.5px; font-weight: 700; margin-bottom: 2px; }
    .stat-value { font-size: 15px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.1; }
    .turnout-card {
      background: #F2F9FF;
      border: 1px solid #A5D7F8;
      border-radius: 8px;
      padding: 8px 10px;
      margin-bottom: 10px;
      page-break-inside: avoid;
    }
    .turnout-row { display: flex; justify-content: space-between; align-items: center; font-size: 9.5px; margin-bottom: 5px; gap: 8px; }
    .bar-track { width: 100%; height: 6px; border-radius: 9999px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 9999px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 0; font-size: 10px; }
    th, td { border: 1px solid #E3E8F8; padding: 5px 7px; text-align: left; vertical-align: middle; }
    th {
      background: #EEF1FD;
      font-weight: 700;
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #434F6E;
    }
    .total-row td { background: #F8F9FF; font-weight: 800; font-size: 9.5px; border-top: 1.5px solid #CDD5F0; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .muted { color: #647194; font-style: italic; }
    .pos-block {
      margin-bottom: 10px;
      border: 1.5px solid #CDD5F0;
      border-radius: 8px;
      overflow: hidden;
      page-break-inside: avoid;
    }
    .pos-block table { border: none; }
    .pos-block th:first-child, .pos-block td:first-child { border-left: none; }
    .pos-block th:last-child, .pos-block td:last-child { border-right: none; }
    .pos-block tfoot td { border-bottom: none; }
    .pos-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 10px;
      border-bottom: 1px solid #CDD5F0;
      font-size: 10px;
      gap: 10px;
    }
    .checks-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 7px;
      page-break-inside: avoid;
    }
    .check-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      border: 1px solid #E3E8F8;
      border-radius: 7px;
      padding: 6px 9px;
    }
    .check-pill {
      padding: 2px 6px;
      border-radius: 5px;
      font-size: 8px;
      font-weight: 800;
      color: #FFFFFF;
      letter-spacing: 0.04em;
      white-space: nowrap;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 28px;
      margin-top: 24px;
      page-break-inside: avoid;
    }
    .sig-line { border-top: 1.5px solid #4F46E5; padding-top: 6px; font-size: 9.5px; color: #434F6E; }
    .footer {
      margin-top: 16px;
      border-top: 1px solid #E3E8F8;
      padding-top: 7px;
      font-size: 9px;
      color: #647194;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-brand">
      <span class="logo-tile"><img src="${escapeHtml(logoSrc)}" alt="SecureVote" /></span>
      <div>
        <div class="brand">SecureVote · Official Audit Document</div>
        <h1>Election Reconciliation Report</h1>
        <p class="subtitle">${escapeHtml(report?.electionTitle || "Untitled Election")}</p>
      </div>
    </div>
    <div class="status-pill">${escapeHtml(badge.label)}</div>
  </div>

  <div class="meta-grid">
    <div><div class="meta-label">Report ID</div><div class="meta-value mono">${escapeHtml(report?.id || "—")}</div></div>
    <div><div class="meta-label">Election Status</div><div class="meta-value" style="color:#4F46E5;">${escapeHtml(String(report?.electionStatus || "ended").toUpperCase())}</div></div>
    <div><div class="meta-label">Generated At</div><div class="meta-value">${escapeHtml(formatDateTime(report?.generatedAt))}</div></div>
    <div><div class="meta-label">Election Period Start</div><div class="meta-value">${escapeHtml(formatDateTime(report?.electionStartTime))}</div></div>
    <div><div class="meta-label">Election Ended At</div><div class="meta-value">${escapeHtml(formatDateTime(report?.electionEndTime))}</div></div>
    <div><div class="meta-label">Generated By</div><div class="meta-value">${escapeHtml(report?.generatedBy?.name || "Super Admin")}</div></div>
  </div>

  <div class="status-banner"><strong>${escapeHtml(badge.label)}</strong> — ${escapeHtml(badge.desc)}</div>

  <h2><span class="step-badge">1</span> Summary Totals</h2>
  <div class="stats-grid">${summaryCells}</div>

  <div class="turnout-card">
    <div class="turnout-row">
      <strong style="color:#0B4A73;">Voter Turnout &amp; Participation Progress</strong>
      <span style="color:#0769A6;font-weight:700;">${escapeHtml(totalParticipated.toLocaleString())} voted · ${escapeHtml(remainingEligible.toLocaleString())} did not vote (${escapeHtml(turnoutPct.toFixed(1))}%)</span>
    </div>
    <div class="bar-track" style="background:#DBEFFE;height:9px;">
      <div class="bar-fill" style="width:${turnoutPct}%;background:linear-gradient(90deg, #0E83C9 0%, #4F46E5 55%, #0F9367 100%);"></div>
    </div>
  </div>

  <h2><span class="step-badge">2</span> Votes Counted by Position</h2>
  ${positionSections}

  <h2><span class="step-badge">3</span> Invalid or Incomplete Ballot Records</h2>
  <div class="anomaly-grid">
    <div class="stat-box" style="background:#FFF5EB;border-color:#E6732A;"><div class="stat-label" style="color:#7A3006;">Incomplete Ballots</div><div class="stat-value" style="color:#C24A06;">${escapeHtml(Number(anomalies.incompleteBallotsCount ?? 0).toLocaleString())}</div></div>
    <div class="stat-box" style="background:#FFF1F3;border-color:#E35776;"><div class="stat-label" style="color:#831833;">Duplicate Records</div><div class="stat-value" style="color:#C02046;">${escapeHtml(Number(anomalies.duplicateVoteRecordsCount ?? 0).toLocaleString())}</div></div>
    <div class="stat-box" style="background:#F6F1FF;border-color:#9C65EC;"><div class="stat-label" style="color:#4C1D95;">Invalid Candidates</div><div class="stat-value" style="color:#6D28D9;">${escapeHtml(Number(anomalies.invalidCandidateRecordsCount ?? 0).toLocaleString())}</div></div>
    <div class="stat-box" style="background:#EBF6FF;border-color:#1D8ECF;"><div class="stat-label" style="color:#0B4A73;">Orphan Voter Votes</div><div class="stat-value" style="color:#0769A6;">${escapeHtml(Number(anomalies.orphanVoterVotesCount ?? 0).toLocaleString())}</div></div>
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

  <h2><span class="step-badge">4</span> Rejected Submissions Breakdown</h2>
  <table>
    <thead>
      <tr>
        <th>Rejection Reason</th>
        <th class="num">Count</th>
      </tr>
    </thead>
    <tbody>${rejectedRows}</tbody>
    <tfoot>
      <tr class="total-row">
        <td style="color:#7A3006;">Total Rejected Submissions</td>
        <td class="num" style="color:#C24A06;">${escapeHtml(totalRejected.toLocaleString())}</td>
      </tr>
    </tfoot>
  </table>

  <h2><span class="step-badge">5</span> Verification Summary</h2>
  <div class="checks-grid">${checksHtml}</div>

  <div class="signatures">
    <div class="sig-line"><strong style="color:#3B268F;">Super Admin / Election Officer Signature</strong><br/>Name &amp; Date</div>
    <div class="sig-line"><strong style="color:#3B268F;">Independent Observer / Auditor Signature</strong><br/>Name &amp; Date</div>
  </div>

  <div class="footer">
    <span style="color:#4F46E5;font-weight:700;">SecureVote Formal Election Reconciliation Report</span>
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
