// MOCKED — in-memory Prisma-compatible store seeded from prisma/seed.js (data lost on container restart)
import { randomBytes } from "node:crypto";
import { hashPassword } from "./authService.js";

const makeId = () => randomBytes(12).toString("hex");
const clone = (value) => (value === undefined ? value : structuredClone(value));

const prismaError = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const matchesCondition = (value, condition) => {
  if (condition === undefined) return true;
  if (condition === null || typeof condition !== "object" || condition instanceof Date) {
    return value instanceof Date && condition instanceof Date
      ? value.getTime() === condition.getTime()
      : value === condition;
  }
  if ("in" in condition) {
    return Array.isArray(condition.in) && condition.in.includes(value);
  }
  if ("contains" in condition) {
    return String(value ?? "").includes(String(condition.contains));
  }
  if ("lt" in condition) {
    const a = value instanceof Date ? value.getTime() : value;
    const b = condition.lt instanceof Date ? condition.lt.getTime() : condition.lt;
    return a < b;
  }
  if ("gt" in condition) {
    const a = value instanceof Date ? value.getTime() : value;
    const b = condition.gt instanceof Date ? condition.gt.getTime() : condition.gt;
    return a > b;
  }
  return value === condition;
};

const matchesWhere = (row, where) => {
  if (!where) return true;
  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;
    if (!matchesCondition(row[key], condition)) return false;
  }
  return true;
};

const compareValues = (a, b, dir = "asc") => {
  const mult = dir === "desc" ? -1 : 1;
  const av = a instanceof Date ? a.getTime() : a ?? "";
  const bv = b instanceof Date ? b.getTime() : b ?? "";
  if (av < bv) return -1 * mult;
  if (av > bv) return 1 * mult;
  return 0;
};

const sortRows = (rows, orderBy) => {
  if (!orderBy) return rows;
  const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const rule of rules) {
      for (const [field, dir] of Object.entries(rule)) {
        const cmp = compareValues(a[field], b[field], dir);
        if (cmp !== 0) return cmp;
      }
    }
    return 0;
  });
};

const projectSelect = (row, select) => {
  if (!select) return clone(row);
  const out = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled) out[key] = clone(row[key]);
  }
  return out;
};

const queryList = (rows, { where, orderBy, skip, take, select } = {}) => {
  let result = rows.filter((row) => matchesWhere(row, where));
  result = sortRows(result, orderBy);
  if (typeof skip === "number" && skip > 0) result = result.slice(skip);
  if (typeof take === "number") result = result.slice(0, take);
  return result.map((row) => projectSelect(row, select));
};

const createStore = () => {
  const now = new Date();
  const state = {
    voters: [],
    elections: [],
    candidates: [],
    votes: [],
    admins: [],
    auditLogs: [],
    settings: [
      {
        id: makeId(),
        singleton: "system",
        darkMode: false,
        language: "English",
        auditLogging: true,
        ipRestriction: false,
        voteConfirmation: true,
        ballotSessionMinutes: 15,
        updatedAt: now,
      },
    ],
  };

  // Seed admins matching backend/prisma/seed.js
  state.admins.push(
    {
      id: makeId(),
      name: "Election Administrator",
      username: "system_admin",
      password: hashPassword("admin123"),
      role: "Super Admin",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeId(),
      name: "Viewer User",
      username: "viewer",
      password: hashPassword("viewer123"),
      role: "Viewer",
      createdAt: now,
      updatedAt: now,
    }
  );

  // Seed voters matching backend/prisma/seed.js
  const seedVoters = [
    { name: "Sarah Johnson", phone: "0712345678", secretCode: "VOT-7X9K-2M4P", status: "Verified" },
    { name: "Michael Chen", phone: "0723456789", secretCode: "VOT-3N8R-5T2W", status: "Verified" },
    { name: "Emily Rodriguez", phone: "0734567890", secretCode: "VOT-9L1Q-6V4X", status: "Pending" },
    { name: "James Wilson", phone: "0745678901", secretCode: "VOT-2F5B-8H3D", status: "Verified" },
    { name: "Aisha Patel", phone: "0756789012", secretCode: "VOT-6C4E-1A9J", status: "Verified" },
  ];
  for (const voter of seedVoters) {
    state.voters.push({
      id: makeId(),
      hasVoted: false,
      accessRevoked: false,
      ...voter,
      createdAt: now,
      updatedAt: now,
    });
  }

  // Seed elections & candidates matching backend/prisma/seed.js
  const seedElections = [
    {
      title: "2024 Presidential Election",
      description: "National presidential election to select the next leader of the country.",
      startTime: new Date("2024-11-05T08:00:00.000Z"),
      endTime: new Date("2024-11-05T18:00:00.000Z"),
      status: "active",
      maxVotes: 1,
      allowWriteIn: false,
      candidateRows: [
        { name: "John Mahama", position: "President", party: "NDC", color: "bg-emerald-600", photoUrl: "https://placehold.co/160x160?text=JM" },
        { name: "Dr. Mahamudu Bawumia", position: "President", party: "NPP", color: "bg-blue-600", photoUrl: "https://placehold.co/160x160?text=MB" },
        { name: "Alan Kyerematen", position: "President", party: "Independent", color: "bg-amber-500", photoUrl: "https://placehold.co/160x160?text=AK" },
      ],
    },
    {
      title: "City Council Elections 2024",
      description: "Local city council member elections for districts 1 through 5.",
      startTime: new Date("2024-11-12T08:00:00.000Z"),
      endTime: new Date("2024-11-12T18:00:00.000Z"),
      status: "active",
      maxVotes: 1,
      allowWriteIn: false,
      candidateRows: [
        { name: "Chief Nana Kwesi", position: "District 1 Council Member", party: "Independent", color: "bg-purple-600", photoUrl: "https://placehold.co/160x160?text=NK" },
        { name: "Ama Serwaa", position: "District 1 Council Member", party: "CPP", color: "bg-red-600", photoUrl: "https://placehold.co/160x160?text=AS" },
      ],
    },
    {
      title: "School Board Election",
      description: "Election for school board members to oversee educational policies and budget allocations.",
      startTime: new Date("2024-09-15T08:00:00.000Z"),
      endTime: new Date("2024-09-15T18:00:00.000Z"),
      status: "ended",
      maxVotes: 1,
      allowWriteIn: false,
      candidateRows: [
        { name: "Grace Mensah", position: "School Board Member", party: "Education First", color: "bg-emerald-600", photoUrl: "https://placehold.co/160x160?text=GM" },
        { name: "Kojo Adams", position: "School Board Member", party: "Community Voice", color: "bg-blue-600", photoUrl: "https://placehold.co/160x160?text=KA" },
      ],
    },
  ];

  seedElections.forEach((election, index) => {
    const { candidateRows, ...electionData } = election;
    const createdAt = new Date(now.getTime() + index * 10);
    const electionId = makeId();
    state.elections.push({
      id: electionId,
      ...electionData,
      candidates: [],
      createdAt,
      updatedAt: createdAt,
    });
    candidateRows.forEach((candidate, cIndex) => {
      const cCreatedAt = new Date(createdAt.getTime() + cIndex);
      state.candidates.push({
        id: makeId(),
        electionId,
        ...candidate,
        createdAt: cCreatedAt,
        updatedAt: cCreatedAt,
      });
    });
  });

  state.auditLogs.push({
    id: makeId(),
    event: "Seeded system",
    details: "Demo voters, elections, and settings are ready",
    createdAt: now,
  });

  return state;
};

const db = createStore();

const ensureUnique = (rows, fields, data, excludeId = null) => {
  for (const field of fields) {
    if (data[field] === undefined) continue;
    const conflict = rows.find((row) => row.id !== excludeId && row[field] === data[field]);
    if (conflict) {
      throw prismaError("P2002", `Unique constraint failed on field: ${field}`);
    }
  }
};

const client = {
  voter: {
    findUnique: async ({ where, select } = {}) => {
      const row = db.voters.find((item) => matchesWhere(item, where));
      return row ? projectSelect(row, select) : null;
    },
    findMany: async (args = {}) => queryList(db.voters, args),
    count: async ({ where } = {}) => db.voters.filter((item) => matchesWhere(item, where)).length,
    create: async ({ data }) => {
      ensureUnique(db.voters, ["phone", "secretCode"], data);
      const now = new Date();
      const row = {
        id: makeId(),
        status: "Pending",
        hasVoted: false,
        accessRevoked: false,
        ...clone(data),
        createdAt: now,
        updatedAt: now,
      };
      db.voters.push(row);
      return clone(row);
    },
    update: async ({ where, data }) => {
      const index = db.voters.findIndex((item) => matchesWhere(item, where));
      if (index === -1) throw prismaError("P2025", "Voter not found");
      const current = db.voters[index];
      ensureUnique(db.voters, ["phone", "secretCode"], data, current.id);
      const updated = { ...current, ...clone(data), updatedAt: new Date() };
      db.voters[index] = updated;
      return clone(updated);
    },
    updateMany: async ({ where, data } = {}) => {
      let count = 0;
      const now = new Date();
      db.voters.forEach((row, index) => {
        if (matchesWhere(row, where)) {
          db.voters[index] = { ...row, ...clone(data), updatedAt: now };
          count += 1;
        }
      });
      return { count };
    },
    upsert: async ({ where, update, create }) => {
      const existing = db.voters.find((item) => matchesWhere(item, where));
      if (existing) {
        return client.voter.update({ where: { id: existing.id }, data: update });
      }
      return client.voter.create({ data: create });
    },
    delete: async ({ where }) => {
      const index = db.voters.findIndex((item) => matchesWhere(item, where));
      if (index === -1) throw prismaError("P2025", "Voter not found");
      const [removed] = db.voters.splice(index, 1);
      db.votes = db.votes.filter((vote) => vote.voterId !== removed.id);
      return clone(removed);
    },
    deleteMany: async ({ where } = {}) => {
      const removedIds = new Set();
      db.voters = db.voters.filter((row) => {
        if (matchesWhere(row, where)) {
          removedIds.add(row.id);
          return false;
        }
        return true;
      });
      db.votes = db.votes.filter((vote) => !removedIds.has(vote.voterId));
      return { count: removedIds.size };
    },
  },

  election: {
    findUnique: async ({ where, select } = {}) => {
      const row = db.elections.find((item) => matchesWhere(item, where));
      return row ? projectSelect(row, select) : null;
    },
    findFirst: async (args = {}) => {
      const rows = queryList(db.elections, { ...args, take: 1 });
      return rows[0] ?? null;
    },
    findMany: async (args = {}) => queryList(db.elections, args),
    count: async ({ where } = {}) => db.elections.filter((item) => matchesWhere(item, where)).length,
    create: async ({ data }) => {
      const now = new Date();
      const row = {
        id: makeId(),
        status: "draft",
        maxVotes: 1,
        allowWriteIn: false,
        candidates: [],
        ...clone(data),
        createdAt: now,
        updatedAt: now,
      };
      db.elections.push(row);
      return clone(row);
    },
    update: async ({ where, data }) => {
      const index = db.elections.findIndex((item) => matchesWhere(item, where));
      if (index === -1) throw prismaError("P2025", "Election not found");
      const updated = { ...db.elections[index], ...clone(data), updatedAt: new Date() };
      db.elections[index] = updated;
      return clone(updated);
    },
    delete: async ({ where }) => {
      const index = db.elections.findIndex((item) => matchesWhere(item, where));
      if (index === -1) throw prismaError("P2025", "Election not found");
      const [removed] = db.elections.splice(index, 1);
      db.candidates = db.candidates.filter((c) => c.electionId !== removed.id);
      db.votes = db.votes.filter((v) => v.electionId !== removed.id);
      return clone(removed);
    },
    deleteMany: async ({ where } = {}) => {
      const removedIds = new Set();
      db.elections = db.elections.filter((row) => {
        if (matchesWhere(row, where)) {
          removedIds.add(row.id);
          return false;
        }
        return true;
      });
      db.candidates = db.candidates.filter((c) => !removedIds.has(c.electionId));
      db.votes = db.votes.filter((v) => !removedIds.has(v.electionId));
      return { count: removedIds.size };
    },
  },

  candidate: {
    findUnique: async ({ where, select } = {}) => {
      const row = db.candidates.find((item) => matchesWhere(item, where));
      return row ? projectSelect(row, select) : null;
    },
    findMany: async (args = {}) => queryList(db.candidates, args),
    count: async ({ where } = {}) => db.candidates.filter((item) => matchesWhere(item, where)).length,
    create: async ({ data }) => {
      const electionExists = db.elections.some((e) => e.id === data.electionId);
      if (!electionExists) throw prismaError("P2003", "Election not found");
      const now = new Date();
      const row = {
        id: makeId(),
        party: "Independent",
        color: "bg-emerald-600",
        ...clone(data),
        createdAt: now,
        updatedAt: now,
      };
      db.candidates.push(row);
      return clone(row);
    },
    delete: async ({ where }) => {
      const index = db.candidates.findIndex((item) => matchesWhere(item, where));
      if (index === -1) throw prismaError("P2025", "Candidate not found");
      const [removed] = db.candidates.splice(index, 1);
      return clone(removed);
    },
    deleteMany: async ({ where } = {}) => {
      const before = db.candidates.length;
      db.candidates = db.candidates.filter((row) => !matchesWhere(row, where));
      return { count: before - db.candidates.length };
    },
  },

  vote: {
    findMany: async (args = {}) => queryList(db.votes, args),
    count: async ({ where } = {}) => db.votes.filter((item) => matchesWhere(item, where)).length,
    create: async ({ data }) => {
      const position = data.position ?? "General";
      const duplicate = db.votes.some(
        (v) =>
          v.voterId === data.voterId &&
          v.electionId === data.electionId &&
          v.position === position
      );
      if (duplicate) {
        throw prismaError("P2002", "Duplicate vote for voterId, electionId, position");
      }
      const row = {
        id: makeId(),
        position,
        ...clone(data),
        createdAt: new Date(),
      };
      db.votes.push(row);
      return clone(row);
    },
    groupBy: async ({ by = [], where, _count, _max } = {}) => {
      const groups = new Map();
      for (const row of db.votes) {
        if (!matchesWhere(row, where)) continue;
        const key = JSON.stringify(by.map((field) => row[field]));
        if (!groups.has(key)) {
          const entry = {};
          for (const field of by) entry[field] = row[field];
          if (_count) entry._count = { _all: 0 };
          if (_max) {
            entry._max = {};
            for (const f of Object.keys(_max)) {
              if (_max[f]) entry._max[f] = null;
            }
          }
          groups.set(key, entry);
        }
        const entry = groups.get(key);
        if (_count) entry._count._all += 1;
        if (_max) {
          for (const f of Object.keys(_max)) {
            if (_max[f] && (entry._max[f] === null || String(row[f] ?? "") > String(entry._max[f]))) {
              entry._max[f] = row[f];
            }
          }
        }
      }
      return Array.from(groups.values());
    },
    deleteMany: async ({ where } = {}) => {
      const before = db.votes.length;
      db.votes = db.votes.filter((row) => !matchesWhere(row, where));
      return { count: before - db.votes.length };
    },
  },

  admin: {
    findUnique: async ({ where, select } = {}) => {
      const row = db.admins.find((item) => matchesWhere(item, where));
      return row ? projectSelect(row, select) : null;
    },
    findMany: async (args = {}) => queryList(db.admins, args),
    count: async ({ where } = {}) => db.admins.filter((item) => matchesWhere(item, where)).length,
    create: async ({ data }) => {
      ensureUnique(db.admins, ["username"], data);
      const now = new Date();
      const row = {
        id: makeId(),
        role: "Admin",
        ...clone(data),
        createdAt: now,
        updatedAt: now,
      };
      db.admins.push(row);
      return clone(row);
    },
    upsert: async ({ where, update, create }) => {
      const index = db.admins.findIndex((item) => matchesWhere(item, where));
      if (index !== -1) {
        const updated = { ...db.admins[index], ...clone(update), updatedAt: new Date() };
        db.admins[index] = updated;
        return clone(updated);
      }
      return client.admin.create({ data: create });
    },
    delete: async ({ where }) => {
      const index = db.admins.findIndex((item) => matchesWhere(item, where));
      if (index === -1) throw prismaError("P2025", "Admin not found");
      const [removed] = db.admins.splice(index, 1);
      return clone(removed);
    },
    deleteMany: async ({ where } = {}) => {
      const before = db.admins.length;
      db.admins = db.admins.filter((row) => !matchesWhere(row, where));
      return { count: before - db.admins.length };
    },
  },

  auditLog: {
    findMany: async (args = {}) => queryList(db.auditLogs, args),
    count: async ({ where } = {}) => db.auditLogs.filter((item) => matchesWhere(item, where)).length,
    create: async ({ data }) => {
      const row = {
        id: makeId(),
        ...clone(data),
        createdAt: new Date(),
      };
      db.auditLogs.push(row);
      return clone(row);
    },
    deleteMany: async ({ where } = {}) => {
      const before = db.auditLogs.length;
      db.auditLogs = db.auditLogs.filter((row) => !matchesWhere(row, where));
      return { count: before - db.auditLogs.length };
    },
  },

  setting: {
    upsert: async ({ where, update, create }) => {
      const index = db.settings.findIndex((item) => matchesWhere(item, where));
      const now = new Date();
      if (index !== -1) {
        const updated = { ...db.settings[index], ...clone(update), updatedAt: now };
        db.settings[index] = updated;
        return clone(updated);
      }
      const row = {
        id: makeId(),
        singleton: "system",
        darkMode: false,
        language: "English",
        auditLogging: true,
        ipRestriction: false,
        voteConfirmation: true,
        ballotSessionMinutes: 15,
        ...clone(create),
        updatedAt: now,
      };
      db.settings.push(row);
      return clone(row);
    },
  },

  $transaction: async (input) => {
    if (typeof input === "function") {
      return input(client);
    }
    if (Array.isArray(input)) {
      return Promise.all(input);
    }
    throw new Error("Unsupported $transaction input");
  },

  $runCommandRaw: async () => ({ ok: 1 }),
  $disconnect: async () => {},
};

console.warn("[AI Studio] Using in-memory database store seeded with demo data (MongoDB/Prisma mocked).");

export const prisma = client;
