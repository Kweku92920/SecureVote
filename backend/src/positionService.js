/**
 * First-class election positions service:
 * - Normalizes position documents
 * - Syncs legacy free-text Candidate.position values into Position records
 * - Enforces per-position candidate limits (maxCandidates)
 */

export const normalizeMaxCandidates = (raw) => {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 500) {
    return NaN;
  }
  return num;
};

export const normalizePosition = (position) => ({
  id: position.id,
  electionId: position.electionId,
  title: position.title,
  description: position.description || "",
  maxCandidates:
    typeof position.maxCandidates === "number" && position.maxCandidates >= 1
      ? position.maxCandidates
      : null,
  order: typeof position.order === "number" ? position.order : 0,
  createdAt: position.createdAt,
  updatedAt: position.updatedAt,
});

export const findPositionByTitle = async (prisma, electionId, title) => {
  const normalizedTitle = String(title || "").trim();
  if (!electionId || !normalizedTitle) return null;
  const rows = await prisma.position.findMany({ where: { electionId } });
  return (
    rows.find((row) => String(row.title || "").trim().toLowerCase() === normalizedTitle.toLowerCase()) ||
    null
  );
};

export const syncPositionsFromCandidates = async (prisma, electionId = null) => {
  const [existingPositions, candidates] = await Promise.all([
    prisma.position.findMany({
      where: electionId ? { electionId } : undefined,
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
    prisma.candidate.findMany({
      where: electionId ? { electionId } : undefined,
      orderBy: [{ createdAt: "asc" }],
    }),
  ]);

  const byKey = new Map(
    existingPositions.map((p) => [`${p.electionId}::${String(p.title || "").trim().toLowerCase()}`, p])
  );
  const nextOrderByElection = new Map();
  for (const p of existingPositions) {
    const cur = nextOrderByElection.get(p.electionId) ?? 0;
    nextOrderByElection.set(p.electionId, Math.max(cur, (p.order ?? 0) + 1));
  }

  for (const candidate of candidates) {
    const title = String(candidate.position || "").trim();
    if (!title || !candidate.electionId) continue;
    const key = `${candidate.electionId}::${title.toLowerCase()}`;
    if (byKey.has(key)) continue;

    const order = nextOrderByElection.get(candidate.electionId) ?? 0;
    nextOrderByElection.set(candidate.electionId, order + 1);
    try {
      const created = await prisma.position.create({
        data: {
          electionId: candidate.electionId,
          title,
          description: "",
          maxCandidates: null,
          order,
        },
      });
      byKey.set(key, created);
    } catch (err) {
      if (err?.code !== "P2002") throw err;
    }
  }
};

export const ensurePositionExists = async (prisma, { electionId, title, maxCandidates = null }) => {
  const cleanedTitle = String(title || "").trim();
  if (!electionId || !cleanedTitle) return null;

  const existing = await findPositionByTitle(prisma, electionId, cleanedTitle);
  if (existing) return existing;

  const count = await prisma.position.count({ where: { electionId } });
  try {
    return await prisma.position.create({
      data: {
        electionId,
        title: cleanedTitle,
        description: "",
        maxCandidates,
        order: count,
      },
    });
  } catch (err) {
    if (err?.code === "P2002") {
      return findPositionByTitle(prisma, electionId, cleanedTitle);
    }
    throw err;
  }
};

export const checkPositionCapacity = async (
  prisma,
  { electionId, positionTitle, excludeCandidateId = null, additionalCount = 1 }
) => {
  const position = await findPositionByTitle(prisma, electionId, positionTitle);
  if (!position || position.maxCandidates === null || position.maxCandidates === undefined) {
    return { ok: true, position, currentCount: null, maxCandidates: null };
  }

  const existingCandidates = await prisma.candidate.findMany({ where: { electionId } });
  const targetLower = String(position.title || "").trim().toLowerCase();
  const currentCount = existingCandidates.filter(
    (c) =>
      String(c.position || "").trim().toLowerCase() === targetLower &&
      (!excludeCandidateId || c.id !== excludeCandidateId)
  ).length;

  if (currentCount + additionalCount > position.maxCandidates) {
    return {
      ok: false,
      status: 400,
      position,
      currentCount,
      maxCandidates: position.maxCandidates,
      message: `Position "${position.title}" has reached its maximum limit of ${position.maxCandidates} candidate${position.maxCandidates === 1 ? "" : "s"}.`,
    };
  }

  return { ok: true, position, currentCount, maxCandidates: position.maxCandidates };
};
