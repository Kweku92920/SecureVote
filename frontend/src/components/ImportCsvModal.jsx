import React, { useRef, useState } from "react";
import { Upload, Download } from "lucide-react";
import { Button, FieldError, Modal } from "./ui";

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur.trim());
  return out.map((cell) => cell.replace(/^"|"$/g, ""));
}

function parseVotersFromCsv(text, defaultStatus) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];

  const headerCells = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  let nameIdx = headerCells.findIndex((h) => /^(name|full_?name|voter)$/i.test(h.trim()) || h === "fullname");
  let phoneIdx = headerCells.findIndex((h) => /^(phone|mobile|tel|telephone)$/i.test(h.trim()));
  let statusIdx = headerCells.findIndex((h) => /^status$/i.test(h.trim()));

  const rowsStart = nameIdx >= 0 && phoneIdx >= 0 ? 1 : 0;
  if (nameIdx < 0) nameIdx = 0;
  if (phoneIdx < 0) phoneIdx = 1;

  const out = [];
  for (let i = rowsStart; i < lines.length; i += 1) {
    const parts = splitCsvLine(lines[i]);
    const rawName = (parts[nameIdx] || "").trim();
    const rawPhone = (parts[phoneIdx] || "").trim();
    const rawStatus = statusIdx >= 0 ? (parts[statusIdx] || "").trim() : "";
    if (!rawName || !rawPhone) continue;
    let status = defaultStatus ? "Verified" : "Pending";
    if (rawStatus.toLowerCase() === "verified" || rawStatus.toLowerCase() === "pending") {
      status = rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase();
    }
    out.push({ name: rawName, phone: rawPhone.replace(/\s+/g, ""), status });
  }
  return out;
}

const ImportCsvModal = ({ isOpen, onClose, onImport }) => {
  const [autoVerify, setAutoVerify] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  const ingestText = async (text) => {
    setError("");
    setBusy(true);
    try {
      const voters = parseVotersFromCsv(text, autoVerify);
      if (!voters.length) {
        setError("No valid rows found. Include columns: name, phone.");
        return;
      }
      await onImport(voters);
      onClose();
    } catch (e) {
      setError(e?.message || "Could not parse file.");
    } finally {
      setBusy(false);
    }
  };

  const ingestFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => ingestText(String(reader.result || ""));
    reader.onerror = () => setError("Could not read file.");
    reader.readAsText(file, "UTF-8");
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
    ingestFile(e.dataTransfer.files?.[0]);
  };

  const downloadSample = () => {
    const csv = 'name,phone,status\n"Jane Doe",0244123456,Verified\n"Kwame Ampadu",0599111222,Pending\n';
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "voters_sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Import voters from CSV"
      description="Upload a comma-separated file with name and phone columns (optional: status)."
      size="sm"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={downloadSample} className="sm:mr-auto">
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Sample CSV
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          onChange={(e) => ingestFile(e.target.files?.[0])}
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
          className={`border border-dashed rounded-[var(--sv-radius-lg)] p-8 flex flex-col items-center justify-center gap-2.5 cursor-pointer select-none transition-colors ${
            dragActive
              ? "border-[var(--sv-accent)] bg-[var(--sv-accent-soft)]"
              : "border-[var(--sv-border-strong)] bg-[var(--sv-surface-hover)] hover:border-[var(--sv-text-muted)]"
          }`}
        >
          <div className="w-10 h-10 rounded-[var(--sv-radius-md)] bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text-secondary)] flex items-center justify-center">
            <Upload className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-[14px] font-medium text-[var(--sv-text)]">
            {busy ? "Importing records..." : "Choose or drop CSV file"}
          </p>
          <p className="text-[12.5px] text-[var(--sv-text-muted)]">
            UTF-8 CSV · name, phone, status
          </p>
        </div>

        <label className="flex items-center gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoVerify}
            onChange={(e) => setAutoVerify(e.target.checked)}
            className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)]"
          />
          <span className="text-[13px] font-medium text-[var(--sv-text-secondary)]">
            Mark imported voters as Verified when status is omitted
          </span>
        </label>

        <FieldError>{error}</FieldError>
      </div>
    </Modal>
  );
};

export default ImportCsvModal;
