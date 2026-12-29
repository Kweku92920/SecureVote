/**
 * Post-election reconciliation report generator.
 * Produces an auditable, PII-free snapshot proving whether an election's
 * recorded results reconcile with voters, votes, and rejected submissions.
 */

import { hydrateElectionsWithCandidates } from "./candidateService.js";
import { buildResultsVerificationReceipt } from "./transparencyService.js";

const normalizeKey = (value) => String(value || "General").trim().toLowerCase();

export const recordRejectedSubmission = async (
  prisma,
  { electionIds = [], statusCode = 400, reason = "Submission rejected", endpoint = "/api/ballots/submit" } = {}
) => {
  if (!prisma?.submissionEvent) return;
  const targets =
    Array.isArray(electionIds) && electionIds.length > 0
      ? [...new Set(electionIds.filter((id) => typeof id === "string" && id.trim()))]
      : [null];
  const cleanReason = String(reason || "Submission rejected").slice(0, 160);
  const cleanCode = Number(statusCode) || 400;
  const cleanEndpoint = String(endpoint || "/api/ballots/submit").slice(0, 64);
  const now = new Date();

  try {
    await Promise.all(
      targets.map((electionId) =>
        prisma.submissionEvent.create({
          data: {
            electionId,
            outcome: "rejected",
            statusCode: cleanCode,
            reason: cleanReason,
            endpoint: cleanEndpoint,
            createdAt: now,
          },
        })
      )
    );
  } catch (err) {
    console.error("[submissionEvent:record]", err?.message || err);
  }
};

export const generateElectionReconciliationReport = async (
  prisma,
  electionId,
  { trigger = "auto_on_end", generatedBy = "system", flushAuditLogs = null } = {}
) => {
  if (typeof flushAuditLogs === "function") {
    await flushAuditLogs();
  }

  const rawElection = await prisma.election.findUnique({ where: { id: electionId } });
  if (!rawElection) {
    const err = new Error("Election not found.");
    err.status = 404;
    throw err;
  }

  const [
    [hydratedElection],
    declaredPositions,
    allVoters,
    electionVotes,
    rejectedEvents,
  ] = await Promise.all([
    hydrateElectionsWithCandidates(prisma, [rawElection]),
    prisma.position.findMany({
      where: { electionId },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
    prisma.voter.findMany({
      select: { id: true, status: true, hasVoted: true, accessRevoked: true },
    }),
    prisma.vote.findMany({
      where: { electionId },
      select: { voterId: true, candidateId: true, position: true, createdAt: true },
    }),
    prisma.submissionEvent
      ? prisma.submissionEvent.findMany({
          where: { electionId, outcome: "rejected" },
          select: { statusCode: true, reason: true, endpoint: true, createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  const candidates = Array.isArray(hydratedElection?.candidates) ? hydratedElection.candidates : [];
  const candidateById = new Map(candidates.map((c) => [c.id, c]));

  // Build canonical position roster from declared positions + candidate positions
  const positionTitleByKey = new Map();
  for (const pos of declaredPositions) {
    const title = String(pos.title || "").trim();
    if (title) positionTitleByKey.set(normalizeKey(title), title);
  }
  for (const cand of candidates) {
    const title = String(cand.position || rawElection.title || "General").trim();
    if (title && !positionTitleByKey.has(normalizeKey(title))) {
      positionTitleByKey.set(normalizeKey(title), title);
    }
  }
  const expectedPositionCount = positionTitleByKey.size;

  // Voter eligibility & participation metrics
  const voterById = new Map(allVoters.map((v) => [v.id, v]));
  const totalRegisteredVoters = allVoters.length;
  const totalVerifiedVoters = allVoters.filter((v) => v.status === "Verified").length;

  const votesByVoter = new Map();
  const votesByCandidate = new Map();
  const rawVotesByPositionKey = new Map();

  let invalidCandidateVotes = 0;
  let invalidPositionVotes = 0;
  let orphanedVoterVotes = 0;
  let duplicateVoterPositionRows = 0;
  const seenVoterPosition = new Set();

  for (const vote of electionVotes) {
    const voterId = vote.voterId ? String(vote.voterId) : "";
    const posKey = normalizeKey(vote.position);

    if (!voterId || !voterById.has(voterId)) {
      orphanedVoterVotes += 1;
    }
    if (!candidateById.has(vote.candidateId)) {
      invalidCandidateVotes += 1;
    }
    if (expectedPositionCount > 0 && !positionTitleByKey.has(posKey)) {
      invalidPositionVotes += 1;
    }

    const vpKey = `${voterId}::${posKey}`;
    if (voterId) {
      if (seenVoterPosition.has(vpKey)) {
        duplicateVoterPositionRows += 1;
      } else {
        seenVoterPosition.add(vpKey);
      }
      if (!votesByVoter.has(voterId)) votesByVoter.set(voterId, []);
      votesByVoter.get(voterId).push(vote);
    }

    votesByCandidate.set(vote.candidateId, (votesByCandidate.get(vote.candidateId) || 0) + 1);
    rawVotesByPositionKey.set(posKey, (rawVotesByPositionKey.get(posKey) || 0) + 1);
  }

  const totalVotersParticipated = votesByVoter.size;
  const totalEligibleVoters = allVoters.filter(
    (v) => v.status === "Verified" && (!v.accessRevoked || votesByVoter.has(v.id))
  ).length;

  // Classify each voter's ballot in this election as accepted (complete), incomplete, or extra/duplicate
  let totalAcceptedBallots = 0;
  let incompleteBallots = 0;
  let extraVoteBallots = 0;

  for (const voterVotes of votesByVoter.values()) {
    if (expectedPositionCount === 0) {
      incompleteBallots += 1;
    } else if (voterVotes.length === expectedPositionCount) {
      const hasAnomaly = voterVotes.some(
        (v) =>
          !candidateById.has(v.candidateId) ||
          !positionTitleByKey.has(normalizeKey(v.position))
      );
      if (hasAnomaly) {
        incompleteBallots += 1;
      } else {
        totalAcceptedBallots += 1;
      }
    } else if (voterVotes.length < expectedPositionCount) {
      incompleteBallots += 1;
    } else {
      extraVoteBallots += 1;
    }
  }

  const totalInvalidOrIncomplete =
    incompleteBallots +
    extraVoteBallots +
    duplicateVoterPositionRows +
    invalidCandidateVotes +
    invalidPositionVotes +
    orphanedVoterVotes;

  // Per-position vote counts & deterministic sharePct
  const enrichedElection = {
    ...hydratedElection,
    candidates: candidates.map((cand) => ({
      ...cand,
      votes: votesByCandidate.get(cand.id) || 0,
    })),
  };
  const receipt = buildResultsVerificationReceipt([enrichedElection]);
  const electionReceipt = receipt.elections[0] || {
    totalVotes: 0,
    positions: [],
    tallyHash: receipt.overallTallyHash,
  };

  // Rejected submissions summary (anonymous)
  const rejectionReasons = {};
  for (const ev of rejectedEvents) {
    const label = String(ev.reason || `HTTP ${ev.statusCode || 400}`);
    rejectionReasons[label] = (rejectionReasons[label] || 0) + 1;
  }
  const totalRejectedSubmissions = rejectedEvents.length;

  // Ensure sum of per-position candidate votes matches total raw Vote rows in DB
  const sumOfPositionVotes = electionReceipt.positions.reduce(
    (sum, p) => sum + (Number(p.totalVotes) || 0),
    0
  );
  const totalVoteRowsInDb = electionVotes.length;
  const voteCountMatchesDb = sumOfPositionVotes === totalVoteRowsInDb;
  const turnoutPct =
    totalEligibleVoters > 0
      ? Number(((totalVotersParticipated / totalEligibleVoters) * 100).toFixed(1))
      : 0;

  // Build explicit reconciliation issues list
  const reconciliationIssues = [];
  if (!voteCountMatchesDb) {
    reconciliationIssues.push(
      `Position vote sum (${sumOfPositionVotes}) does not match stored vote records (${totalVoteRowsInDb}).`
    );
  }
  if (incompleteBallots > 0) {
    reconciliationIssues.push(`${incompleteBallots} incomplete ballot record(s) found.`);
  }
  if (extraVoteBallots > 0 || duplicateVoterPositionRows > 0) {
    reconciliationIssues.push(
      `${extraVoteBallots + duplicateVoterPositionRows} duplicate or extra vote record(s) found.`
    );
  }
  if (invalidCandidateVotes > 0) {
    reconciliationIssues.push(`${invalidCandidateVotes} vote record(s) reference a missing candidate.`);
  }
  if (invalidPositionVotes > 0) {
    reconciliationIssues.push(`${invalidPositionVotes} vote record(s) reference an undeclared position.`);
  }
  if (orphanedVoterVotes > 0) {
    reconciliationIssues.push(`${orphanedVoterVotes} vote record(s) reference a missing voter.`);
  }
  if (totalAcceptedBallots !== totalVotersParticipated) {
    reconciliationIssues.push(
      `Accepted ballots (${totalAcceptedBallots}) do not equal participating voters (${totalVotersParticipated}).`
    );
  }

  const reconciliationStatus = reconciliationIssues.length === 0 ? "reconciled" : "discrepancy";
  const generatedAt = new Date().toISOString();

  const reportPayload = {
    electionId: rawElection.id,
    electionTitle: rawElection.title,
    electionStatus: rawElection.status,
    generatedAt,
    generatedBy,
    trigger,
    expectedPositions: expectedPositionCount,
    totalRegisteredVoters,
    totalVerifiedVoters,
    totalEligibleVoters,
    totalVotersParticipated,
    turnoutPct,
    totalAcceptedBallots,
    totalRejectedSubmissions,
    rejectionReasons,
    totalVoteRowsInDb,
    sumOfPositionVotes,
    votesByPosition: electionReceipt.positions,
    invalidOrIncompleteRecords: {
      total: totalInvalidOrIncomplete,
      incompleteBallots,
      extraVoteBallots,
      duplicateVoterPositionRows,
      invalidCandidateVotes,
      invalidPositionVotes,
      orphanedVoterVotes,
    },
    reconciliationStatus,
    reconciliationIssues,
  };

  if (prisma.electionReport) {
    await prisma.electionReport.upsert({
      where: { electionId: rawElection.id },
      update: {
        electionTitle: rawElection.title,
        reconciliationStatus,
        tallyHash: null,
        generatedAt: new Date(generatedAt),
        generatedBy,
        trigger,
        report: reportPayload,
      },
      create: {
        electionId: rawElection.id,
        electionTitle: rawElection.title,
        reconciliationStatus,
        tallyHash: null,
        generatedAt: new Date(generatedAt),
        generatedBy,
        trigger,
        report: reportPayload,
      },
    });
  }

  return reportPayload;
};
