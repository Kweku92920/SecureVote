/**
 * Full-ballot submission: exactly one vote per active ElectionID + candidate position.
 */

import { timingSafeEqual } from "node:crypto";
import { cached } from "./cacheService.js";
import { hydrateElectionsWithCandidates } from "./candidateService.js";
import { isElectionPastEndTime, toTimestamp } from "./electionLifecycleService.js";

const safeCodeEqual = (stored, provided) => {
  const a = typeof stored === "string" ? stored.trim().toUpperCase() : "";
  const b = typeof provided === "string" ? provided.trim().toUpperCase() : "";
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
};

const ACTIVE_STATUS = "active";

export const getActivePositions = async (prisma, { now = new Date() } = {}) => {
  const cachedPositions = await cached("positions:active", async () => {
    const elections = await prisma.election.findMany({
      where: { status: ACTIVE_STATUS },
      orderBy: { createdAt: "asc" },
    });
    if (!elections.length) return [];

    const electionIds = elections.map((e) => e.id);
    const [hydrated, positionRows] = await Promise.all([
      hydrateElectionsWithCandidates(prisma, elections),
      prisma.position.findMany({
        where: { electionId: { in: electionIds } },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      }),
    ]);

    const metaByElection = new Map();
    for (const pos of positionRows) {
      if (!metaByElection.has(pos.electionId)) metaByElection.set(pos.electionId, []);
      metaByElection.get(pos.electionId).push(pos);
    }

    return hydrated.flatMap((election) => {
      const candidates = Array.isArray(election.candidates) ? election.candidates : [];
      const groups = new Map();
      for (const candidate of candidates) {
        const title = String(candidate.position || election.title).trim();
        if (!groups.has(title)) groups.set(title, []);
        groups.get(title).push(candidate);
      }

      const declared = metaByElection.get(election.id) || [];
      const orderedEntries = [];
      const usedTitles = new Set();

      for (const pos of declared) {
        const matchedTitle = Array.from(groups.keys()).find(
          (t) => t.toLowerCase() === String(pos.title || "").trim().toLowerCase()
        );
        if (!matchedTitle) continue;
        usedTitles.add(matchedTitle);
        orderedEntries.push({
          id: `${election.id}:${matchedTitle}`,
          positionRecordId: pos.id,
          electionId: election.id,
          electionTitle: election.title,
          title: matchedTitle,
          description: pos.description || election.description,
          maxCandidates: pos.maxCandidates ?? null,
          status: election.status,
          endTime: election.endTime ? new Date(election.endTime).toISOString() : null,
          candidates: groups.get(matchedTitle) || [],
        });
      }

      for (const [title, groupCandidates] of groups.entries()) {
        if (usedTitles.has(title)) continue;
        orderedEntries.push({
          id: `${election.id}:${title}`,
          positionRecordId: null,
          electionId: election.id,
          electionTitle: election.title,
          title,
          description: election.description,
          maxCandidates: null,
          status: election.status,
          endTime: election.endTime ? new Date(election.endTime).toISOString() : null,
          candidates: groupCandidates,
        });
      }

      return orderedEntries;
    });
  });

  const checkNow = now instanceof Date ? now : new Date(now);
  return cachedPositions.filter((pos) => !isElectionPastEndTime({ endTime: pos.endTime }, checkNow));
};

const findCandidate = (position, candidateId) => {
  const candidates = Array.isArray(position.candidates) ? position.candidates : [];
  return candidates.find((item) => item.id === candidateId) ?? null;
};

export const validateBallotPayload = (votes, activePositions) => {
  if (!Array.isArray(votes) || votes.length === 0) {
    return { ok: false, status: 400, message: "Ballot must include a votes array." };
  }

  const activeIds = new Set(activePositions.map((p) => p.id));
  const seen = new Set();
  const normalized = [];

  for (const entry of votes) {
    const positionId = String(entry?.positionId || entry?.positionID || "").trim();
    const candidateId = String(entry?.candidateId || entry?.candidateID || "").trim();

    if (!positionId || !candidateId) {
      return { ok: false, status: 400, message: "Each vote requires positionId and candidateId." };
    }
    if (seen.has(positionId)) {
      return { ok: false, status: 400, message: `Duplicate vote for position ${positionId}.` };
    }
    if (!activeIds.has(positionId)) {
      return { ok: false, status: 400, message: `Position ${positionId} is not active or does not exist.` };
    }

    const position = activePositions.find((p) => p.id === positionId);
    const candidate = findCandidate(position, candidateId);
    if (!candidate) {
      return { ok: false, status: 400, message: `Candidate ${candidateId} is not valid for ${position.title}.` };
    }

    seen.add(positionId);
    normalized.push({
      positionId,
      electionId: position.electionId,
      candidateId,
      candidateName: candidate.name,
      positionTitle: position.title,
    });
  }

  if (seen.size !== activePositions.length) {
    const missing = activePositions.filter((p) => !seen.has(p.id)).map((p) => p.title);
    return {
      ok: false,
      status: 400,
      message: `Incomplete ballot. Missing votes for: ${missing.join(", ")}.`,
    };
  }

  if (normalized.length !== activePositions.length) {
    return { ok: false, status: 400, message: "Ballot must contain exactly one vote per active position." };
  }

  return { ok: true, votes: normalized };
};

const sanitizeSubmissionId = (raw) => {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || null;
};

const buildSmsSummary = (voter) =>
  voter?.smsVerificationCode
    ? {
        ok: true,
        queued: voter.smsStatus === "queued",
        code: voter.smsVerificationCode,
        status: voter.smsStatus || "not_configured",
        providerConfigured: voter.smsStatus !== "not_configured",
        error: null,
      }
    : null;

export const checkBallotConfirmationStatus = async (
  prisma,
  { voterId, submissionId = null, secretCode = null, authenticatedVoterId = null } = {}
) => {
  const cleanVoterId = typeof voterId === "string" ? voterId.trim() : "";
  const cleanSubmissionId = sanitizeSubmissionId(submissionId);
  const cleanSecret =
    typeof secretCode === "string" ? secretCode.trim().toUpperCase() : "";
  const sessionMatches =
    Boolean(authenticatedVoterId) && String(authenticatedVoterId).trim() === cleanVoterId;

  if (!cleanVoterId || (!sessionMatches && !cleanSubmissionId && !cleanSecret)) {
    return {
      confirmationStatus: "unknown",
      recorded: null,
      canRetry: false,
      message: "Missing ballot confirmation credentials.",
    };
  }

  const activePositions = await getActivePositions(prisma);
  const electionIds = [...new Set(activePositions.map((p) => p.electionId))];
  const activeKeys = new Set(activePositions.map((p) => `${p.electionId}:${p.title}`));

  const [voter, existingVotes] = await Promise.all([
    prisma.voter.findUnique({ where: { id: cleanVoterId } }),
    electionIds.length
      ? prisma.vote.findMany({
          where: { voterId: cleanVoterId, electionId: { in: electionIds } },
          select: { electionId: true, position: true, createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  if (!voter) {
    return {
      confirmationStatus: "unknown",
      recorded: null,
      canRetry: false,
      message: "Voter record could not be verified.",
    };
  }

  const matchedSubmission =
    Boolean(cleanSubmissionId) &&
    Boolean(voter.lastSubmissionId) &&
    voter.lastSubmissionId === cleanSubmissionId;
  const matchedSecret = Boolean(cleanSecret) && safeCodeEqual(voter.secretCode, cleanSecret);

  if (!sessionMatches && !matchedSubmission && !matchedSecret) {
    return {
      confirmationStatus: "unknown",
      recorded: null,
      canRetry: false,
      message: "Could not verify ballot ownership with the provided token.",
    };
  }

  const matchingActiveVotes = existingVotes.filter((v) =>
    activeKeys.has(`${v.electionId}:${v.position}`)
  );
  const hasRecordedVotes = matchingActiveVotes.length > 0;
  const recordedAt =
    voter.votedAt || matchingActiveVotes[0]?.createdAt || null;

  if (matchedSubmission && (hasRecordedVotes || voter.hasVoted)) {
    return {
      confirmationStatus: "recorded",
      recorded: true,
      canRetry: false,
      recordedAt,
      positionsSubmitted: matchingActiveVotes.length || activePositions.length,
      smsVerification: buildSmsSummary(voter),
      message: "Your vote was successfully recorded.",
    };
  }

  if (hasRecordedVotes || (voter.hasVoted && voter.accessRevoked)) {
    return {
      confirmationStatus: "already_submitted",
      recorded: true,
      canRetry: false,
      recordedAt,
      positionsSubmitted: matchingActiveVotes.length || activePositions.length,
      smsVerification: buildSmsSummary(voter),
      message: "Your ballot has already been submitted and recorded.",
    };
  }

  if (voter.accessRevoked) {
    return {
      confirmationStatus: "failed_retryable",
      recorded: false,
      canRetry: false,
      message: "This access code is no longer valid.",
    };
  }

  return {
    confirmationStatus: "not_recorded",
    recorded: false,
    canRetry: true,
    message: "No vote has been recorded yet. You can safely retry submitting your ballot.",
  };
};

export const submitFullBallot = async (
  prisma,
  {
    voterId,
    votes,
    submissionId = null,
    secretCode = null,
    requireSecretCode = false,
    shouldAbort = null,
    revokeAccess,
    revokeAccessData = null,
    revokeSessions = false,
    voterUpdateExtra = null,
  }
) => {
  const cleanSubmissionId = sanitizeSubmissionId(submissionId);
  const cleanSecret = typeof secretCode === "string" ? secretCode.trim() : "";
  const now = new Date();
  const activePositions = await getActivePositions(prisma, { now });
  const electionIds = [...new Set(activePositions.map((p) => p.electionId))];
  const activeKeys = new Set(activePositions.map((p) => `${p.electionId}:${p.title}`));

  const [voter, existingVotes] = await Promise.all([
    prisma.voter.findUnique({ where: { id: voterId } }),
    electionIds.length
      ? prisma.vote.findMany({
          where: { voterId, electionId: { in: electionIds } },
          select: { electionId: true, position: true, createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  if (!voter) {
    return {
      ok: false,
      status: 403,
      confirmationStatus: "failed_retryable",
      canRetry: false,
      message: "Only verified voters can submit a ballot.",
    };
  }

  const matchingActiveVotes = existingVotes.filter((vote) =>
    activeKeys.has(`${vote.electionId}:${vote.position}`)
  );
  const hasRecordedVotes = matchingActiveVotes.length > 0;

  // Idempotent retry: the same submissionId already committed.
  if (
    cleanSubmissionId &&
    voter.lastSubmissionId === cleanSubmissionId &&
    (hasRecordedVotes || voter.hasVoted)
  ) {
    return {
      ok: true,
      status: 200,
      idempotentReplay: true,
      confirmationStatus: "recorded",
      recordedAt: voter.votedAt || matchingActiveVotes[0]?.createdAt || new Date().toISOString(),
      positionsSubmitted: matchingActiveVotes.length || activePositions.length,
      smsVerification: buildSmsSummary(voter),
      votes: [],
      voter,
    };
  }

  // Verify ownership when caller provides secretCode or route requires it (constant-time compare).
  if ((requireSecretCode && !cleanSecret) || (cleanSecret && !safeCodeEqual(voter.secretCode, cleanSecret))) {
    return {
      ok: false,
      status: 403,
      confirmationStatus: "failed_retryable",
      canRetry: false,
      message: cleanSecret
        ? "Invalid voting credentials for this ballot."
        : "Voting credentials are required to submit a ballot.",
    };
  }

  if (hasRecordedVotes || (voter.hasVoted && voter.accessRevoked)) {
    return {
      ok: false,
      status: 409,
      confirmationStatus: "already_submitted",
      canRetry: false,
      recordedAt: voter.votedAt || matchingActiveVotes[0]?.createdAt || null,
      positionsSubmitted: matchingActiveVotes.length || activePositions.length,
      smsVerification: buildSmsSummary(voter),
      message: "Your ballot has already been submitted and recorded.",
    };
  }

  if (voter.status !== "Verified") {
    return {
      ok: false,
      status: 403,
      confirmationStatus: "failed_retryable",
      canRetry: false,
      message: "Only verified voters can submit a ballot.",
    };
  }
  if (voter.accessRevoked) {
    return {
      ok: false,
      status: 403,
      confirmationStatus: "failed_retryable",
      canRetry: false,
      message: "This access code is no longer valid.",
    };
  }
  if (!activePositions.length) {
    return {
      ok: false,
      status: 400,
      code: "ELECTION_ENDED",
      confirmationStatus: "failed_retryable",
      canRetry: false,
      message: "Voting has ended or no active positions are currently open.",
    };
  }

  const validation = validateBallotPayload(votes, activePositions);
  if (!validation.ok) {
    return {
      ...validation,
      confirmationStatus: "failed_retryable",
      canRetry: true,
    };
  }

  // Fresh backend DB verification of every targeted election's status and endTime before committing.
  const targetElectionIds = [...new Set(validation.votes.map((v) => v.electionId))];
  const freshElections = await prisma.election.findMany({
    where: { id: { in: targetElectionIds } },
  });
  const freshById = new Map(freshElections.map((e) => [e.id, e]));
  const commitCheckNow = new Date();
  for (const eid of targetElectionIds) {
    const el = freshById.get(eid);
    if (!el || el.status !== ACTIVE_STATUS) {
      return {
        ok: false,
        status: 400,
        code: "ELECTION_ENDED",
        confirmationStatus: "failed_retryable",
        canRetry: false,
        message: "Voting has ended for this election. No further votes can be accepted.",
      };
    }
    const endMs = toTimestamp(el.endTime);
    if (endMs !== null && commitCheckNow.getTime() >= endMs) {
      return {
        ok: false,
        status: 400,
        code: "ELECTION_ENDED",
        confirmationStatus: "failed_retryable",
        canRetry: false,
        message: "This election has reached its scheduled end time. Voting is now closed.",
      };
    }
  }

  const votedAt = new Date();
  const voteDocs = validation.votes.map((vote) => ({
    voterId,
    electionId: vote.electionId,
    candidateId: vote.candidateId,
    candidateName: vote.candidateName,
    position: vote.positionTitle,
  }));

  const mergedVoterData = {
    hasVoted: true,
    votedAt,
    ...(cleanSubmissionId ? { lastSubmissionId: cleanSubmissionId } : {}),
    ...(voterUpdateExtra && typeof voterUpdateExtra === "object" ? voterUpdateExtra : {}),
    ...(revokeAccessData && typeof revokeAccessData === "object" ? revokeAccessData : {}),
  };

  // Abort safely before starting the database transaction if the client already disconnected.
  if (typeof shouldAbort === "function" && shouldAbort()) {
    return {
      ok: false,
      status: 499,
      aborted: true,
      confirmationStatus: "unknown",
      canRetry: true,
      message: "Connection closed before your ballot was committed. Check confirmation status before retrying.",
    };
  }

  try {
    const createdVotes = await prisma.$transaction(async (tx) => {
      const records =
        typeof tx.vote.createMany === "function"
          ? await tx.vote.createMany({ data: voteDocs })
          : await Promise.all(voteDocs.map((data) => tx.vote.create({ data })));

      await tx.voter.update({
        where: { id: voterId },
        data: mergedVoterData,
      });

      if (!revokeAccessData && typeof revokeAccess === "function") {
        await revokeAccess(tx, voterId);
      }

      if ((revokeAccessData || revokeSessions) && typeof tx.voterSession?.deleteMany === "function") {
        await tx.voterSession.deleteMany({ where: { voterId } });
      }

      return records;
    });

    return {
      ok: true,
      status: 201,
      confirmationStatus: "recorded",
      recordedAt: votedAt.toISOString(),
      votes: createdVotes,
      positionsSubmitted: validation.votes.length,
      voter,
    };
  } catch (error) {
    if (error.code === "P2002") {
      // Check whether the winning transaction was this exact submissionId or an earlier one.
      try {
        const latest = await prisma.voter.findUnique({ where: { id: voterId } });
        if (cleanSubmissionId && latest?.lastSubmissionId === cleanSubmissionId) {
          return {
            ok: true,
            status: 200,
            idempotentReplay: true,
            confirmationStatus: "recorded",
            recordedAt: latest.votedAt || new Date().toISOString(),
            positionsSubmitted: validation.votes.length,
            smsVerification: buildSmsSummary(latest),
            votes: [],
            voter: latest,
          };
        }
        return {
          ok: false,
          status: 409,
          confirmationStatus: "already_submitted",
          canRetry: false,
          recordedAt: latest?.votedAt || null,
          positionsSubmitted: validation.votes.length,
          smsVerification: buildSmsSummary(latest),
          message: "Your ballot has already been submitted and recorded.",
        };
      } catch {
        return {
          ok: false,
          status: 409,
          confirmationStatus: "already_submitted",
          canRetry: false,
          message: "Ballot already recorded for one or more positions.",
        };
      }
    }
    throw error;
  }
};
