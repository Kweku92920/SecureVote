import { randomInt } from "node:crypto";

export const normalizeStatus = (value) => {
  if (!value) return "draft";
  return String(value).trim().toLowerCase();
};

export const generateVoterCode = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const segment = (length) =>
    Array.from({ length }, () => chars[randomInt(0, chars.length)]).join("");
  return `VOT-${segment(4)}-${segment(4)}`;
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
