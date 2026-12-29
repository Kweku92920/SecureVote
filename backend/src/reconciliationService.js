/**
 * Formal Election Reconciliation Report service.
 * Builds auditable snapshots from live election, voter, vote, and rejected-submission records.
 */

import { hydrateElectionsWithCandidates } from "./candidateService.js";

const MAX_ANOMALY_ITEMS = 50;

const maskRef = (id) => {
  const s = String(id || "").trim();
  if (!s) return "unknown";
  return s.length > 6 ? `...${s.slice(-6)}` : s;
};

const classifyRejectionReason = ({ status, confirmationStatus, message = "" } = {}) => {
  const lower = String(message || "").toLowerCase();
  if (confirmationStatus === "already_submitted" || status === 409) {
    return "duplicate_already_submitted";
  }
  if (lower.includes("incomplete")) return "incomplete_ballot";
  if (lower.includes("duplicate vote for position")) return "duplicate_position_in_ballot";
  if (lower.includes("not valid") || lower.includes("no longer valid") || lower.includes("revoked")) {
    return "revoked_access";
  }
  if (lower.includes("only verified")) return "unverified_voter";
  if (lower.includes("not active")) return "inactive_election";
  if (lower.includes("candidate")) return "invalid_candidate";
  if (lower.includes("position")) return "invalid_position";
  return "invalid_submission";
};

export const REJECTION_REASON_LABELS = {
  duplicate_already_submitted: "Duplicate / already submitted",
  incomplete_ballot: "Incomplete ballot",
  duplicate_position_in_ballot: "Duplicate position entry",
  revoked_access: "Revoked or invalid access code",
  unverified_voter: "Unverified voter",
  inactive_election: "Election inactive or closed",
  invalid_candidate: "Invalid candidate selection",
  invalid_position: "Invalid position selection",
  invalid_submission: "Other rejected submission",
};

/**
 * Best-effort async recorder for rejected ballot/vote submissions.
 * Never stores secret codes or full PII — only masked voter references and rejection category.
 */
export const recordSubmissionRejection = (
  prisma,
  {
    voterId = null,
    electionIds = [],
    status = 400,
    confirmationStatus = "failed_retryable",
    message = "",
    source = "ballot_submit",
  } = {}
) => {
  if (!prisma?.submissionEvent?.create) return Promise.resolve(null);
  const cleanElectionIds = Array.isArray(electionIds)
    ? [...new Set(electionIds.map((id) => String(id || "").trim()).filter(Boolean))]
    : [];
  const reason = classifyRejectionReason({ status, confirmationStatus, message });

  return prisma.submissionEvent
    .create({
      data: {
        outcome: "rejected",
        source: String(source || "ballot_submit").slice(0, 40),
        reason,
        httpStatus: Number(status) || 400,
        voterRef: voterId ? maskRef(voterId) : null,
        electionIds: cleanElectionIds,
        summary: String(message || "Rejected submission").slice(0, 220),
        createdAt: new Date(),
      },
    })
    .catch(() => null);
};

export const buildReconciliationSnapshot = async (
  prisma,
  electionId,
  { generatedBy = null, trigger = "manual_regeneration" } = {}
) => {
  const election = await prisma.election.findUnique({ where: { id: electionId } });
  if (!election) {
    const err = new Error("Election not found.");
    err.status = 404;
    throw err;
  }

  const [hydratedElection] = await hydrateElectionsWithCandidates(prisma, [election]);
  const [declaredPositions, voters, votes, rejectionEvents] = await Promise.all([
    prisma.position.findMany({
      where: { electionId: election.id },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
    prisma.voter.findMany({
      select: {
        id: true,
        status: true,
        accessRevoked: true,
        hasVoted: true,
      },
    }),
    prisma.vote.findMany({
      where: { electionId: election.id },
      select: {
        id: true,
        voterId: true,
        candidateId: true,
        candidateName: true,
        position: true,
        createdAt: true,
      },
    }),
    prisma.submissionEvent?.findMany
      ? prisma.submissionEvent.findMany({
          where: { outcome: "rejected" },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);

  const candidates = Array.isArray(hydratedElection.candidates) ? hydratedElection.candidates : [];
  const candidateById = new Map(candidates.map((c) => [c.id, c]));

  // Build ordered position roster matching how ballots group candidates.
  const candidatesByPosition = new Map();
  for (const candidate of candidates) {
    const title = String(candidate.position || election.title).trim();
    if (!candidatesByPosition.has(title)) candidatesByPosition.set(title, []);
    candidatesByPosition.get(title).push(candidate);
  }

  const orderedPositionTitles = [];
  const seenTitles = new Set();
  for (const pos of declaredPositions) {
    const rawTitle = String(pos.title || "").trim();
    if (!rawTitle) continue;
    const matched = Array.from(candidatesByPosition.keys()).find(
      (k) => k.toLowerCase() === rawTitle.toLowerCase()
    );
    const canonical = matched || rawTitle;
    if (!seenTitles.has(canonical.toLowerCase())) {
      seenTitles.add(canonical.toLowerCase());
      orderedPositionTitles.push(canonical);
    }
  }
  for (const title of candidatesByPosition.keys()) {
    if (!seenTitles.has(title.toLowerCase())) {
      seenTitles.add(title.toLowerCase());
      orderedPositionTitles.push(title);
    }
  }

  const positionLookup = new Map(
    orderedPositionTitles.map((title) => [title.toLowerCase(), title])
  );
  const expectedPositionsCount = orderedPositionTitles.length;

  // Voter indexes
  const voterById = new Map(voters.map((v) => [v.id, v]));
  const totalRegisteredVoters = voters.length;
  const totalVerifiedVoters = voters.filter((v) => v.status === "Verified").length;

  // Track vote validity, duplicates, orphans, and per-voter completeness.
  const anomalyItems = [];
  const pushAnomaly = (type, detail, voterId = null, position = null) => {
    if (anomalyItems.length < MAX_ANOMALY_ITEMS) {
      anomalyItems.push({
        type,
        voterRef: voterId ? maskRef(voterId) : null,
        position: position || null,
        detail,
      });
    }
  };

  const participatingVoterIds = new Set();
  const voterPositionSet = new Map(); // voterId -> Set<canonicalPosition>
  const seenVoterPosition = new Set();
  let duplicateVoteRecordsCount = 0;
  let invalidCandidateRecordsCount = 0;
  let orphanVoterVotesCount = 0;

  const perPositionCounts = new Map();
  for (const title of orderedPositionTitles) {
    const posCandidates = candidatesByPosition.get(title) || [];
    perPositionCounts.set(title, {
      position: title,
      expectedCandidates: posCandidates.length,
      votesCounted: 0,
      validVotes: 0,
      invalidVotes: 0,
      candidates: new Map(
        posCandidates.map((c) => [
          c.id,
          { id: c.id, name: c.name, party: c.party || "Independent", votes: 0 },
        ])
      ),
    });
  }

  for (const vote of votes) {
    const vId = String(vote.voterId || "").trim();
    const rawPos = String(vote.position || election.title).trim();
    const canonicalPos = positionLookup.get(rawPos.toLowerCase()) || rawPos;

    if (vId) participatingVoterIds.add(vId);

    const isOrphan = !vId || !voterById.has(vId);
    if (isOrphan) {
      orphanVoterVotesCount += 1;
      pushAnomaly("orphan_voter", "Vote record is linked to a voter that no longer exists in the registry.", vId, canonicalPos);
    }

    const dupKey = `${vId}:${canonicalPos.toLowerCase()}`;
    const isDuplicate = vId && seenVoterPosition.has(dupKey);
    if (isDuplicate) {
      duplicateVoteRecordsCount += 1;
      pushAnomaly("duplicate_vote", `Duplicate vote record detected for position "${canonicalPos}".`, vId, canonicalPos);
    } else if (vId) {
      seenVoterPosition.add(dupKey);
    }

    if (!perPositionCounts.has(canonicalPos)) {
      perPositionCounts.set(canonicalPos, {
        position: canonicalPos,
        expectedCandidates: 0,
        votesCounted: 0,
        validVotes: 0,
        invalidVotes: 0,
        candidates: new Map(),
      });
    }
    const posBucket = perPositionCounts.get(canonicalPos);
    posBucket.votesCounted += 1;

    const candidate = candidateById.get(vote.candidateId);
    const candidateMatchesPos =
      Boolean(candidate) &&
      String(candidate.position || election.title).trim().toLowerCase() === canonicalPos.toLowerCase();

    if (!candidate || !candidateMatchesPos || !positionLookup.has(canonicalPos.toLowerCase())) {
      invalidCandidateRecordsCount += 1;
      posBucket.invalidVotes += 1;
      pushAnomaly(
        "invalid_candidate",
        `Vote references an unrecognized candidate or position (${vote.candidateName || maskRef(vote.candidateId)}).`,
        vId,
        canonicalPos
      );
    } else if (!isOrphan && !isDuplicate) {
      posBucket.validVotes += 1;
      const candEntry = posBucket.candidates.get(candidate.id);
      if (candEntry) candEntry.votes += 1;
      if (!voterPositionSet.has(vId)) voterPositionSet.set(vId, new Set());
      voterPositionSet.get(vId).add(canonicalPos.toLowerCase());
    } else {
      posBucket.invalidVotes += 1;
    }
  }

  // Evaluate accepted vs incomplete ballots per participating voter.
  let totalAcceptedBallots = 0;
  let incompleteBallotsCount = 0;
  for (const vId of participatingVoterIds) {
    const validPosCount = voterPositionSet.get(vId)?.size || 0;
    if (expectedPositionsCount > 0 && validPosCount === expectedPositionsCount) {
      totalAcceptedBallots += 1;
    } else if (expectedPositionsCount === 0 && validPosCount > 0) {
      totalAcceptedBallots += 1;
    } else {
      incompleteBallotsCount += 1;
      pushAnomaly(
        "incomplete_ballot",
        `Voter recorded ${validPosCount} of ${expectedPositionsCount} expected valid position vote(s).`,
        vId,
        null
      );
    }
  }

  const totalVotersParticipated = participatingVoterIds.size;
  const revokedWithoutVoteCount = voters.filter(
    (v) => v.status === "Verified" && v.accessRevoked && !participatingVoterIds.has(v.id)
  ).length;
  const totalEligibleVoters = voters.filter(
    (v) => v.status === "Verified" && (!v.accessRevoked || participatingVoterIds.has(v.id))
  ).length;
  const turnoutPct =
    totalEligibleVoters > 0
      ? Number(((totalVotersParticipated / totalEligibleVoters) * 100).toFixed(1))
      : 0;

  // Match rejected submissions belonging to this election or occurring during its window.
  const windowStartMs = election.startTime
    ? new Date(election.startTime).getTime()
    : election.createdAt
      ? new Date(election.createdAt).getTime()
      : 0;
  const windowEndMs = Date.now() + 60_000;

  const matchingRejections = rejectionEvents.filter((evt) => {
    const ids = Array.isArray(evt.electionIds) ? evt.electionIds : [];
    if (ids.includes(election.id)) return true;
    if (ids.length === 0 && evt.createdAt) {
      const ts = new Date(evt.createdAt).getTime();
      return ts >= windowStartMs && ts <= windowEndMs;
    }
    return false;
  });

  const rejectedCountByReason = {};
  for (const evt of matchingRejections) {
    const reason = evt.reason || "invalid_submission";
    rejectedCountByReason[reason] = (rejectedCountByReason[reason] || 0) + 1;
  }
  const rejectedBreakdown = Object.entries(rejectedCountByReason)
    .map(([reason, count]) => ({
      reason,
      label: REJECTION_REASON_LABELS[reason] || "Other rejected submission",
      count,
    }))
    .sort((a, b) => b.count - a.count);
  const totalRejectedSubmissions = matchingRejections.length;

  // Finalize position breakdown array.
  const positions = Array.from(perPositionCounts.values()).map((entry) => {
    const candidateRows = Array.from(entry.candidates.values())
      .map((c) => ({
        ...c,
        sharePct: entry.validVotes > 0 ? Number(((c.votes / entry.validVotes) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));

    return {
      position: entry.position,
      expectedCandidates: entry.expectedCandidates,
      votesCounted: entry.votesCounted,
      validVotes: entry.validVotes,
      invalidVotes: entry.invalidVotes,
      candidates: candidateRows,
    };
  });

  const totalInvalidOrIncomplete =
    incompleteBallotsCount +
    duplicateVoteRecordsCount +
    invalidCandidateRecordsCount +
    orphanVoterVotesCount;

  const allPositionsMatchAccepted =
    positions.length === 0 ||
    positions.every(
      (p) => p.invalidVotes === 0 && p.votesCounted === totalAcceptedBallots
    );
  const participationMatchesAccepted = totalVotersParticipated === totalAcceptedBallots;
  const participationWithinEligible = totalVotersParticipated <= totalEligibleVoters;
  const expectedVoteRecords = totalAcceptedBallots * expectedPositionsCount;
  const voteRecordsMatch = votes.length === expectedVoteRecords;

  const reconciliationChecks = [
    {
      label: "Participation equals accepted ballots",
      passed: participationMatchesAccepted,
      expected: totalAcceptedBallots,
      actual: totalVotersParticipated,
      detail: participationMatchesAccepted
        ? "Every participating voter has exactly one complete accepted ballot."
        : `${Math.abs(totalVotersParticipated - totalAcceptedBallots)} participating voter(s) do not match complete accepted ballots.`,
    },
    {
      label: "Participation within eligible voters",
      passed: participationWithinEligible,
      expected: `<= ${totalEligibleVoters}`,
      actual: totalVotersParticipated,
      detail: participationWithinEligible
        ? "Total participating voters does not exceed the eligible voter roll."
        : "More voters participated than are currently marked eligible.",
    },
    {
      label: "Zero duplicate vote records",
      passed: duplicateVoteRecordsCount === 0,
      expected: 0,
      actual: duplicateVoteRecordsCount,
      detail:
        duplicateVoteRecordsCount === 0
          ? "No duplicate (voter, position) vote records detected."
          : `${duplicateVoteRecordsCount} duplicate vote record(s) found.`,
    },
    {
      label: "Zero incomplete ballots",
      passed: incompleteBallotsCount === 0,
      expected: 0,
      actual: incompleteBallotsCount,
      detail:
        incompleteBallotsCount === 0
          ? "No partially completed ballots found for this election."
          : `${incompleteBallotsCount} voter(s) have incomplete ballot entries.`,
    },
    {
      label: "Zero invalid or orphan vote records",
      passed: invalidCandidateRecordsCount === 0 && orphanVoterVotesCount === 0,
      expected: 0,
      actual: invalidCandidateRecordsCount + orphanVoterVotesCount,
      detail:
        invalidCandidateRecordsCount === 0 && orphanVoterVotesCount === 0
          ? "Every recorded vote maps to a valid candidate and registered voter."
          : `${invalidCandidateRecordsCount} invalid candidate/position and ${orphanVoterVotesCount} orphan voter record(s) found.`,
    },
    {
      label: "Position totals match accepted ballots",
      passed: allPositionsMatchAccepted && voteRecordsMatch,
      expected: expectedVoteRecords,
      actual: votes.length,
      detail:
        allPositionsMatchAccepted && voteRecordsMatch
          ? "Vote counts across all positions reconcile exactly with accepted ballots."
          : "One or more position vote totals do not equal the total accepted ballots.",
    },
  ];

  const hasDiscrepancy = reconciliationChecks.some((check) => !check.passed);
  const reconciliationStatus = hasDiscrepancy
    ? "DISCREPANCY"
    : votes.length === 0
      ? "NO_VOTES"
      : "BALANCED";

  const generatedAt = new Date();
  return {
    electionId: election.id,
    electionTitle: election.title,
    electionDescription: election.description || "",
    electionStatus: election.status,
    electionStartTime: election.startTime || null,
    electionEndTime: election.endTime || generatedAt.toISOString(),
    trigger,
    generatedAt,
    generatedBy: generatedBy
      ? {
          id: generatedBy.id || null,
          name: generatedBy.name || generatedBy.username || "Super Admin",
          username: generatedBy.username || "",
          role: generatedBy.roleType || "Super Admin",
        }
      : { id: null, name: "System", username: "system", role: "System" },
    reconciliationStatus,
    totals: {
      totalRegisteredVoters,
      totalVerifiedVoters,
      totalEligibleVoters,
      totalVotersParticipated,
      totalAcceptedBallots,
      totalRejectedSubmissions,
      totalVoteRecords: votes.length,
      expectedVoteRecords,
      expectedPositionsCount,
      revokedWithoutVoteCount,
      turnoutPct,
    },
    rejectedBreakdown,
    positions,
    anomalies: {
      incompleteBallotsCount,
      duplicateVoteRecordsCount,
      invalidCandidateRecordsCount,
      orphanVoterVotesCount,
      revokedWithoutVoteCount,
      totalInvalidOrIncomplete,
      items: anomalyItems,
    },
    reconciliationChecks,
  };
};

export const generateAndSaveReconciliationReport = async (
  prisma,
  electionId,
  options = {}
) => {
  const snapshot = await buildReconciliationSnapshot(prisma, electionId, options);
  return prisma.reconciliationReport.create({ data: snapshot });
};
