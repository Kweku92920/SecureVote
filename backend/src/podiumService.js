/**
 * Aggregates votes by (electionId + position) and candidateId,
 * ranks candidates within each position, and returns winners plus runners-up.
 */

import { hydrateElectionsWithCandidates } from "./candidateService.js";

const RUNNER_UP_COUNT = 2;

const rankCandidates = (candidates, totalVotes) =>
  [...candidates]
    .sort((a, b) => {
      if (b.votes !== a.votes) return b.votes - a.votes;
      return String(a.name).localeCompare(String(b.name));
    })
    .map((candidate, index) => ({
      ...candidate,
      rank: index + 1,
      sharePct: totalVotes > 0 ? Number(((candidate.votes / totalVotes) * 100).toFixed(1)) : 0,
    }));

/**
 * Group candidates within an election by their `position` field.
 * Returns a Map of positionTitle => candidates[]
 */
const groupCandidatesByPosition = (candidates) => {
  const groups = new Map();
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const position = candidate.position || "General";
    if (!groups.has(position)) groups.set(position, []);
    groups.get(position).push(candidate);
  }
  return groups;
};

export const buildPodiumResults = async (prisma, { positionId = null } = {}) => {
  const serverTime = new Date().toISOString();
  const [rawPositions, voteGroups, allVoters, positionDocs, distinctVoteRows] = await Promise.all([
    prisma.election.findMany({
      where: positionId ? { id: positionId } : undefined,
      orderBy: { createdAt: "asc" },
    }),
    prisma.vote.groupBy({
      by: ["electionId", "candidateId", "position"],
      _count: { _all: true },
      _max: { candidateName: true },
    }),
    prisma.voter.findMany({ select: { id: true, status: true, hasVoted: true } }),
    prisma.position.findMany({
      where: positionId ? { electionId: positionId } : undefined,
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
    prisma.vote.findMany({ select: { voterId: true, electionId: true, position: true } }),
  ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawPositions);

  const totalRegisteredVoters = allVoters.length;
  const totalVoters = allVoters.filter((v) => v.status === "Verified").length;
  const votedVoterIds = new Set(distinctVoteRows.map((v) => v.voterId).filter(Boolean));
  for (const v of allVoters) {
    if (v.hasVoted) votedVoterIds.add(v.id);
  }
  const votersVoted = votedVoterIds.size;

  const votersByElection = new Map();
  const votersByPositionKey = new Map();
  for (const row of distinctVoteRows) {
    if (!row.voterId) continue;
    if (row.electionId) {
      if (!votersByElection.has(row.electionId)) votersByElection.set(row.electionId, new Set());
      votersByElection.get(row.electionId).add(row.voterId);
    }
    if (row.electionId && row.position) {
      const posKey = `${row.electionId}:${row.position}`;
      if (!votersByPositionKey.has(posKey)) votersByPositionKey.set(posKey, new Set());
      votersByPositionKey.get(posKey).add(row.voterId);
    }
  }

  const posMetaByElection = new Map();
  for (const doc of positionDocs) {
    if (!posMetaByElection.has(doc.electionId)) posMetaByElection.set(doc.electionId, []);
    posMetaByElection.get(doc.electionId).push(doc);
  }

  // Build lookup: key = `${electionId}:${position}:${candidateId}` => vote info
  const countsByVoteKey = new Map();
  for (const row of voteGroups) {
    const key = `${row.electionId}:${row.position}:${row.candidateId}`;
    countsByVoteKey.set(key, {
      votes: row._count._all,
      candidateName: row._max.candidateName,
    });
  }

  const results = [];

  for (const election of elections) {
    const positionGroups = groupCandidatesByPosition(
      Array.isArray(election.candidates) ? election.candidates : []
    );

    const metaList = posMetaByElection.get(election.id) || [];
    const orderedTitles = [];
    const used = new Set();

    for (const meta of metaList) {
      const matched = Array.from(positionGroups.keys()).find(
        (t) => t.toLowerCase() === String(meta.title || "").trim().toLowerCase()
      );
      if (matched) {
        used.add(matched);
        orderedTitles.push({ title: matched, meta });
      }
    }
    for (const title of positionGroups.keys()) {
      if (!used.has(title)) orderedTitles.push({ title, meta: null });
    }

    const electionBallotsCast = votersByElection.get(election.id)?.size || 0;

    for (const { title: positionTitle, meta } of orderedTitles) {
      const candidates = positionGroups.get(positionTitle) || [];
      const candidatesWithVotes = candidates.map((candidate) => {
        const key = `${election.id}:${positionTitle}:${candidate.id}`;
        const tally = countsByVoteKey.get(key);
        return {
          ...candidate,
          votes: tally?.votes ?? 0,
        };
      });

      const totalCandidateVotes = candidatesWithVotes.reduce((sum, c) => sum + c.votes, 0);
      const ranked = rankCandidates(candidatesWithVotes, totalCandidateVotes);
      const positionVotersVoted =
        votersByPositionKey.get(`${election.id}:${positionTitle}`)?.size || 0;
      const votesCast = electionBallotsCast;
      const winner = ranked[0]?.votes > 0 ? ranked[0] : null;
      const runnersUp = ranked.slice(1, 1 + RUNNER_UP_COUNT).filter((c) => c.votes > 0);
      const tiedAtTop =
        winner && ranked.filter((c) => c.votes === winner.votes && c.votes > 0).length > 1;
      const denominator = totalRegisteredVoters || totalVoters;

      results.push({
        positionId: `${election.id}:${positionTitle}`,
        positionRecordId: meta?.id || null,
        electionId: election.id,
        electionTitle: election.title,
        title: positionTitle,
        description: meta?.description || election.description,
        maxCandidates: meta?.maxCandidates ?? null,
        candidateCount: candidates.length,
        status: election.status,
        electionStartTime: election.startTime ? new Date(election.startTime).toISOString() : null,
        electionEndTime: election.endTime ? new Date(election.endTime).toISOString() : null,
        electionEndedAt: election.endedAt ? new Date(election.endedAt).toISOString() : null,
        serverTime,
        totalRegisteredVoters,
        totalVoters,
        votersVoted,
        electionBallotsCast,
        positionVotersVoted,
        positionVotesCast: totalCandidateVotes,
        votesCast,
        turnoutPct: denominator ? Number(((electionBallotsCast / denominator) * 100).toFixed(1)) : 0,
        winner: tiedAtTop ? null : winner,
        tiedLeaders: tiedAtTop ? ranked.filter((c) => c.votes === winner.votes) : [],
        runnersUp,
        podium: [winner, ...runnersUp].filter(Boolean),
        rankings: ranked,
      });
    }
  }

  return results;
};

/**
 * Returns redacted broadcast metadata and aggregate turnout only.
 * Never queries candidate vote tallies or voter-to-candidate vote records.
 */
export const buildConfidentialPodiumResults = async (prisma, { positionId = null } = {}) => {
  const serverTime = new Date().toISOString();
  const [elections, positionDocs, allVoters] = await Promise.all([
    prisma.election.findMany({
      where: positionId ? { id: positionId } : undefined,
      orderBy: { createdAt: "asc" },
    }),
    prisma.position.findMany({
      where: positionId ? { electionId: positionId } : undefined,
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
    prisma.voter.findMany({ select: { id: true, status: true, hasVoted: true } }),
  ]);

  const totalRegisteredVoters = allVoters.length;
  const verifiedVoters = allVoters.filter((v) => v.status === "Verified");
  const totalVoters = verifiedVoters.length;
  const votersVoted = verifiedVoters.filter((v) => Boolean(v.hasVoted)).length;
  const denominator = totalVoters || totalRegisteredVoters;
  const turnoutPct = denominator ? Number(((votersVoted / denominator) * 100).toFixed(1)) : 0;

  const posMetaByElection = new Map();
  for (const doc of positionDocs) {
    if (!posMetaByElection.has(doc.electionId)) posMetaByElection.set(doc.electionId, []);
    posMetaByElection.get(doc.electionId).push(doc);
  }

  const results = [];
  for (const election of elections) {
    const metaList = posMetaByElection.get(election.id) || [];
    const entries =
      metaList.length > 0
        ? metaList
        : [{ id: null, title: election.title, description: election.description, maxCandidates: null }];

    for (const meta of entries) {
      results.push({
        positionId: `${election.id}:${meta.title}`,
        positionRecordId: meta.id || null,
        electionId: election.id,
        electionTitle: election.title,
        title: meta.title,
        description: meta.description || election.description,
        maxCandidates: meta.maxCandidates ?? null,
        candidateCount: 0,
        status: election.status,
        electionStartTime: election.startTime ? new Date(election.startTime).toISOString() : null,
        electionEndTime: election.endTime ? new Date(election.endTime).toISOString() : null,
        electionEndedAt: election.endedAt ? new Date(election.endedAt).toISOString() : null,
        serverTime,
        broadcastVisibilityMode: "confidential",
        totalRegisteredVoters,
        totalVoters,
        votersVoted,
        electionBallotsCast: votersVoted,
        positionVotersVoted: 0,
        positionVotesCast: 0,
        votesCast: votersVoted,
        turnoutPct,
        winner: null,
        tiedLeaders: [],
        runnersUp: [],
        podium: [],
        rankings: [],
      });
    }
  }

  return results;
};

