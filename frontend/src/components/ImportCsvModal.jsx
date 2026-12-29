import React, { useEffect, useRef, useState } from "react";
import {
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  RotateCcw,
  FileSpreadsheet,
  ArrowRight,
  PauseCircle,
  Play,
  Ban,
} from "lucide-react";
import { Badge, Button, FieldError, Modal } from "./ui";
import { api } from "../lib/api";
import { useConfirm } from "../context/ConfirmContext";

const CHUNK_BYTES = 256 * 1024; // 256 KB streaming slices
const IMPORT_BATCH_SIZE = 500; // Controlled 500-row bulkWrite batches
const MAX_UPLOAD_RETRIES = 3;
const POLL_INTERVAL_MS = 1200;

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectHeader(cells) {
  const normalized = cells.map((h) => String(h || "").trim().toLowerCase());
  const nameIdx = normalized.findIndex(
    (h) => /^(name|full_?name|voter)$/.test(h) || h === "fullname"
  );
  const phoneIdx = normalized.findIndex((h) =>
    /^(phone|mobile|tel|telephone)$/.test(h)
  );
  const statusIdx = normalized.findIndex((h) => /^status$/.test(h));
  const hasHeader = nameIdx >= 0 && phoneIdx >= 0;
  return {
    hasHeader,
    nameIdx: nameIdx >= 0 ? nameIdx : 0,
    phoneIdx: phoneIdx >= 0 ? phoneIdx : 1,
    statusIdx,
  };
}

function parseRowCells(parts, mapping, defaultStatus) {
  const rawName = String(parts[mapping.nameIdx] || "").trim();
  const rawPhone = String(parts[mapping.phoneIdx] || "").trim();
  const rawStatus =
    mapping.statusIdx >= 0 ? String(parts[mapping.statusIdx] || "").trim() : "";

  if (!rawName || !rawPhone) return null;

  let status = defaultStatus ? "Verified" : "Pending";
  const lower = rawStatus.toLowerCase();
  if (lower === "verified") status = "Verified";
  else if (lower === "pending") status = "Pending";

  return {
    name: rawName.slice(0, 160),
    phone: rawPhone.replace(/\s+/g, "").slice(0, 32),
    status,
  };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const uploadBatchWithRetry = async (jobId, batchIndex, rows, isAborted) => {
  let attempt = 0;
  let lastError = null;
  while (attempt < MAX_UPLOAD_RETRIES) {
    if (isAborted()) throw new Error("Upload stopped.");
    try {
      return await api.post(`/voters/import/jobs/${jobId}/batches`, {
        batchIndex,
        rows,
      });
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || "");
      const isClientRejection =
        /between 1 and|not found|invalid|unauthorized|forbidden|cancelled|stopped/i.test(msg);
      if (isClientRejection) throw err;
      attempt += 1;
      if (attempt < MAX_UPLOAD_RETRIES) {
        await delay(350 * 2 ** attempt);
      }
    }
  }
  throw lastError || new Error(`Failed to upload batch ${batchIndex + 1}.`);
};

const formatCount = (val) => Number(val || 0).toLocaleString();

const formatTimestamp = (value) => {
  if (!value) return "";
  try {
    return new Date(value).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const STATUS_META = {
  uploading: { label: "Uploading", tone: "indigo" },
  queued: { label: "Queued", tone: "indigo" },
  processing: { label: "Processing", tone: "cyan" },
  stopped: { label: "Stopped", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "danger" },
  completed: { label: "Completed", tone: "success" },
  completed_with_errors: { label: "Completed with issues", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
};

const isTerminalStatus = (status) =>
  status === "completed" ||
  status === "completed_with_errors" ||
  status === "failed" ||
  status === "cancelled";

const shouldPollJob = (job) => {
  if (!job?.id) return false;
  if (job.isStopping || job.isCancelling) return true;
  if (job.status === "stopped" || isTerminalStatus(job.status)) return false;
  return job.status === "uploading" || job.status === "queued" || job.status === "processing";
};

const ImportCsvModal = ({
  isOpen,
  onClose,
  initialJob = null,
  onJobStarted,
  onJobUpdated,
  onJobComplete,
}) => {
  const confirm = useConfirm();
  const [autoVerify, setAutoVerify] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | uploading | tracking
  const [uploadStats, setUploadStats] = useState({
    fileName: "",
    fileSize: 0,
    bytesRead: 0,
    uploadedRows: 0,
    uploadedBatches: 0,
    skippedLocal: 0,
  });
  const [job, setJob] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const abortModeRef = useRef(null); // null | "stop" | "cancel"
  const activeJobIdRef = useRef("");
  const notifiedDoneRef = useRef("");
  const stalledPollsRef = useRef(0);
  const lastProgressRef = useRef({ processedBatches: -1, processedCount: -1 });

  const phaseRef = useRef("idle");
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    activeJobIdRef.current = job?.id || "";
  }, [job?.id]);

  // Reset or attach initialJob whenever modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setError("");
    setDragActive(false);
    if (initialJob) {
      setJob(initialJob);
      setPhase("tracking");
      setUploadStats({
        fileName: initialJob.fileName || "voters.csv",
        fileSize: 0,
        bytesRead: 0,
        uploadedRows: initialJob.totalExpected || 0,
        uploadedBatches: initialJob.receivedBatches || initialJob.totalBatches || 0,
        skippedLocal: 0,
      });
      notifiedDoneRef.current = isTerminalStatus(initialJob.status) ? initialJob.id : "";
      stalledPollsRef.current = 0;
    } else if (phaseRef.current !== "uploading") {
      setJob(null);
      setPhase("idle");
      notifiedDoneRef.current = "";
      stalledPollsRef.current = 0;
    }
  }, [isOpen, initialJob]);

  // Poll durable job while modal is open and job is actively running or settling after stop/cancel
  const pollActive = isOpen && phase === "tracking" && shouldPollJob(job);
  const pollJobId = job?.id || "";

  useEffect(() => {
    if (!pollActive || !pollJobId) {
      return undefined;
    }

    let cancelled = false;
    let timer = null;

    const poll = async () => {
      try {
        let nextJob = await api.get(`/voters/import/jobs/${pollJobId}`);
        if (cancelled) return;

        const prev = lastProgressRef.current;
        const progressed =
          nextJob.processedBatches !== prev.processedBatches ||
          nextJob.processedCount !== prev.processedCount;

        if (progressed) {
          stalledPollsRef.current = 0;
          lastProgressRef.current = {
            processedBatches: nextJob.processedBatches,
            processedCount: nextJob.processedCount,
          };
        } else if (
          (nextJob.status === "queued" || nextJob.status === "processing") &&
          !nextJob.stopRequested &&
          !nextJob.cancelRequested
        ) {
          stalledPollsRef.current += 1;
          if (stalledPollsRef.current >= 2) {
            stalledPollsRef.current = 0;
            nextJob = await api
              .post(`/voters/import/jobs/${pollJobId}/tick`, {})
              .catch(() => nextJob);
          }
        }

        if (cancelled) return;
        setJob(nextJob);
        onJobUpdated?.(nextJob);

        if (isTerminalStatus(nextJob.status) && !nextJob.isCancelling) {
          if (notifiedDoneRef.current !== nextJob.id) {
            notifiedDoneRef.current = nextJob.id;
            onJobComplete?.(nextJob);
          }
          return;
        }
        if (nextJob.status === "stopped" && !nextJob.isStopping) {
          return;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Unable to refresh import progress.");
        }
      }
      if (!cancelled) {
        timer = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    timer = setTimeout(poll, 350);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pollActive, pollJobId, onJobUpdated, onJobComplete]);

  const startStreamingImport = async (file) => {
    if (!file) return;
    setError("");
    abortModeRef.current = null;
    notifiedDoneRef.current = "";
    stalledPollsRef.current = 0;
    lastProgressRef.current = { processedBatches: -1, processedCount: -1 };
    setPhase("uploading");
    setJob(null);

    const fileSize = file.size || 0;
    const fileName = file.name || "voters.csv";
    setUploadStats({
      fileName,
      fileSize,
      bytesRead: 0,
      uploadedRows: 0,
      uploadedBatches: 0,
      skippedLocal: 0,
    });

    const defaultStatusLabel = autoVerify ? "Verified" : "Pending";
    let createdJob = null;
    let decoder = new TextDecoder("utf-8");
    let carry = "";
    let mapping = null;
    let batchBuffer = [];
    let batchIndex = 0;
    let uploadedRows = 0;
    let skippedLocal = 0;
    let offset = 0;
    let isFirstChunk = true;

    const flushBatch = async () => {
      if (!batchBuffer.length || abortModeRef.current) return;
      if (!createdJob) {
        createdJob = await api.post("/voters/import/jobs", {
          fileName,
          defaultStatus: defaultStatusLabel,
          totalExpected: 0,
        });
        activeJobIdRef.current = createdJob.id;
        setJob(createdJob);
        onJobStarted?.(createdJob);
      }
      if (abortModeRef.current) return;
      const rowsToSend = batchBuffer;
      batchBuffer = [];
      await uploadBatchWithRetry(
        createdJob.id,
        batchIndex,
        rowsToSend,
        () => Boolean(abortModeRef.current)
      );
      batchIndex += 1;
      uploadedRows += rowsToSend.length;
      setUploadStats({
        fileName,
        fileSize,
        bytesRead: Math.min(offset, fileSize),
        uploadedRows,
        uploadedBatches: batchIndex,
        skippedLocal,
      });
    };

    const processLine = async (rawLine) => {
      if (abortModeRef.current) return;
      const line = rawLine.trim();
      if (!line) return;
      const cells = splitCsvLine(line);
      if (!mapping) {
        mapping = detectHeader(cells);
        if (mapping.hasHeader) return;
      }
      const row = parseRowCells(cells, mapping, autoVerify);
      if (!row) {
        skippedLocal += 1;
        return;
      }
      batchBuffer.push(row);
      if (batchBuffer.length >= IMPORT_BATCH_SIZE) {
        await flushBatch();
      }
    };

    try {
      while (offset < fileSize) {
        if (abortModeRef.current) break;
        const slice = file.slice(offset, offset + CHUNK_BYTES);
        const buf = await slice.arrayBuffer();
        offset += buf.byteLength || CHUNK_BYTES;

        let text = decoder.decode(buf, { stream: true });
        if (isFirstChunk) {
          if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
          isFirstChunk = false;
        }

        const combined = carry + text;
        const lines = combined.split(/\r\n|\n|\r/);
        carry = lines.pop() || "";

        for (let i = 0; i < lines.length; i += 1) {
          if (abortModeRef.current) break;
          await processLine(lines[i]);
        }

        setUploadStats({
          fileName,
          fileSize,
          bytesRead: Math.min(offset, fileSize),
          uploadedRows,
          uploadedBatches: batchIndex,
          skippedLocal,
        });

        await delay(0);
      }

      if (!abortModeRef.current) {
        const tail = decoder.decode();
        const finalLine = carry + tail;
        if (finalLine.trim()) {
          await processLine(finalLine);
        }
        await flushBatch();
      } else {
        batchBuffer = [];
      }

      carry = "";
      batchBuffer = [];
      decoder = null;

      if (!createdJob) {
        setPhase("idle");
        setError(
          abortModeRef.current === "cancel"
            ? "Import cancelled before any voter records were uploaded."
            : abortModeRef.current === "stop"
              ? "Import stopped before any voter records were uploaded."
              : "No valid voter rows found. Include columns: name, phone."
        );
        return;
      }

      const mode = abortModeRef.current;
      if (mode === "cancel") {
        const cancelledJob = await api.post(`/voters/import/jobs/${createdJob.id}/cancel`, {});
        setJob(cancelledJob);
        onJobUpdated?.(cancelledJob);
        setPhase("tracking");
        if (!cancelledJob.isCancelling && notifiedDoneRef.current !== cancelledJob.id) {
          notifiedDoneRef.current = cancelledJob.id;
          onJobComplete?.(cancelledJob);
        }
        return;
      }

      if (mode === "stop") {
        const stoppedJob = await api.post(`/voters/import/jobs/${createdJob.id}/stop`, {});
        await api
          .post(`/voters/import/jobs/${createdJob.id}/finalize`, {
            totalBatches: batchIndex,
            totalExpected: uploadedRows,
          })
          .then((finalized) => {
            setJob(finalized);
            onJobUpdated?.(finalized);
          })
          .catch(() => {
            setJob(stoppedJob);
            onJobUpdated?.(stoppedJob);
          });
        setPhase("tracking");
        return;
      }

      const finalized = await api.post(`/voters/import/jobs/${createdJob.id}/finalize`, {
        totalBatches: batchIndex,
        totalExpected: uploadedRows,
      });

      setJob(finalized);
      onJobUpdated?.(finalized);
      setPhase("tracking");

      if (isTerminalStatus(finalized.status) && notifiedDoneRef.current !== finalized.id) {
        notifiedDoneRef.current = finalized.id;
        onJobComplete?.(finalized);
      }
    } catch (err) {
      batchBuffer = [];
      const mode = abortModeRef.current;
      if (createdJob) {
        if (mode === "cancel") {
          const cancelledJob = await api
            .post(`/voters/import/jobs/${createdJob.id}/cancel`, {})
            .catch(() => null);
          if (cancelledJob) {
            setJob(cancelledJob);
            onJobUpdated?.(cancelledJob);
          }
          setPhase("tracking");
          return;
        }
        if (mode === "stop") {
          const stoppedJob = await api
            .post(`/voters/import/jobs/${createdJob.id}/stop`, {})
            .catch(() => null);
          if (stoppedJob) {
            setJob(stoppedJob);
            onJobUpdated?.(stoppedJob);
          }
          setPhase("tracking");
          return;
        }
        if (batchIndex > 0) {
          try {
            const partial = await api.post(`/voters/import/jobs/${createdJob.id}/finalize`, {
              totalBatches: batchIndex,
              totalExpected: uploadedRows,
            });
            setJob(partial);
            onJobUpdated?.(partial);
            setPhase("tracking");
          } catch {
            setPhase("tracking");
          }
        } else {
          setPhase("idle");
        }
      } else {
        setPhase("idle");
      }
      setError(err?.message || "Could not import CSV file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleStopImport = async () => {
    if (stopping || cancelling) return;
    const targetId = activeJobIdRef.current || job?.id;

    if (phase === "uploading") {
      abortModeRef.current = "stop";
      if (!targetId) return;
    }

    if (!targetId) return;
    try {
      setStopping(true);
      setError("");
      const updated = await api.post(`/voters/import/jobs/${targetId}/stop`, {});
      setJob(updated);
      onJobUpdated?.(updated);
    } catch (err) {
      setError(err?.message || "Unable to stop import.");
    } finally {
      setStopping(false);
    }
  };

  const handleResumeImport = async () => {
    if (!job?.id || resuming || cancelling) return;
    try {
      setResuming(true);
      setError("");
      notifiedDoneRef.current = "";
      stalledPollsRef.current = 0;
      const updated = await api.post(`/voters/import/jobs/${job.id}/resume`, {});
      setJob(updated);
      onJobUpdated?.(updated);
      setPhase("tracking");
    } catch (err) {
      setError(err?.message || "Unable to resume import.");
    } finally {
      setResuming(false);
    }
  };

  const handleCancelImport = async () => {
    if (cancelling) return;
    const targetId = activeJobIdRef.current || job?.id;
    const confirmed = await confirm({
      title: "Cancel voter import?",
      message:
        "This will permanently stop the import and cancel all remaining batches. Voters that have already been imported will be kept safely and will not be deleted. Cancelled imports cannot be resumed.",
      confirmText: "Cancel import",
      cancelText: "Keep running",
      danger: true,
    });
    if (!confirmed) return;

    if (phase === "uploading") {
      abortModeRef.current = "cancel";
      if (!targetId) return;
    }

    if (!targetId) return;
    try {
      setCancelling(true);
      setError("");
      const updated = await api.post(`/voters/import/jobs/${targetId}/cancel`, {});
      setJob(updated);
      onJobUpdated?.(updated);
      setPhase("tracking");
      if (!updated.isCancelling && notifiedDoneRef.current !== updated.id) {
        notifiedDoneRef.current = updated.id;
        onJobComplete?.(updated);
      }
    } catch (err) {
      setError(err?.message || "Unable to cancel import.");
    } finally {
      setCancelling(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!job?.id || retrying) return;
    try {
      setRetrying(true);
      setError("");
      notifiedDoneRef.current = "";
      stalledPollsRef.current = 0;
      const updated = await api.post(`/voters/import/jobs/${job.id}/retry`, {});
      setJob(updated);
      onJobUpdated?.(updated);
      setPhase("tracking");
    } catch (err) {
      setError(err?.message || "Unable to retry failed batches.");
    } finally {
      setRetrying(false);
    }
  };

  const handleReset = () => {
    abortModeRef.current = null;
    setError("");
    setJob(null);
    setPhase("idle");
    setUploadStats({
      fileName: "",
      fileSize: 0,
      bytesRead: 0,
      uploadedRows: 0,
      uploadedBatches: 0,
      skippedLocal: 0,
    });
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (phase !== "idle") return;
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
    else if (e.type === "dragleave") setDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (phase !== "idle") return;
    startStreamingImport(e.dataTransfer.files?.[0]);
  };

  const downloadSample = () => {
    const csv = 'name,phone,status\n"Voter Full Name",0000000000,Verified\n';
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "voters_sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const uploadPct =
    uploadStats.fileSize > 0
      ? Math.min(100, Math.round((uploadStats.bytesRead / uploadStats.fileSize) * 100))
      : 0;
  const processingPct = Number(job?.progressPct || 0);
  const meta = STATUS_META[job?.status] || STATUS_META.queued;
  const finished = job && isTerminalStatus(job.status);
  const isStopped = job?.status === "stopped";
  const isCancelled = job?.status === "cancelled";

  return (
    <Modal
      open={isOpen}
      onClose={() => {
        if (phase === "uploading") return;
        onClose();
      }}
      title="Import voters from CSV"
      description={
        phase === "idle"
          ? "Large CSV files stream safely in 500-record background batches so the system stays fast."
          : uploadStats.fileName || job?.fileName || "Voter import progress"
      }
      size="md"
      footer={
        phase === "uploading" ? (
          <>
            <span className="text-[12px] text-[var(--sv-text-muted)] sm:mr-auto">
              You can stop or cancel safely at any time.
            </span>
            <Button
              variant="secondary"
              size="sm"
              loading={stopping}
              disabled={cancelling}
              onClick={handleStopImport}
            >
              <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Stop Import
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={cancelling}
              disabled={stopping}
              onClick={handleCancelImport}
            >
              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
              Cancel Import
            </Button>
          </>
        ) : phase === "tracking" ? (
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            {(finished || isStopped) && (
              <Button variant="ghost" size="sm" onClick={handleReset} className="sm:mr-auto">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Import another file
              </Button>
            )}
            {job?.canStop && (
              <Button
                variant="secondary"
                size="sm"
                loading={stopping}
                disabled={cancelling}
                onClick={handleStopImport}
              >
                <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Stop Import
              </Button>
            )}
            {job?.canResume && (
              <Button
                variant="primary"
                size="sm"
                loading={resuming}
                disabled={cancelling}
                onClick={handleResumeImport}
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Resume Import
              </Button>
            )}
            {job?.canCancel && (
              <Button
                variant="danger"
                size="sm"
                loading={cancelling}
                disabled={stopping || resuming}
                onClick={handleCancelImport}
              >
                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                Cancel Import
              </Button>
            )}
            {job?.canRetry && (
              <Button
                variant="secondary"
                size="sm"
                loading={retrying}
                onClick={handleRetryFailed}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Retry failed batches
              </Button>
            )}
            <Button variant={finished ? "primary" : "secondary"} size="sm" onClick={onClose}>
              {finished || isStopped ? "Done" : (
                <>
                  Run in background
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={downloadSample} className="sm:mr-auto">
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Sample CSV
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {phase === "idle" && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={(e) => startStreamingImport(e.target.files?.[0])}
            />

            <div
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileRef.current?.click();
                }
              }}
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileRef.current?.click()}
              className={`border-2 border-dashed rounded-[var(--sv-radius-lg)] p-8 flex flex-col items-center justify-center gap-2.5 cursor-pointer select-none transition-colors ${
                dragActive
                  ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30"
                  : "border-[var(--sv-border-strong)] bg-[var(--sv-surface-hover)] hover:border-indigo-400"
              }`}
            >
              <div className="w-11 h-11 rounded-[12px] bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shadow-sm">
                <Upload className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-[14px] font-semibold text-[var(--sv-text)]">
                Choose or drop CSV file
              </p>
              <p className="text-[12.5px] text-[var(--sv-text-muted)] text-center">
                UTF-8 CSV · name, phone, status · streamed in 500-row background batches
              </p>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoVerify}
                onChange={(e) => setAutoVerify(e.target.checked)}
                className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-indigo-600"
              />
              <span className="text-[13px] font-medium text-[var(--sv-text-secondary)]">
                Mark imported voters as Verified when status is omitted
              </span>
            </label>
          </>
        )}

        {phase === "uploading" && (
          <div className="space-y-4 rounded-[14px] border border-indigo-200/80 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/25 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[10px] bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--sv-text)] truncate">
                    {uploadStats.fileName}
                  </p>
                  <p className="text-[12px] text-[var(--sv-text-muted)]">
                    Streaming CSV in controlled 500-row batches…
                  </p>
                </div>
              </div>
              <span className="text-[13px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0">
                {uploadPct}%
              </span>
            </div>

            <progress
              max={100}
              value={uploadPct}
              aria-label="CSV upload progress"
              className="w-full h-2.5 overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-indigo-100 dark:[&::-webkit-progress-bar]:bg-indigo-950 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-indigo-600 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition-all [&::-moz-progress-bar]:bg-indigo-600 [&::-moz-progress-bar]:rounded-full"
            />

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-[10px] bg-[var(--sv-surface)] border border-[var(--sv-border)] p-2.5">
                <p className="text-[11px] font-medium text-[var(--sv-text-muted)]">Rows queued</p>
                <p className="text-[15px] font-bold text-[var(--sv-text)] tabular-nums">
                  {formatCount(uploadStats.uploadedRows)}
                </p>
              </div>
              <div className="rounded-[10px] bg-[var(--sv-surface)] border border-[var(--sv-border)] p-2.5">
                <p className="text-[11px] font-medium text-[var(--sv-text-muted)]">Batches sent</p>
                <p className="text-[15px] font-bold text-[var(--sv-text)] tabular-nums">
                  {formatCount(uploadStats.uploadedBatches)}
                </p>
              </div>
              <div className="rounded-[10px] bg-[var(--sv-surface)] border border-[var(--sv-border)] p-2.5">
                <p className="text-[11px] font-medium text-[var(--sv-text-muted)]">Skipped blank</p>
                <p className="text-[15px] font-bold text-[var(--sv-text)] tabular-nums">
                  {formatCount(uploadStats.skippedLocal)}
                </p>
              </div>
            </div>
          </div>
        )}

        {phase === "tracking" && job && (
          <div className="space-y-4">
            <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                      job.status === "completed"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : job.status === "completed_with_errors" || job.status === "stopped"
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                          : job.status === "failed" || job.status === "cancelled"
                            ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                            : "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    }`}
                  >
                    {job.status === "completed" ? (
                      <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                    ) : job.status === "stopped" ? (
                      <PauseCircle className="w-5 h-5" aria-hidden="true" />
                    ) : job.status === "cancelled" ? (
                      <Ban className="w-5 h-5" aria-hidden="true" />
                    ) : job.status === "completed_with_errors" ? (
                      <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                    ) : job.status === "failed" ? (
                      <XCircle className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[13.5px] font-semibold text-[var(--sv-text)] truncate inline-flex items-center gap-1.5">
                        <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--sv-text-muted)] shrink-0" aria-hidden="true" />
                        {job.fileName}
                      </p>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <p className="text-[12px] text-[var(--sv-text-muted)] tabular-nums mt-0.5">
                      Batches {formatCount(job.processedBatches)} of{" "}
                      {formatCount(job.totalBatches || job.receivedBatches)}
                      {job.cancelledBatches > 0
                        ? ` · ${formatCount(job.cancelledBatches)} cancelled`
                        : ""}
                      {job.totalExpected > 0
                        ? ` · ${formatCount(job.processedCount)} / ${formatCount(job.totalExpected)} processed`
                        : ""}
                    </p>
                  </div>
                </div>
                <span className="text-[14px] font-bold text-[var(--sv-text)] tabular-nums shrink-0">
                  {processingPct}%
                </span>
              </div>

              <progress
                max={100}
                value={processingPct}
                aria-label="Background import progress"
                className={`w-full h-2.5 overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--sv-surface)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition-all [&::-moz-progress-bar]:rounded-full ${
                  job.status === "completed"
                    ? "[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500"
                    : job.status === "completed_with_errors" || job.status === "stopped"
                      ? "[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500"
                      : job.status === "failed" || job.status === "cancelled"
                        ? "[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500"
                        : "[&::-webkit-progress-value]:bg-indigo-600 [&::-moz-progress-bar]:bg-indigo-600"
                }`}
              />
            </div>

            {isStopped && (
              <div className="rounded-[10px] border border-amber-200 dark:border-amber-900 bg-amber-50/75 dark:bg-amber-950/30 px-3.5 py-2.5 text-[12.5px] text-amber-800 dark:text-amber-200 space-y-0.5">
                <p className="font-semibold">
                  {job.isStopping
                    ? "Stopping safely after the current batch finishes…"
                    : `Import stopped${job.stoppedBy ? ` by ${job.stoppedBy}` : ""}${job.stoppedAt ? ` · ${formatTimestamp(job.stoppedAt)}` : ""}`}
                </p>
                <p className="text-[12px] opacity-90">
                  All {formatCount(Number(job.insertedCount || 0) + Number(job.updatedCount || 0))} imported or updated voter records are preserved. You can resume remaining batches without duplicates, or permanently cancel this import.
                </p>
              </div>
            )}

            {isCancelled && (
              <div className="rounded-[10px] border border-red-200 dark:border-red-900 bg-red-50/75 dark:bg-red-950/30 px-3.5 py-2.5 text-[12.5px] text-red-800 dark:text-red-200 space-y-0.5">
                <p className="font-semibold">
                  {job.isCancelling
                    ? "Cancelling safely after the current batch settles…"
                    : `Import permanently cancelled${job.cancelledBy ? ` by ${job.cancelledBy}` : ""}${job.cancelledAt ? ` · ${formatTimestamp(job.cancelledAt)}` : ""}`}
                </p>
                <p className="text-[12px] opacity-90">
                  {formatCount(Number(job.insertedCount || 0) + Number(job.updatedCount || 0))} already imported/updated voter records were kept safely. Remaining batches have been cancelled and will not run automatically.
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-[10px] border border-emerald-200/80 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/25 p-2.5 text-center">
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Added</p>
                <p className="text-[15px] font-bold text-emerald-800 dark:text-emerald-200 tabular-nums">
                  {formatCount(job.insertedCount)}
                </p>
              </div>
              <div className="rounded-[10px] border border-indigo-200/80 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/25 p-2.5 text-center">
                <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">Updated</p>
                <p className="text-[15px] font-bold text-indigo-800 dark:text-indigo-200 tabular-nums">
                  {formatCount(job.updatedCount)}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-2.5 text-center">
                <p className="text-[11px] font-medium text-[var(--sv-text-muted)]">Duplicates</p>
                <p className="text-[15px] font-bold text-[var(--sv-text)] tabular-nums">
                  {formatCount(job.duplicateCount)}
                </p>
              </div>
              <div className="rounded-[10px] border border-amber-200/80 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/25 p-2.5 text-center">
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">Skipped</p>
                <p className="text-[15px] font-bold text-amber-800 dark:text-amber-200 tabular-nums">
                  {formatCount(job.skippedCount)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-[10px] border border-red-200/80 dark:border-red-900 bg-red-50/70 dark:bg-red-950/25 p-2.5 text-center">
                <p className="text-[11px] font-medium text-red-700 dark:text-red-300">Errors</p>
                <p className="text-[15px] font-bold text-red-800 dark:text-red-200 tabular-nums">
                  {formatCount(job.errorCount)}
                </p>
              </div>
            </div>

            {job.lastError && job.status === "failed" && (
              <div className="rounded-[10px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--sv-danger-text)]">
                {job.lastError}
              </div>
            )}

            {Array.isArray(job.errorsPreview) && job.errorsPreview.length > 0 && (
              <div className="rounded-[12px] border border-[var(--sv-border)] overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--sv-text)]">
                    Issues preview
                  </span>
                  <span className="text-[11.5px] text-[var(--sv-text-muted)] tabular-nums">
                    Showing {job.errorsPreview.length}
                    {job.skippedCount + job.errorCount > job.errorsPreview.length
                      ? ` of ${formatCount(job.skippedCount + job.errorCount)}`
                      : ""}
                  </span>
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-[var(--sv-border)]">
                  {job.errorsPreview.map((item, idx) => (
                    <div
                      key={`${item.batch || 0}-${item.row || idx}-${idx}`}
                      className="px-3.5 py-2 text-[12px] flex items-center justify-between gap-3"
                    >
                      <span className="text-[var(--sv-text-muted)] tabular-nums shrink-0">
                        {item.batch ? `Batch ${item.batch}` : "Import"}
                        {item.row ? ` · Row ${item.row}` : ""}
                      </span>
                      <span className="text-[var(--sv-text-secondary)] truncate flex-1">
                        {item.message || "Invalid row"}
                      </span>
                      {item.phone && (
                        <span className="font-mono text-[11px] text-[var(--sv-text-muted)] shrink-0">
                          {item.phone}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!finished && !isStopped && (
              <p className="text-[12px] text-[var(--sv-text-muted)]">
                Processing runs safely in the background. You can stop or cancel this import here or from the Voters page at any time.
              </p>
            )}
          </div>
        )}

        <FieldError>{error}</FieldError>
      </div>
    </Modal>
  );
};

export default ImportCsvModal;
