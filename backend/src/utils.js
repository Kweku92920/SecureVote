import { randomBytes } from "node:crypto";

// Exact 32-character ambiguity-free alphabet (power of 2 -> unbiased bitmask & 31).
const VOTER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const normalizeStatus = (value) => {
  if (!value) return "draft";
  return String(value).trim().toLowerCase();
};

export const generateVoterCode = () => {
  const bytes = randomBytes(8);
  const a =
    VOTER_CODE_ALPHABET[bytes[0] & 31] +
    VOTER_CODE_ALPHABET[bytes[1] & 31] +
    VOTER_CODE_ALPHABET[bytes[2] & 31] +
    VOTER_CODE_ALPHABET[bytes[3] & 31];
  const b =
    VOTER_CODE_ALPHABET[bytes[4] & 31] +
    VOTER_CODE_ALPHABET[bytes[5] & 31] +
    VOTER_CODE_ALPHABET[bytes[6] & 31] +
    VOTER_CODE_ALPHABET[bytes[7] & 31];
  return `VOT-${a}-${b}`;
};

/**
 * Generates `count` unique CSPRNG voter secret codes in a single randomBytes syscall
 * per draw, avoiding per-code allocation overhead and modulo bias.
 */
export const generateVoterCodesBatch = (count, excludeSet = null) => {
  const target = Math.max(0, Number(count) || 0);
  if (target === 0) return [];
  const codes = new Array(target);
  const localSeen = new Set();
  let produced = 0;

  while (produced < target) {
    const remaining = target - produced;
    const drawCount = remaining + Math.min(64, Math.ceil(remaining * 0.02));
    const buf = randomBytes(drawCount * 8);

    for (let i = 0; i < drawCount && produced < target; i += 1) {
      const o = i * 8;
      const code =
        "VOT-" +
        VOTER_CODE_ALPHABET[buf[o] & 31] +
        VOTER_CODE_ALPHABET[buf[o + 1] & 31] +
        VOTER_CODE_ALPHABET[buf[o + 2] & 31] +
        VOTER_CODE_ALPHABET[buf[o + 3] & 31] +
        "-" +
        VOTER_CODE_ALPHABET[buf[o + 4] & 31] +
        VOTER_CODE_ALPHABET[buf[o + 5] & 31] +
        VOTER_CODE_ALPHABET[buf[o + 6] & 31] +
        VOTER_CODE_ALPHABET[buf[o + 7] & 31];

      if (localSeen.has(code)) continue;
      if (excludeSet && excludeSet.has(code)) continue;
      localSeen.add(code);
      codes[produced] = code;
      produced += 1;
    }
  }

  return codes;
};

export const asyncHandler = (handler) => async (req, res, next) => {
  try {
    await handler(req, res, next);
  } catch (error) {
    next(error);
  }
};

export const toElectionSummary = (election, voteCount = 0) => ({
  ...election,
  votes: voteCount,
  candidatesCount: election.candidatesCount ?? (Array.isArray(election.candidates) ? election.candidates.length : 0),
});
