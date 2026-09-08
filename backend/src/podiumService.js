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
  const [rawPositions, voteGroups, totalVoters] = await Promise.all([
    prisma.election.findMany({
      where: positionId ? { id: positionId } : undefined,
      orderBy: { createdAt: "asc" },
    }),
    prisma.vote.groupBy({
      by: ["electionId", "candidateId", "position"],
      _count: { _all: true },
      _max: { candidateName: true },
    }),
    prisma.voter.count({ where: { status: "Verified" } }),
  ]);
  const elections = await hydrateElectionsWithCandidates(prisma, rawPositions);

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

    for (const [positionTitle, candidates] of positionGroups) {
      const candidatesWithVotes = candidates.map((candidate) => {
        const key = `${election.id}:${positionTitle}:${candidate.id}`;
        const tally = countsByVoteKey.get(key);
        return {
          ...candidate,
          votes: tally?.votes ?? 0,
        };
      });

      const ranked = rankCandidates(
        candidatesWithVotes,
        candidatesWithVotes.reduce((sum, c) => sum + c.votes, 0)
      );
      const votesCast = ranked.reduce((sum, c) => sum + c.votes, 0);
      const winner = ranked[0]?.votes > 0 ? ranked[0] : null;
      const runnersUp = ranked.slice(1, 1 + RUNNER_UP_COUNT).filter((c) => c.votes > 0);
      const tiedAtTop =
        winner && ranked.filter((c) => c.votes === winner.votes && c.votes > 0).length > 1;

      results.push({
        positionId: `${election.id}:${positionTitle}`,
        electionId: election.id,
        electionTitle: election.title,
        title: positionTitle,
        description: election.description,
        status: election.status,
        totalVoters,
        votesCast,
        turnoutPct: totalVoters ? Number(((votesCast / totalVoters) * 100).toFixed(1)) : 0,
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
