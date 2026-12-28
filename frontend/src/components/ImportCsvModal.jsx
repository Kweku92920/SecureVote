import React, { useCallback, useEffect, useRef, useState } from "react";
import { readSheet } from "read-excel-file/browser";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  XCircle,
} from "lucide-react";
import { api, getAuthToken } from "../lib/api";
import { Badge, Button, FieldError, Label, Modal, Select } from "./ui";

const UPLOAD_CHUNK_SIZE = 2_000;
const POLL_INTERVAL_MS = 700;

const HEADER_NAME_RE = /^(name|full[_\s-]?name|voter|voter[_\s-]?name)$/i;
const HEADER_PHONE_RE = /^(phone|phone[_\s-]?number|mobile|tel|telephone|contact)$/i;
const HEADER_STATUS_RE = /^(status|verification[_\s-]?status|state)$/i;

/**
 * Fast RFC-4180 CSV line splitter using index slicing instead of char-by-char concatenation.
 */
function parseCsvRow(text, startIdx) {
  const len = text.length;
  const cells = [];
  let i = startIdx;

  while (i < len) {
    let ch = text.charCodeAt(i);
    // Skip leading spaces/tabs before a quoted cell
    while (i < len && (ch === 32 || ch === 9)) {
      i += 1;
      ch = text.charCodeAt(i);
    }

    if (ch === 34) {
      // Quoted field (supports escaped "" quotes and embedded commas)
      i += 1;
      let val = "";
      let segStart = i;
      while (i < len) {
        const c = text.charCodeAt(i);
        if (c === 34) {
          if (i + 1 < len && text.charCodeAt(i + 1) === 34) {
            val += text.slice(segStart, i) + '"';
            i += 2;
            segStart = i;
          } else {
            val += text.slice(segStart, i);
            i += 1;
            break;
          }
        } else {
          i += 1;
        }
      }
      cells.push(val.trim());
      while (i < len && text.charCodeAt(i) !== 44 && text.charCodeAt(i) !== 10 && text.charCodeAt(i) !== 13) {
        i += 1;
      }
    } else {
      const segStart = i;
      while (i < len && text.charCodeAt(i) !== 44 && text.charCodeAt(i) !== 10 && text.charCodeAt(i) !== 13) {
        i += 1;
      }
      cells.push(text.slice(segStart, i).trim());
    }

    if (i >= len) break;
    const sep = text.charCodeAt(i);
    if (sep === 44) {
      i += 1;
      if (i === len) cells.push("");
      continue;
    }
    if (sep === 13) {
      i += 1;
      if (i < len && text.charCodeAt(i) === 10) i += 1;
    } else if (sep === 10) {
      i += 1;
    }
    break;
  }

  return { cells, nextIdx: i };
}

function resolveColumnIndexes(headerCells) {
  const cleaned = headerCells.map((h) => String(h ?? "").trim());
  const nameIdx = cleaned.findIndex((h) => HEADER_NAME_RE.test(h));
  const phoneIdx = cleaned.findIndex((h) => HEADER_PHONE_RE.test(h));
  const statusIdx = cleaned.findIndex((h) => HEADER_STATUS_RE.test(h));
  const hasHeader = nameIdx >= 0 && phoneIdx >= 0;
  return {
    hasHeader,
    nameIdx: nameIdx >= 0 ? nameIdx : 0,
    phoneIdx: phoneIdx >= 0 ? phoneIdx : 1,
    statusIdx,
  };
}

async function parseCsvText(rawText) {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const len = text.length;
  let pos = 0;
  let lineNo = 0;
  let cols = null;
  const rows = [];

  while (pos < len) {
    // Skip empty lines quickly
    const c0 = text.charCodeAt(pos);
    if (c0 === 10 || c0 === 13) {
      pos += 1;
      continue;
    }
    const { cells, nextIdx } = parseCsvRow(text, pos);
    pos = nextIdx;
    lineNo += 1;
    if (!cells.length || cells.every((cell) => !cell)) continue;

    if (!cols) {
      cols = resolveColumnIndexes(cells);
      if (cols.hasHeader) continue;
    }

    rows.push({
      rowNumber: lineNo,
      name: String(cells[cols.nameIdx] ?? "").trim(),
      phone: String(cells[cols.phoneIdx] ?? "").trim(),
      status: cols.statusIdx >= 0 ? String(cells[cols.statusIdx] ?? "").trim() : "",
    });

    // Yield periodically on very large files so the browser stays responsive
    if (rows.length % 5_000 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return rows;
}

async function parseExcelFile(file) {
  const sheetRows = await readSheet(file);
  if (!Array.isArray(sheetRows) || !sheetRows.length) return [];

  let cols = null;
  const rows = [];
  for (let i = 0; i < sheetRows.length; i += 1) {
    const raw = Array.isArray(sheetRows[i]) ? sheetRows[i] : [];
    const cells = raw.map((val) => (val == null ? "" : String(val).trim()));
    if (!cells.length || cells.every((c) => !c)) continue;
    if (!cols) {
      cols = resolveColumnIndexes(cells);
      if (cols.hasHeader) continue;
    }
    rows.push({
      rowNumber: i + 1,
      name: cells[cols.nameIdx] ?? "",
      phone: cells[cols.phoneIdx] ?? "",
      status: cols.statusIdx >= 0 ? cells[cols.statusIdx] ?? "" : "",
    });
    if (rows.length % 5_000 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return rows;
}

const formatDuration = (ms) => {
  const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1_000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
};

const isActiveStatus = (status) =>
  ["uploading", "queued", "processing", "recovering"].includes(String(status || ""));

const STATUS_BADGE = {
  uploading: { tone: "accent", label: "Uploading" },
  queued: { tone: "accent", label: "Queued" },
  processing: { tone: "live", label: "Importing" },
  recovering: { tone: "warning", label: "Recovering" },
  completed: { tone: "success", label: "Completed" },
  failed: { tone: "danger", label: "Failed" },
  cancelled: { tone: "warning", label: "Cancelled" },
};

const isCancelling = (job, cancellingFlag) =>
  Boolean(cancellingFlag) ||
  (Boolean(job?.cancelRequested) && isActiveStatus(job?.status));

const ImportCsvModal = ({
  isOpen,
  onClose,
  initialJob = null,
  onJobChange,
  onImportComplete,
}) => {
  const [autoVerify, setAutoVerify] = useState(true);
  const [duplicateStrategy, setDuplicateStrategy] = useState("skip");
  const [dragActive, setDragActive] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | parsing | uploading | tracking
  const [statusNote, setStatusNote] = useState("");
  const [uploadPct, setUploadPct] = useState(0);
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const fileRef = useRef(null);
  const notifiedCompletedIdRef = useRef(null);
  const uploadAbortRef = useRef(false);

  const reportJobUpdate = useCallback(
    (nextJob) => {
      setJob(nextJob);
      onJobChange?.(nextJob);
      if (
        nextJob &&
        nextJob.status === "completed" &&
        notifiedCompletedIdRef.current !== nextJob.id
      ) {
        notifiedCompletedIdRef.current = nextJob.id;
        onImportComplete?.(nextJob);
      }
    },
    [onJobChange, onImportComplete]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (initialJob) {
      setJob(initialJob);
      setPhase("tracking");
      setError("");
      setCancelRequested(false);
    }
  }, [isOpen, initialJob]);

  // Poll job progress while active
  useEffect(() => {
    if (!isOpen || phase !== "tracking" || !job?.id || !isActiveStatus(job.status)) {
      return undefined;
    }
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await api.get(`/voters/import/jobs/${job.id}`);
        if (!cancelled) {
          reportJobUpdate(fresh);
        }
      } catch {
        // Ignore transient poll errors; next tick retries
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, phase, job?.id, job?.status, reportJobUpdate]);

  const resetForNewFile = () => {
    setPhase("idle");
    setJob(null);
    setError("");
    setUploadPct(0);
    setStatusNote("");
    setCancelRequested(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const ingestFile = async (file) => {
    if (!file) return;
    const lowerName = String(file.name || "").toLowerCase();
    const isExcel = lowerName.endsWith(".xlsx");
    const isCsv = lowerName.endsWith(".csv") || lowerName.endsWith(".txt") || file.type.includes("csv");
    if (!isExcel && !isCsv) {
      if (lowerName.endsWith(".xls")) {
        setError("Legacy .xls files are not supported. Save the spreadsheet as .xlsx or .csv and retry.");
      } else {
        setError("Please upload a .csv or .xlsx spreadsheet file.");
      }
      return;
    }

    setError("");
    setCancelRequested(false);
    uploadAbortRef.current = false;
    setPhase("parsing");
    setUploadPct(0);
    setStatusNote(`Reading ${file.name}...`);

    try {
      const rows = isExcel ? await parseExcelFile(file) : await parseCsvText(await file.text());
      if (!rows.length) {
        setError("No voter rows found. Include columns: name, phone (optional: status).");
        setPhase("idle");
        return;
      }

      setPhase("uploading");
      setStatusNote(`Preparing import for ${rows.length.toLocaleString()} records...`);
      const createdJob = await api.post("/voters/import/jobs", {
        fileName: file.name,
        totalRows: rows.length,
        defaultStatus: autoVerify ? "Verified" : "Pending",
        duplicateStrategy,
      });
      reportJobUpdate(createdJob);

      const totalChunks = Math.ceil(rows.length / UPLOAD_CHUNK_SIZE);
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        if (uploadAbortRef.current) {
          await api.post(`/voters/import/jobs/${createdJob.id}/cancel`, {}).catch(() => {});
          setError("Import cancelled before any rows were processed.");
          resetForNewFile();
          return;
        }
        const start = chunkIndex * UPLOAD_CHUNK_SIZE;
        const slice = rows.slice(start, start + UPLOAD_CHUNK_SIZE);
        await api.post(`/voters/import/jobs/${createdJob.id}/chunks`, {
          chunkIndex,
          rows: slice,
        });
        const doneRows = Math.min(start + slice.length, rows.length);
        setUploadPct(Math.round((doneRows / rows.length) * 100));
        setStatusNote(
          `Uploaded ${doneRows.toLocaleString()} of ${rows.length.toLocaleString()} rows...`
        );
      }

      const startedJob = await api.post(`/voters/import/jobs/${createdJob.id}/start`, {});
      notifiedCompletedIdRef.current = null;
      reportJobUpdate(startedJob);
      setCancelRequested(false);
      setPhase("tracking");
    } catch (err) {
      if (uploadAbortRef.current) {
        setError("Import cancelled.");
        resetForNewFile();
        return;
      }
      setError(err?.message || "Could not start bulk voter import.");
      setPhase("idle");
    }
  };

  const handleRetryJob = async () => {
    if (!job?.id) return;
    setActionBusy(true);
    setError("");
    try {
      const resumed = await api.post(`/voters/import/jobs/${job.id}/retry`, {});
      notifiedCompletedIdRef.current = null;
      setCancelRequested(false);
      reportJobUpdate(resumed);
    } catch (err) {
      setError(err?.message || "Could not retry import job.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelJob = async () => {
    if (!job?.id) return;
    setActionBusy(true);
    setCancelRequested(true);
    setError("");
    try {
      const updated = await api.post(`/voters/import/jobs/${job.id}/cancel`, {});
      setCancelRequested(false);
      reportJobUpdate(updated);
      if (isActiveStatus(updated?.status)) {
        setStatusNote("Cancel requested — stopping after the current batch...");
      }
    } catch (err) {
      setCancelRequested(false);
      setError(err?.message || "Could not cancel import job.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDownloadErrors = async () => {
    if (!job?.id) return;
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/voters/import/jobs/${job.id}/errors.csv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Failed to download error report.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `voter-import-errors-${job.id.slice(-6)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err?.message || "Could not download error report.");
    }
  };

  const handleCancelUpload = () => {
    if (phase === "uploading" || phase === "parsing") {
      uploadAbortRef.current = true;
      setStatusNote("Cancelling import...");
      return;
    }
    onClose();
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
    else if (e.type === "dragleave") setDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (phase !== "idle") return;
    ingestFile(e.dataTransfer.files?.[0]);
  };

  const downloadSample = () => {
    const csv = 'name,phone,status\n"Voter Full Name",0240000001,Verified\n';
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "voters_sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const active = phase === "tracking" && job && isActiveStatus(job.status);
  const cancelling = isCancelling(job, cancelRequested);
  const badgeMeta = STATUS_BADGE[job?.status] || STATUS_BADGE.queued;
  const busy = phase === "parsing" || phase === "uploading" || cancelling;

  return (
    <Modal
      open={isOpen}
      onClose={busy ? undefined : onClose}
      title={phase === "tracking" ? "Bulk voter import progress" : "Import voters (CSV or Excel)"}
      description={
        phase === "tracking"
          ? `${job?.fileName || "Voter import"} · SMS notifications are not sent during import.`
          : "Upload a .csv or .xlsx file with name and phone columns (optional: status). Large files process safely in the background."
      }
      size={phase === "tracking" ? "lg" : "md"}
      footer={
        phase === "tracking" && job ? (
          <div className="flex flex-wrap items-center justify-end gap-2.5 w-full">
            {Array.isArray(job.errors) && job.errors.length > 0 && (
              <Button variant="secondary" size="sm" onClick={handleDownloadErrors} className="sm:mr-auto">
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Failed rows CSV
              </Button>
            )}
            {active ? (
              <>
                <Button
                  variant="dangerGhost"
                  onClick={handleCancelJob}
                  disabled={actionBusy || cancelling}
                >
                  {cancelling ? "Cancelling…" : "Cancel import"}
                </Button>
                <Button onClick={onClose}>Run in background</Button>
              </>
            ) : (
              <>
                {(job.status === "failed" || job.status === "cancelled") && (
                  <Button variant="secondary" onClick={handleRetryJob} disabled={actionBusy}>
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Retry remaining
                  </Button>
                )}
                <Button variant="secondary" onClick={resetForNewFile}>
                  Import another
                </Button>
                <Button onClick={onClose}>Done</Button>
              </>
            )}
          </div>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={downloadSample} className="sm:mr-auto">
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Sample CSV
            </Button>
            <Button variant="secondary" onClick={handleCancelUpload}>
              {phase === "uploading" || phase === "parsing" ? "Cancel import" : "Cancel"}
            </Button>
          </>
        )
      }
    >
      {phase === "tracking" && job ? (
        <div className="space-y-4 text-left">
          {/* Status + Progress */}
          <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {job.status === "completed" ? (
                  <CheckCircle2 className="w-4.5 h-4.5 text-[var(--sv-success-text)]" aria-hidden="true" />
                ) : job.status === "failed" ? (
                  <XCircle className="w-4.5 h-4.5 text-[var(--sv-danger-text)]" aria-hidden="true" />
                ) : job.status === "cancelled" ? (
                  <AlertTriangle className="w-4.5 h-4.5 text-[var(--sv-warning-text)]" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-[var(--sv-accent)] animate-spin" aria-hidden="true" />
                )}
                <Badge tone={cancelling ? "warning" : badgeMeta.tone}>
                  {cancelling ? "Cancelling…" : badgeMeta.label}
                </Badge>
              </div>
              <span className="text-[12.5px] font-semibold text-[var(--sv-text-secondary)] tabular-nums">
                {Number(job.processedRows ?? 0).toLocaleString()} /{" "}
                {Number(job.totalRows ?? 0).toLocaleString()} ({Number(job.progressPct ?? 0).toFixed(1)}%)
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-[var(--sv-border)] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  job.status === "failed"
                    ? "bg-rose-500"
                    : job.status === "completed"
                      ? "bg-emerald-500"
                      : "bg-indigo-600"
                }`}
                style={{ width: `${Math.min(100, Math.max(0, Number(job.progressPct) || 0))}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--sv-text-muted)] tabular-nums">
              <span>
                Speed:{" "}
                <strong className="text-[var(--sv-text)]">
                  {Number(job.rowsPerSec ?? 0).toLocaleString()} rows/sec
                </strong>{" "}
                · Elapsed: {formatDuration(job.durationMs)}
                {active && job.etaMs > 0 ? ` · ETA: ~${formatDuration(job.etaMs)}` : ""}
              </span>
              <span>
                Batches: {Number(job.batchCount ?? 0)} · DB ops: {Number(job.dbBatchOps ?? 0)}
              </span>
            </div>
          </div>

          {/* Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-3">
              <p className="text-[11.5px] text-[var(--sv-text-muted)] font-medium">Processed</p>
              <p className="text-[20px] font-bold text-[var(--sv-text)] tabular-nums mt-0.5">
                {Number(job.processedRows ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--sv-success-border)] bg-[var(--sv-success-soft)] p-3">
              <p className="text-[11.5px] text-[var(--sv-success-text)] font-medium">
                {job.duplicateStrategy === "update" ? "Inserted / updated" : "Successful"}
              </p>
              <p className="text-[20px] font-bold text-[var(--sv-success-text)] tabular-nums mt-0.5">
                {(
                  Number(job.successfulRows ?? 0) +
                  (job.duplicateStrategy === "update" ? Number(job.updatedRows ?? 0) : 0)
                ).toLocaleString()}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--sv-warning-border)] bg-[var(--sv-warning-soft)] p-3">
              <p className="text-[11.5px] text-[var(--sv-warning-text)] font-medium">Duplicates</p>
              <p className="text-[20px] font-bold text-[var(--sv-warning-text)] tabular-nums mt-0.5">
                {Number(job.duplicateRows ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] p-3">
              <p className="text-[11.5px] text-[var(--sv-danger-text)] font-medium">Failed</p>
              <p className="text-[20px] font-bold text-[var(--sv-danger-text)] tabular-nums mt-0.5">
                {Number(job.failedRows ?? 0).toLocaleString()}
              </p>
            </div>
          </div>

          {job.lastError && (
            <p className="text-[12.5px] text-[var(--sv-danger-text)] rounded-[12px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] px-3.5 py-2.5">
              {job.lastError}
            </p>
          )}

          <p className="text-[12px] text-[var(--sv-text-muted)]">
            SMS notifications are kept separate and were <strong>not</strong> sent during this
            import. Dispatch codes anytime from Voter Management or SMS Broadcast.
          </p>

          {/* Error preview table */}
          {Array.isArray(job.errors) && job.errors.length > 0 && (
            <div className="rounded-[12px] border border-[var(--sv-border)] overflow-hidden">
              <div className="px-3.5 py-2 bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] text-[12px] font-semibold text-[var(--sv-text-secondary)]">
                Error sample (showing {Math.min(job.errors.length, 8)} of {job.errors.length} recorded)
              </div>
              <div className="overflow-x-auto max-h-48 overflow-y-auto">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--sv-border)] text-[var(--sv-text-muted)]">
                      <th className="py-1.5 pl-3 pr-2 font-medium">Row</th>
                      <th className="py-1.5 px-2 font-medium">Name</th>
                      <th className="py-1.5 px-2 font-medium">Phone</th>
                      <th className="py-1.5 pl-2 pr-3 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--sv-border)]">
                    {job.errors.slice(0, 8).map((item, idx) => (
                      <tr key={`${item.rowNumber}-${idx}`}>
                        <td className="py-1.5 pl-3 pr-2 tabular-nums text-[var(--sv-text-muted)]">
                          {item.rowNumber ?? "—"}
                        </td>
                        <td className="py-1.5 px-2 text-[var(--sv-text)] truncate max-w-[140px]">
                          {item.name || "—"}
                        </td>
                        <td className="py-1.5 px-2 font-mono text-[var(--sv-text-secondary)]">
                          {item.phone || "—"}
                        </td>
                        <td className="py-1.5 pl-2 pr-3 text-[var(--sv-danger-text)]">
                          {item.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <FieldError>{error}</FieldError>
        </div>
      ) : (
        <div className="space-y-4">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain"
            className="hidden"
            onChange={(e) => ingestFile(e.target.files?.[0])}
          />

          <div
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (!busy && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                fileRef.current?.click();
              }
            }}
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={() => !busy && fileRef.current?.click()}
            className={`border border-dashed rounded-[var(--sv-radius-lg)] p-7 flex flex-col items-center justify-center gap-2.5 select-none transition-colors ${
              busy
                ? "border-[var(--sv-border)] bg-[var(--sv-surface-hover)] cursor-wait"
                : dragActive
                  ? "border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] cursor-pointer"
                  : "border-[var(--sv-border-strong)] bg-[var(--sv-surface-hover)] hover:border-[var(--sv-text-muted)] cursor-pointer"
            }`}
          >
            <div className="w-10 h-10 rounded-[var(--sv-radius-md)] bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text-secondary)] flex items-center justify-center">
              {busy ? (
                <RefreshCw className="w-4 h-4 animate-spin text-[var(--sv-accent)]" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <p className="text-[14px] font-medium text-[var(--sv-text)]">
              {busy ? statusNote || "Processing file..." : "Choose or drop CSV / Excel (.xlsx) file"}
            </p>
            <p className="text-[12.5px] text-[var(--sv-text-muted)]">
              UTF-8 CSV or .xlsx · columns: name, phone, status
            </p>
            {phase === "uploading" && (
              <div className="w-full max-w-xs h-2 rounded-full bg-[var(--sv-border)] overflow-hidden mt-1">
                <div
                  className="h-full bg-indigo-600 transition-all duration-200"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <Label htmlFor="duplicate-strategy">Duplicate phone handling</Label>
              <Select
                id="duplicate-strategy"
                value={duplicateStrategy}
                disabled={busy}
                onChange={(e) => setDuplicateStrategy(e.target.value)}
              >
                <option value="skip">Skip existing voters (preserve secret codes &amp; status)</option>
                <option value="update">Update name &amp; status for existing voters (preserve secret codes)</option>
              </Select>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoVerify}
                disabled={busy}
                onChange={(e) => setAutoVerify(e.target.checked)}
                className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)]"
              />
              <span className="text-[13px] font-medium text-[var(--sv-text-secondary)]">
                Mark imported voters as Verified when status is omitted
              </span>
            </label>

            <p className="text-[12px] text-[var(--sv-text-muted)] flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Processed in controlled background batches without sending SMS during import.
            </p>
          </div>

          <FieldError>{error}</FieldError>
        </div>
      )}
    </Modal>
  );
};

export default ImportCsvModal;
