/**
 * Election transparency & tamper-evident audit trail helpers.
 * - Audit log entries are linked with a deterministic SHA-256 hash chain
 *   so edits, deletions, or reordering of chained entries can be detected.
 * - Results receipts compute a canonical SHA-256 fingerprint over sorted
 *   per-position candidate vote totals without exposing voter identities.
 */

import { createHash, timingSafeEqual } from "node:crypto";

export const GENESIS_HASH = "GENESIS";

const toIsoString = (value) => {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.trim()) {
    const dt = new Date(value);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    return value;
  }
  return new Date(0).toISOString();
};

export const canonicalize = (value) => {
  if (value === null || value === undefined) return "null";
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`)
    .join(",")}}`;
};

const safeHexEquals = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
};

export const computeAuditEntryHash = ({
  seq,
  prevHash,
  event,
  details,
  createdAt,
  ipAddress = null,
  endpoint = null,
  method = null,
  reason = null,
}) => {
  const payload = {
    seq: Number(seq),
    prevHash: String(prevHash || GENESIS_HASH),
    event: String(event || ""),
    details: String(details || ""),
    createdAt: toIsoString(createdAt),
    ipAddress: ipAddress ?? null,
    endpoint: endpoint ?? null,
    method: method ?? null,
    reason: reason ?? null,
  };
  return createHash("sha256").update(canonicalize(payload), "utf8").digest("hex");
};

export const chainAuditBatch = (batch, tail = { seq: 0, hash: GENESIS_HASH }) => {
  let seq = Number(tail?.seq) || 0;
  let prevHash = tail?.hash || GENESIS_HASH;
  const now = new Date();

  const chained = batch.map((entry) => {
    seq += 1;
    const createdAt = entry?.createdAt instanceof Date ? entry.createdAt : now;
    const entryHash = computeAuditEntryHash({
      seq,
      prevHash,
      event: entry.event,
      details: entry.details,
      createdAt,
      ipAddress: entry.ipAddress ?? null,
      endpoint: entry.endpoint ?? null,
      method: entry.method ?? null,
      reason: entry.reason ?? null,
    });
    const record = {
      ...entry,
      createdAt,
      seq,
      prevHash,
      entryHash,
    };
    prevHash = entryHash;
    return record;
  });

  return {
    chained,
    tail: { seq, hash: prevHash },
  };
};

export const verifyAuditChain = async (prisma) => {
  const allRows = await prisma.auditLog.findMany({
    orderBy: [{ seq: "asc" }, { createdAt: "asc" }],
  });

  const legacyRows = [];
  const chainedRows = [];

  for (const row of allRows) {
    if (typeof row.seq === "number" && row.entryHash) {
      chainedRows.push(row);
    } else {
      legacyRows.push(row);
    }
  }

  chainedRows.sort((a, b) => a.seq - b.seq);

  if (chainedRows.length === 0) {
    return {
      valid: true,
      totalEntries: allRows.length,
      chainedEntries: 0,
      legacyUnchainedEntries: legacyRows.length,
      firstSeq: null,
      lastSeq: null,
      headHash: null,
      brokenAtSeq: null,
      brokenAtId: null,
      reason: null,
      verifiedAt: new Date().toISOString(),
    };
  }

  let expectedSeq = chainedRows[0].seq;
  let expectedPrevHash = chainedRows[0].prevHash || GENESIS_HASH;

  // If chain starts at seq 1, prevHash must be GENESIS.
  if (chainedRows[0].seq === 1 && expectedPrevHash !== GENESIS_HASH) {
    return {
      valid: false,
      totalEntries: allRows.length,
      chainedEntries: chainedRows.length,
      legacyUnchainedEntries: legacyRows.length,
      firstSeq: chainedRows[0].seq,
      lastSeq: chainedRows[chainedRows.length - 1].seq,
      headHash: chainedRows[chainedRows.length - 1].entryHash,
      brokenAtSeq: chainedRows[0].seq,
      brokenAtId: chainedRows[0].id,
      reason: "Genesis entry does not link to GENESIS.",
      verifiedAt: new Date().toISOString(),
    };
  }

  for (const row of chainedRows) {
    if (row.seq !== expectedSeq) {
      return {
        valid: false,
        totalEntries: allRows.length,
        chainedEntries: chainedRows.length,
        legacyUnchainedEntries: legacyRows.length,
        firstSeq: chainedRows[0].seq,
        lastSeq: chainedRows[chainedRows.length - 1].seq,
        headHash: chainedRows[chainedRows.length - 1].entryHash,
        brokenAtSeq: row.seq,
        brokenAtId: row.id,
        reason: `Sequence gap detected: expected #${expectedSeq}, found #${row.seq}.`,
        verifiedAt: new Date().toISOString(),
      };
    }

    if (!safeHexEquals(String(row.prevHash || ""), expectedPrevHash)) {
      return {
        valid: false,
        totalEntries: allRows.length,
        chainedEntries: chainedRows.length,
        legacyUnchainedEntries: legacyRows.length,
        firstSeq: chainedRows[0].seq,
        lastSeq: chainedRows[chainedRows.length - 1].seq,
        headHash: chainedRows[chainedRows.length - 1].entryHash,
        brokenAtSeq: row.seq,
        brokenAtId: row.id,
        reason: `Previous hash mismatch at entry #${row.seq}.`,
        verifiedAt: new Date().toISOString(),
      };
    }

    const recomputed = computeAuditEntryHash({
      seq: row.seq,
      prevHash: row.prevHash,
      event: row.event,
      details: row.details,
      createdAt: row.createdAt,
      ipAddress: row.ipAddress ?? null,
      endpoint: row.endpoint ?? null,
      method: row.method ?? null,
      reason: row.reason ?? null,
    });

    if (!safeHexEquals(recomputed, String(row.entryHash || ""))) {
      return {
        valid: false,
        totalEntries: allRows.length,
        chainedEntries: chainedRows.length,
        legacyUnchainedEntries: legacyRows.length,
        firstSeq: chainedRows[0].seq,
        lastSeq: chainedRows[chainedRows.length - 1].seq,
        headHash: chainedRows[chainedRows.length - 1].entryHash,
        brokenAtSeq: row.seq,
        brokenAtId: row.id,
        reason: `Entry #${row.seq} content does not match its recorded fingerprint.`,
        verifiedAt: new Date().toISOString(),
      };
    }

    expectedSeq += 1;
    expectedPrevHash = row.entryHash;
  }

  return {
    valid: true,
    totalEntries: allRows.length,
    chainedEntries: chainedRows.length,
    legacyUnchainedEntries: legacyRows.length,
    firstSeq: chainedRows[0].seq,
    lastSeq: chainedRows[chainedRows.length - 1].seq,
    headHash: chainedRows[chainedRows.length - 1].entryHash,
    brokenAtSeq: null,
    brokenAtId: null,
    reason: null,
    verifiedAt: new Date().toISOString(),
  };
};

export const buildResultsVerificationReceipt = (elections = []) => {
  const normalizedElections = [...elections]
    .map((election) => {
      const grouped = new Map();
      for (const candidate of Array.isArray(election.candidates) ? election.candidates : []) {
        const positionTitle = String(candidate.position || "General");
        if (!grouped.has(positionTitle)) grouped.set(positionTitle, []);
        grouped.get(positionTitle).push({
          candidateId: String(candidate.id || ""),
          name: String(candidate.name || ""),
          votes: Number(candidate.votes) || 0,
        });
      }

      const positions = [...grouped.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([position, candidates]) => {
          const sortedCandidates = [...candidates].sort((a, b) =>
            a.candidateId.localeCompare(b.candidateId)
          );
          const totalVotes = sortedCandidates.reduce((sum, c) => sum + c.votes, 0);
          return {
            position,
            totalVotes,
            candidates: sortedCandidates.map((c) => ({
              ...c,
              sharePct: totalVotes > 0 ? Number(((c.votes / totalVotes) * 100).toFixed(1)) : 0,
            })),
          };
        });

      const canonicalPayload = {
        electionId: String(election.id || ""),
        title: String(election.title || ""),
        status: String(election.status || ""),
        totalVotes: positions.reduce((sum, p) => sum + p.totalVotes, 0),
        positions,
      };
      const tallyHash = createHash("sha256")
        .update(canonicalize(canonicalPayload), "utf8")
        .digest("hex");

      return {
        ...canonicalPayload,
        tallyHash,
      };
    })
    .sort((a, b) => a.electionId.localeCompare(b.electionId));

  const overallHash = createHash("sha256")
    .update(
      canonicalize(
        normalizedElections.map((e) => ({ electionId: e.electionId, tallyHash: e.tallyHash }))
      ),
      "utf8"
    )
    .digest("hex");

  return {
    algorithm: "SHA-256",
    generatedAt: new Date().toISOString(),
    overallTallyHash: overallHash,
    elections: normalizedElections,
  };
};
