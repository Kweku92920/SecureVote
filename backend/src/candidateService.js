import { cached, cacheDelByPrefix } from "./cacheService.js";
import { checkPositionCapacity, ensurePositionExists } from "./positionService.js";

const palette = ["bg-emerald-600", "bg-blue-600", "bg-amber-500", "bg-purple-600", "bg-rose-600", "bg-cyan-600"];

export const normalizeCandidate = (candidate) => ({
  id: candidate.id,
  electionId: candidate.electionId,
  name: candidate.name,
  position: candidate.position,
  party: candidate.party || "",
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

export const isSafePhotoUrl = (raw) => {
  const value = String(raw || "").trim();
  if (!value) return true;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const createCapacityError = (message, status = 400) => {
  const err = new Error(message);
  err.status = status;
  err.code = "POSITION_FULL";
  return err;
};

export const createCandidate = async (prisma, data) => {
  const electionId = data.electionId;
  const positionTitle = data.position.trim();

  const capacity = await checkPositionCapacity(prisma, {
    electionId,
    positionTitle,
    additionalCount: 1,
  });
  if (!capacity.ok) {
    throw createCapacityError(capacity.message, capacity.status);
  }

  const canonicalTitle = capacity.position?.title || positionTitle;
  if (!capacity.position) {
    await ensurePositionExists(prisma, { electionId, title: canonicalTitle });
  }

  const count = await prisma.candidate.count({ where: { electionId } });
  const candidate = await prisma.candidate.create({
    data: {
      electionId,
      name: data.name.trim(),
      position: canonicalTitle,
      photoUrl: String(data.photoUrl || "").trim(),
      party: typeof data.party === "string" ? data.party.trim() : "",
      color: data.color || palette[count % palette.length],
    },
  });
  await invalidateCandidateCaches();
  return normalizeCandidate(candidate);
};

export const importCandidates = async (prisma, { electionId, candidates = [], updateExisting = true }) => {
  const existingRows = await prisma.candidate.findMany({ where: { electionId } });
  const existingPositions = await prisma.position.findMany({ where: { electionId } });
  const positionByLower = new Map(
    existingPositions.map((p) => [String(p.title || "").trim().toLowerCase(), p])
  );
  const countByPosLower = new Map();
  for (const row of existingRows) {
    const key = String(row.position || "").trim().toLowerCase();
    countByPosLower.set(key, (countByPosLower.get(key) || 0) + 1);
  }

  const existingByKey = new Map(
    existingRows.map((row) => [
      `${String(row.name || "").trim().toLowerCase()}::${String(row.position || "").trim().toLowerCase()}`,
      row,
    ])
  );

  const imported = [];
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let colorCursor = existingRows.length;

  for (const raw of candidates) {
    const name = String(raw?.name || "").trim();
    const rawPosition = String(raw?.position || "").trim();
    const party = typeof raw?.party === "string" ? raw.party.trim() : "";
    const photoUrl = String(raw?.photoUrl || "").trim();

    if (!name || !rawPosition || !isSafePhotoUrl(photoUrl)) {
      skippedCount += 1;
      continue;
    }

    const posLower = rawPosition.toLowerCase();
    let posDoc = positionByLower.get(posLower);
    const canonicalPosition = posDoc?.title || rawPosition;
    const key = `${name.toLowerCase()}::${posLower}`;
    const existing = existingByKey.get(key);

    if (existing) {
      if (!updateExisting) {
        skippedCount += 1;
        continue;
      }
      const updated = await prisma.candidate.update({
        where: { id: existing.id },
        data: {
          name,
          position: canonicalPosition,
          party,
          photoUrl: photoUrl || existing.photoUrl || "",
        },
      });
      const norm = normalizeCandidate(updated);
      existingByKey.set(key, norm);
      imported.push(norm);
      updatedCount += 1;
    } else {
      const currentPosCount = countByPosLower.get(posLower) || 0;
      if (posDoc && typeof posDoc.maxCandidates === "number" && currentPosCount >= posDoc.maxCandidates) {
        skippedCount += 1;
        continue;
      }
      if (!posDoc) {
        posDoc = await ensurePositionExists(prisma, { electionId, title: canonicalPosition });
        if (posDoc) positionByLower.set(posLower, posDoc);
      }
      const created = await prisma.candidate.create({
        data: {
          electionId,
          name,
          position: canonicalPosition,
          party,
          photoUrl,
          color: palette[colorCursor % palette.length],
        },
      });
      colorCursor += 1;
      countByPosLower.set(posLower, currentPosCount + 1);
      const norm = normalizeCandidate(created);
      existingByKey.set(key, norm);
      imported.push(norm);
      createdCount += 1;
    }
  }

  await invalidateCandidateCaches();
  return { imported, createdCount, updatedCount, skippedCount };
};

export const updateCandidate = async (prisma, id, data) => {
  const existing = await prisma.candidate.findUnique({ where: { id } });
  const targetElectionId = data.electionId !== undefined ? data.electionId : existing?.electionId;
  const targetPosition = data.position !== undefined ? data.position.trim() : existing?.position;

  if (targetElectionId && targetPosition) {
    const capacity = await checkPositionCapacity(prisma, {
      electionId: targetElectionId,
      positionTitle: targetPosition,
      excludeCandidateId: id,
      additionalCount: 1,
    });
    if (!capacity.ok) {
      throw createCapacityError(capacity.message, capacity.status);
    }
    if (!capacity.position) {
      await ensurePositionExists(prisma, { electionId: targetElectionId, title: targetPosition });
    }
  }

  const payload = {};
  if (data.electionId !== undefined) payload.electionId = data.electionId;
  if (data.name !== undefined) payload.name = data.name.trim();
  if (data.position !== undefined) payload.position = data.position.trim();
  if (data.photoUrl !== undefined) payload.photoUrl = String(data.photoUrl || "").trim();
  if (data.party !== undefined) payload.party = typeof data.party === "string" ? data.party.trim() : "";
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

