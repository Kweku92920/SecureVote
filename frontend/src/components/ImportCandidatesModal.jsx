import React, { useEffect, useRef, useState } from "react";
import { Upload, Download, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button, FieldError, Label, Modal, Select } from "./ui";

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
  return out.map((cell) => cell.replace(/^"|"$/g, "").trim());
}

function isSafePhotoUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return true;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function parseCandidatesFromCsv(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { valid: [], invalidCount: 0 };

  const headerCells = splitCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  let nameIdx = headerCells.findIndex((h) =>
    /^(name|full[_\s-]?name|candidate|candidate[_\s-]?name)$/i.test(h)
  );
  let positionIdx = headerCells.findIndex((h) =>
    /^(position|role|office|seat|post)$/i.test(h)
  );
  let partyIdx = headerCells.findIndex((h) =>
    /^(party|affiliation|group|coalition|ticket)$/i.test(h)
  );
  let photoIdx = headerCells.findIndex((h) =>
    /^(photo|photourl|photo[_\s-]?url|image|imageurl|image[_\s-]?url|portrait|avatar)$/i.test(h)
  );

  const hasHeader = nameIdx >= 0 || positionIdx >= 0;
  const rowsStart = hasHeader ? 1 : 0;
  if (nameIdx < 0) nameIdx = 0;
  if (positionIdx < 0) positionIdx = 1;
  if (partyIdx < 0 && !hasHeader) partyIdx = 2;
  if (photoIdx < 0 && !hasHeader) photoIdx = 3;

  const valid = [];
  let invalidCount = 0;

  for (let i = rowsStart; i < lines.length; i += 1) {
    const parts = splitCsvLine(lines[i]);
    const name = (parts[nameIdx] || "").trim();
    const position = (parts[positionIdx] || "").trim();
    const party = partyIdx >= 0 ? (parts[partyIdx] || "").trim() || "Independent" : "Independent";
    const photoUrl = photoIdx >= 0 ? (parts[photoIdx] || "").trim() : "";

    if (!name || !position || !isSafePhotoUrl(photoUrl)) {
      invalidCount += 1;
      continue;
    }

    valid.push({ name, position, party, photoUrl });
  }

  return { valid, invalidCount };
}

const ImportCandidatesModal = ({ isOpen, onClose, elections = [], defaultElectionId = "", onImport }) => {
  const [targetElectionId, setTargetElectionId] = useState(defaultElectionId);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [parsedRows, setParsedRows] = useState([]);
  const [invalidCount, setInvalidCount] = useState(0);
  const [fileName, setFileName] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setTargetElectionId(defaultElectionId || elections[0]?.id || "");
    setError("");
    setParsedRows([]);
    setInvalidCount(0);
    setFileName("");
  }, [isOpen, defaultElectionId, elections]);

  const handleClose = () => {
    if (busy) return;
    onClose?.();
  };

  const ingestFile = (file) => {
    if (!file) return;
    setError("");
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const { valid, invalidCount: badRows } = parseCandidatesFromCsv(String(reader.result || ""));
      setParsedRows(valid);
      setInvalidCount(badRows);
      if (!valid.length) {
        setError("No valid rows found. Include columns: name, position (optional: party, photoUrl).");
      }
    };
    reader.onerror = () => setError("Could not read the selected file.");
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

  const handleImportSubmit = async () => {
    setError("");
    if (!targetElectionId) {
      setError("Please select a target election.");
      return;
    }
    if (!parsedRows.length) {
      setError("Upload a CSV file containing at least one valid candidate row.");
      return;
    }
    if (parsedRows.length > 500) {
      setError("Maximum 500 candidates per import batch. Split your CSV into smaller files.");
      return;
    }

    try {
      setBusy(true);
      await onImport?.({
        electionId: targetElectionId,
        candidates: parsedRows,
        updateExisting,
      });
      onClose?.();
    } catch (err) {
      setError(err?.message || "Failed to import candidates.");
    } finally {
      setBusy(false);
    }
  };

  const downloadSample = () => {
    const csv = 'name,position,party,photoUrl\n"Candidate Full Name","Position Title","Independent",\n';
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "candidates_sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title="Import candidates from CSV"
      description="Upload multiple candidates at once with columns: name, position (optional: party, photoUrl)."
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={downloadSample} className="sm:mr-auto" disabled={busy}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Sample CSV
          </Button>
          <Button variant="secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={handleImportSubmit}
            loading={busy}
            disabled={!parsedRows.length || !targetElectionId}
          >
            Import {parsedRows.length > 0 ? `${parsedRows.length} candidate${parsedRows.length === 1 ? "" : "s"}` : "candidates"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-left">
        <div>
          <Label htmlFor="import-cand-election">Target election</Label>
          <Select
            id="import-cand-election"
            value={targetElectionId}
            onChange={(e) => setTargetElectionId(e.target.value)}
            disabled={busy}
          >
            {elections.map((election) => (
              <option key={election.id} value={election.id}>
                {election.title}
              </option>
            ))}
          </Select>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          onChange={(e) => {
            ingestFile(e.target.files?.[0]);
            e.target.value = "";
          }}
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
          className={`border border-dashed rounded-[var(--sv-radius-lg)] p-6 flex flex-col items-center justify-center gap-2 cursor-pointer select-none transition-colors ${
            dragActive
              ? "border-[var(--sv-accent)] bg-[var(--sv-accent-soft)]"
              : "border-[var(--sv-border-strong)] bg-[var(--sv-surface-hover)] hover:border-[var(--sv-text-muted)]"
          }`}
        >
          <div className="w-10 h-10 rounded-[var(--sv-radius-md)] bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text-secondary)] flex items-center justify-center">
            <Upload className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-[14px] font-medium text-[var(--sv-text)] text-center">
            {fileName || "Choose or drop candidate CSV file"}
          </p>
          <p className="text-[12.5px] text-[var(--sv-text-muted)] text-center">
            UTF-8 CSV · name, position, party, photoUrl (optional)
          </p>
        </div>

        {parsedRows.length > 0 && (
          <div className="rounded-[var(--sv-radius-md)] border border-[var(--sv-border)] overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                {parsedRows.length} valid candidate{parsedRows.length === 1 ? "" : "s"} ready
              </span>
              {invalidCount > 0 && (
                <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  {invalidCount} row{invalidCount === 1 ? "" : "s"} skipped (missing fields or invalid photo URL)
                </span>
              )}
            </div>
            <div className="max-h-48 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px] min-w-[400px]">
                <thead>
                  <tr className="border-b border-[var(--sv-border)] text-[var(--sv-text-muted)] bg-[var(--sv-surface)] sticky top-0">
                    <th className="py-1.5 px-3 font-medium">Name</th>
                    <th className="py-1.5 px-3 font-medium">Position</th>
                    <th className="py-1.5 px-3 font-medium">Party</th>
                    <th className="py-1.5 px-3 font-medium">Photo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sv-border)]">
                  {parsedRows.slice(0, 50).map((row, idx) => (
                    <tr key={`${row.name}-${row.position}-${idx}`}>
                      <td className="py-1.5 px-3 font-medium text-[var(--sv-text)] truncate max-w-[140px]">
                        {row.name}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--sv-text-secondary)] truncate max-w-[120px]">
                        {row.position}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--sv-text-secondary)] truncate max-w-[110px]">
                        {row.party}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--sv-text-muted)]">
                        {row.photoUrl ? "Included" : "Initials"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsedRows.length > 50 && (
                <p className="px-3 py-2 text-[11.5px] text-[var(--sv-text-muted)] border-t border-[var(--sv-border)]">
                  Showing first 50 of {parsedRows.length} rows. All valid rows will be imported.
                </p>
              )}
            </div>
          </div>
        )}

        <label className="flex items-center gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={updateExisting}
            onChange={(e) => setUpdateExisting(e.target.checked)}
            disabled={busy}
            className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)]"
          />
          <span className="text-[13px] font-medium text-[var(--sv-text-secondary)]">
            Update existing candidates with the same name &amp; position
          </span>
        </label>

        <FieldError>{error}</FieldError>
      </div>
    </Modal>
  );
};

export default ImportCandidatesModal;
