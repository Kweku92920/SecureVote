import { cached, cacheDelByPrefix } from "./cacheService.js";

const palette = ["bg-emerald-600", "bg-blue-600", "bg-amber-500", "bg-purple-600", "bg-rose-600", "bg-cyan-600"];

export const normalizeCandidate = (candidate) => ({
  id: candidate.id,
  electionId: candidate.electionId,
  name: candidate.name,
  position: candidate.position,
  party: candidate.party || "Independent",
  color: candidate.color || "bg-emerald-600",
  photoUrl: candidate.photoUrl,
  createdAt: candidate.createdAt,
  updatedAt: candidate.updatedAt,
});

export const getCandidateRoster = async (prisma, electionIds = []) => {
  const ids = electionIds.filter(Boolean).sort();
  const cacheKey = `candidates:roster:${ids.join(",") || "all"}`;
  return cached(cacheKey, async () => {
    const rows = await prisma.candidate.findMany({
      where: ids.length ? { electionId: { in: ids } } : {},
      orderBy: [{ electionId: "asc" }, { position: "asc" }, { createdAt: "asc" }],
    });
    const grouped = new Map();
    for (const row of rows) {
      if (!grouped.has(row.electionId)) grouped.set(row.electionId, []);
      grouped.get(row.electionId).push(normalizeCandidate(row));
    }
    return Object.fromEntries(grouped.entries());
  });
};

export const hydrateElectionsWithCandidates = async (prisma, elections) => {
  const roster = await getCandidateRoster(prisma, elections.map((election) => election.id));
  return elections.map((election) => {
    const rows = roster[election.id] || [];
    return {
      ...election,
      candidates: rows.length ? rows : (Array.isArray(election.candidates) ? election.candidates : []),
    };
  });
};

export const invalidateCandidateCaches = async () => {
  await Promise.all([
    cacheDelByPrefix("candidates:"),
    cacheDelByPrefix("positions:"),
    cacheDelByPrefix("results:"),
    cacheDelByPrefix("elections:"),
  ]);
};

export const createCandidate = async (prisma, data) => {
  const count = await prisma.candidate.count({ where: { electionId: data.electionId } });
  const candidate = await prisma.candidate.create({
    data: {
      electionId: data.electionId,
      name: data.name.trim(),
      position: data.position.trim(),
      photoUrl: data.photoUrl.trim(),
      party: data.party?.trim() || "Independent",
      color: data.color || palette[count % palette.length],
    },
  });
  await invalidateCandidateCaches();
  return normalizeCandidate(candidate);
};

export const updateCandidate = async (prisma, id, data) => {
  const payload = {};
  if (data.electionId !== undefined) payload.electionId = data.electionId;
  if (data.name !== undefined) payload.name = data.name.trim();
  if (data.position !== undefined) payload.position = data.position.trim();
  if (data.photoUrl !== undefined) payload.photoUrl = data.photoUrl.trim();
  if (data.party !== undefined) payload.party = data.party?.trim() || "Independent";
  if (data.color !== undefined) payload.color = data.color;
  const candidate = await prisma.candidate.update({
    where: { id },
    data: payload,
  });
  await invalidateCandidateCaches();
  return normalizeCandidate(candidate);
};

export const deleteCandidate = async (prisma, id) => {
  await prisma.candidate.delete({ where: { id } });
  await invalidateCandidateCaches();
};

