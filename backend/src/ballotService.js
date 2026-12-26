/**
 * Full-ballot submission: exactly one vote per active ElectionID + candidate position.
 */

import { cached } from "./cacheService.js";
import { hydrateElectionsWithCandidates } from "./candidateService.js";

const ACTIVE_STATUS = "active";

export const getActivePositions = async (prisma) =>
  cached("positions:active", async () => {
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
          candidates: groupCandidates,
        });
      }

      return orderedEntries;
    });
  });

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

export const submitFullBallot = async (prisma, { voterId, votes, revokeAccess }) => {
  const activePositions = await getActivePositions(prisma);
  const electionIds = [...new Set(activePositions.map((p) => p.electionId))];
  const activeKeys = new Set(activePositions.map((p) => `${p.electionId}:${p.title}`));

  const [voter, existingVotes] = await Promise.all([
    prisma.voter.findUnique({ where: { id: voterId } }),
    electionIds.length
      ? prisma.vote.findMany({
          where: { voterId, electionId: { in: electionIds } },
          select: { electionId: true, position: true },
        })
      : Promise.resolve([]),
  ]);

  if (!voter || voter.status !== "Verified") {
    return { ok: false, status: 403, message: "Only verified voters can submit a ballot." };
  }
  if (voter.accessRevoked) {
    return { ok: false, status: 403, message: "This access code is no longer valid." };
  }
  if (existingVotes.some((vote) => activeKeys.has(`${vote.electionId}:${vote.position}`))) {
    return { ok: false, status: 409, message: "You have already submitted your ballot." };
  }
  if (!activePositions.length) {
    return { ok: false, status: 400, message: "No active positions are open for voting." };
  }

  const validation = validateBallotPayload(votes, activePositions);
  if (!validation.ok) return validation;

  try {
    const createdVotes = await prisma.$transaction(async (tx) => {
      const records = [];
      for (const vote of validation.votes) {
        const record = await tx.vote.create({
          data: {
            voterId,
            electionId: vote.electionId,
            candidateId: vote.candidateId,
            candidateName: vote.candidateName,
            position: vote.positionTitle,
          },
        });
        records.push(record);
      }

      await tx.voter.update({
        where: { id: voterId },
        data: { hasVoted: true, votedAt: new Date() },
      });

      if (typeof revokeAccess === "function") {
        await revokeAccess(tx, voterId);
      }

      return records;
    });

    return { ok: true, votes: createdVotes, positionsSubmitted: validation.votes.length };
  } catch (error) {
    if (error.code === "P2002") {
      return { ok: false, status: 409, message: "Ballot already recorded for one or more positions." };
    }
    throw error;
  }
};
