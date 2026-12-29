import { randomBytes } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";

const COLLECTIONS = {
  voter: "Voter",
  election: "Election",
  position: "Position",
  candidate: "Candidate",
  vote: "Vote",
  admin: "Admin",
  role: "Role",
  adminSession: "AdminSession",
  voterSession: "VoterSession",
  auditLog: "AuditLog",
  smsBroadcast: "SmsBroadcast",
  smsDeliveryLog: "SmsDeliveryLog",
  smsJob: "SmsJob",
  setting: "Setting",
  authorizedDevice: "AuthorizedDevice",
  reconciliationReport: "ReconciliationReport",
  submissionEvent: "SubmissionEvent",
  voterImportJob: "VoterImportJob",
  voterImportBatch: "VoterImportBatch",
};

const stripWrappingQuotes = (input) => {
  let value = String(input || "").trim();
  const pairs = [
    ['"', '"'],
    ["'", "'"],
    ["“", "”"],
    ["‘", "’"],
    ["`", "`"],
  ];
  let changed = true;
  while (changed && value.length >= 2) {
    changed = false;
    for (const [open, close] of pairs) {
      if (value.startsWith(open) && value.endsWith(close)) {
        value = value.slice(open.length, value.length - close.length).trim();
        changed = true;
      }
    }
  }
  return value;
};

const normalizeMongoUri = (rawValue) => {
  let value = String(rawValue || "")
    .replace(/[\uFEFF\u200B-\u200D]/g, "")
    .trim();
  value = stripWrappingQuotes(value);
  // Handle accidental copy-paste like "DATABASE_URL=mongodb+srv://..." or "MONGODB_URI: ..."
  value = value.replace(/^(?:DATABASE_URL|MONGODB_URI)\s*[:=]\s*/i, "").trim();
  value = stripWrappingQuotes(value);

  // If the user accidentally pasted a wrapper containing a MongoDB URI (e.g. mongosh "mongodb+srv://..."),
  // extract the URI safely without altering passwords or query strings.
  if (!/^mongodb(?:\+srv)?:\/\//i.test(value)) {
    const embedded = value.match(/(mongodb(?:\+srv)?:\/\/\S+)/i);
    if (embedded && embedded[1]) {
      value = stripWrappingQuotes(embedded[1].replace(/[;,]+$/, ""));
    }
  }

  return value;
};

const hasMongoScheme = (uri) => /^mongodb(?:\+srv)?:\/\//i.test(uri);

const getDatabaseUrlInfo = () => {
  const candidates = [
    { key: "DATABASE_URL", raw: process.env.DATABASE_URL },
    { key: "MONGODB_URI", raw: process.env.MONGODB_URI },
  ]
    .map(({ key, raw }) => ({ key, uri: normalizeMongoUri(raw) }))
    .filter((entry) => Boolean(entry.uri));

  if (!candidates.length) {
    return { key: null, uri: "", rawCount: 0 };
  }

  const validScheme = candidates.find((entry) => hasMongoScheme(entry.uri));
  const chosen = validScheme || candidates[0];
  return { ...chosen, rawCount: candidates.length };
};

const getDatabaseUrl = () => getDatabaseUrlInfo().uri;

export const hasExternalDatabaseUrl = () => Boolean(getDatabaseUrl());

export const isDatabaseConfigured = () => true;

export const diagnoseDatabaseUri = (err) => {
  const { key, uri } = getDatabaseUrlInfo();
  if (!uri) {
    return {
      source: null,
      reason: "MISSING",
      hint: "No DATABASE_URL or MONGODB_URI value is set.",
    };
  }

  const msg = String(err?.message || "");
  if (!hasMongoScheme(uri)) {
    const lower = uri.toLowerCase();
    let detail = "MISSING_SCHEME";
    let schemeHint = `The ${key} value does not start with mongodb+srv:// or mongodb://.`;

    if (/^postgres(ql)?:\/\//i.test(uri)) {
      detail = "NON_MONGO_POSTGRES";
      schemeHint = `The ${key} value is a PostgreSQL URL, not a MongoDB Atlas connection string.`;
    } else if (/^https?:\/\//i.test(uri)) {
      detail = "NON_MONGO_HTTP";
      schemeHint = `The ${key} value starts with http(s):// instead of mongodb+srv://.`;
    } else if (lower.includes("mongodb.net")) {
      detail = "HOST_ONLY_NO_SCHEME";
      schemeHint = `The ${key} value includes a MongoDB Atlas hostname but is missing the mongodb+srv://username:password@ prefix.`;
    } else if (/^[\w.-]+$/.test(uri) && uri.length < 40) {
      detail = "NOT_A_CONNECTION_STRING";
      schemeHint = `The ${key} value looks like a placeholder or plain word rather than a mongodb+srv:// connection string.`;
    }

    return {
      source: key,
      reason: `INVALID_SCHEME:${detail}`,
      hint: `${schemeHint} Update ${key} in your project's Secrets/Environment Variables settings to your full MongoDB Atlas URI starting with mongodb+srv://.`,
    };
  }

  if (/<[^>]+>/.test(uri)) {
    return {
      source: key,
      reason: "PLACEHOLDER_BRACKETS",
      hint: `Your ${key} secret still contains angle-bracket placeholder text (like <password>). Replace it with your actual URL-encoded database password.`,
    };
  }

  if (/\s/.test(uri)) {
    return {
      source: key,
      reason: "CONTAINS_WHITESPACE",
      hint: `Your ${key} secret contains spaces or line breaks. Paste the connection string on a single line with no spaces.`,
    };
  }

  const afterScheme = uri.replace(/^mongodb(?:\+srv)?:\/\//i, "");
  const authorityPart = afterScheme.split(/[/?#]/)[0] || "";
  const atCount = (authorityPart.match(/@/g) || []).length;
  if (atCount > 1) {
    return {
      source: key,
      reason: "UNENCODED_AT_SIGN",
      hint: `Your ${key} password appears to contain an unencoded '@' character. Replace '@' in the password with '%40'.`,
    };
  }

  if (/URI malformed|unescaped|invalid port|invalid connection string|cannot contain/i.test(msg)) {
    return {
      source: key,
      reason: "MALFORMED_URI",
      hint: `Your ${key} connection string could not be parsed. URL-encode any special characters in the password (such as @, :, /, ?, #, %, [, ]) and remove any extra text.`,
    };
  }

  if (/option .* is not supported|invalid .* option|srv uri does not support/i.test(msg)) {
    return {
      source: key,
      reason: "UNSUPPORTED_OPTION",
      hint: `Your ${key} connection string includes an unsupported query parameter or option for this MongoDB driver.`,
    };
  }

  return {
    source: key,
    reason: "PARSE_ERROR",
    hint: `Your ${key} format is invalid. It must be a valid mongodb+srv:// or mongodb:// connection string with no extra text or quotes.`,
  };
};

const createError = (code, message, status) => {
  const error = new Error(message);
  error.code = code;
  if (status) error.status = status;
  return error;
};

const dbNotConfiguredError = () =>
  createError(
    "DB_NOT_CONFIGURED",
    "Cloud MongoDB is not configured. Set DATABASE_URL in your environment variables and redeploy.",
    503
  );

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const extractDbName = (uri) => {
  if (process.env.MONGODB_DB?.trim()) return process.env.MONGODB_DB.trim();
  try {
    const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
    if (match && match[1]) {
      const name = decodeURIComponent(match[1]).trim();
      if (name) return name;
    }
  } catch {
    // fallback below
  }
  return "securevote";
};

const globalStore = (globalThis.__securevoteMongo ||= {
  clientPromise: null,
  dbName: null,
  indexesReady: false,
  transactionsSupported: null,
  uri: null,
});

const ensureIndexes = async (db, { force = false } = {}) => {
  if (globalStore.indexesReady && !force) return;
  await Promise.all([
    db.collection(COLLECTIONS.voter).createIndex({ phone: 1 }, { unique: true }),
    db.collection(COLLECTIONS.voter).createIndex({ secretCode: 1 }, { unique: true }),
    db.collection(COLLECTIONS.voter).createIndex({ createdAt: -1 }),
    db.collection(COLLECTIONS.voter).createIndex({ status: 1, hasVoted: 1, createdAt: -1 }),
    db.collection(COLLECTIONS.voter).createIndex({ status: 1, hasVoted: -1, votedAt: -1, name: 1 }),
    db.collection(COLLECTIONS.voter).createIndex({ status: 1, accessRevoked: 1, hasVoted: 1 }),
    db.collection(COLLECTIONS.voter).createIndex({ hasVoted: 1, accessRevoked: 1 }),
    db.collection(COLLECTIONS.voter).createIndex({ hasVoted: 1, status: 1 }),
    db.collection(COLLECTIONS.voter).createIndex({ name: 1 }),
    db.collection(COLLECTIONS.election).createIndex({ status: 1, createdAt: -1 }),
    db.collection(COLLECTIONS.position).createIndex({ electionId: 1, title: 1 }, { unique: true }),
    db.collection(COLLECTIONS.position).createIndex({ electionId: 1, order: 1 }),
    db.collection(COLLECTIONS.candidate).createIndex({ electionId: 1 }),
    db.collection(COLLECTIONS.candidate).createIndex({ electionId: 1, position: 1 }),
    db
      .collection(COLLECTIONS.vote)
      .createIndex({ voterId: 1, electionId: 1, position: 1 }, { unique: true }),
    db.collection(COLLECTIONS.vote).createIndex({ electionId: 1, candidateId: 1 }),
    db.collection(COLLECTIONS.vote).createIndex({ electionId: 1, candidateId: 1, position: 1 }),
    db.collection(COLLECTIONS.vote).createIndex({ electionId: 1, position: 1, voterId: 1 }),
    db.collection(COLLECTIONS.vote).createIndex({ voterId: 1, electionId: 1 }),
    db.collection(COLLECTIONS.admin).createIndex({ username: 1 }, { unique: true }),
    db.collection(COLLECTIONS.role).createIndex({ name: 1 }, { unique: true }),
    db.collection(COLLECTIONS.adminSession).createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection(COLLECTIONS.adminSession).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection(COLLECTIONS.adminSession).createIndex({ adminId: 1 }),
    db.collection(COLLECTIONS.voterSession).createIndex({ voterId: 1 }, { unique: true }),
    db.collection(COLLECTIONS.voterSession).createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection(COLLECTIONS.voterSession).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection(COLLECTIONS.voterSession).createIndex({ expiresAt: 1, voterId: 1 }),
    db.collection(COLLECTIONS.auditLog).createIndex({ createdAt: -1 }),
    db.collection(COLLECTIONS.auditLog).createIndex({ seq: -1 }),
    db.collection(COLLECTIONS.auditLog).createIndex({ event: 1, createdAt: -1 }),
    db.collection(COLLECTIONS.smsBroadcast).createIndex({ createdAt: -1 }),
    db.collection(COLLECTIONS.smsDeliveryLog).createIndex({ createdAt: -1 }),
    db.collection(COLLECTIONS.smsDeliveryLog).createIndex({ messageId: 1 }),
    db.collection(COLLECTIONS.smsDeliveryLog).createIndex({ phone: 1, createdAt: -1 }),
    db.collection(COLLECTIONS.smsJob).createIndex({ jobKey: 1 }, { unique: true }),
    db.collection(COLLECTIONS.smsJob).createIndex({ status: 1, nextAttemptAt: 1 }),
    db.collection(COLLECTIONS.setting).createIndex({ singleton: 1 }, { unique: true }),
    db.collection(COLLECTIONS.authorizedDevice).createIndex(
      { tokenHash: 1 },
      { unique: true, partialFilterExpression: { tokenHash: { $type: "string" } } }
    ),
    db.collection(COLLECTIONS.authorizedDevice).createIndex(
      { enrollmentCodeHash: 1 },
      { unique: true, partialFilterExpression: { enrollmentCodeHash: { $type: "string" } } }
    ),
    db.collection(COLLECTIONS.authorizedDevice).createIndex({ usedEnrollmentCodeHash: 1 }),
    db.collection(COLLECTIONS.authorizedDevice).createIndex({ status: 1, createdAt: -1 }),
    db.collection(COLLECTIONS.reconciliationReport).createIndex({ electionId: 1, generatedAt: -1 }),
    db.collection(COLLECTIONS.submissionEvent).createIndex({ outcome: 1, createdAt: -1 }),
    db.collection(COLLECTIONS.voterImportJob).createIndex({ createdAt: -1 }),
    db.collection(COLLECTIONS.voterImportJob).createIndex({ status: 1, updatedAt: -1 }),
    db.collection(COLLECTIONS.voterImportBatch).createIndex({ jobId: 1, batchIndex: 1 }, { unique: true }),
    db.collection(COLLECTIONS.voterImportBatch).createIndex({ status: 1, nextAttemptAt: 1, createdAt: 1 }),
    db.collection(COLLECTIONS.voterImportBatch).createIndex({ jobId: 1, status: 1 }),
  ]);
  globalStore.indexesReady = true;
};

const getConnection = async () => {
  const uri = getDatabaseUrl();
  if (!uri) {
    throw dbNotConfiguredError();
  }

  // If the URI changed between calls, reset the cached connection.
  if (globalStore.clientPromise && globalStore.uri !== uri) {
    try {
      const oldClient = await globalStore.clientPromise;
      await oldClient.close();
    } catch {
      // ignore close errors on reset
    }
    globalStore.clientPromise = null;
    globalStore.indexesReady = false;
    globalStore.transactionsSupported = null;
    globalStore.uri = null;
  }

  if (!globalStore.clientPromise) {
    let client;
    const isServerless = process.env.VERCEL === "1";
    const defaultMaxPool = isServerless ? 8 : 25;
    const defaultMinPool = isServerless ? 1 : 2;
    const maxPoolSize = Math.max(4, Number(process.env.MONGO_MAX_POOL_SIZE) || defaultMaxPool);
    const minPoolSize = Math.min(
      maxPoolSize,
      Math.max(0, Number(process.env.MONGO_MIN_POOL_SIZE) || defaultMinPool)
    );
    try {
      client = new MongoClient(uri, {
        maxPoolSize,
        minPoolSize,
        maxIdleTimeMS: 60_000,
        waitQueueTimeoutMS: 10_000,
        serverSelectionTimeoutMS: 8_000,
        connectTimeoutMS: 8_000,
        socketTimeoutMS: 45_000,
        retryWrites: true,
        retryReads: true,
      });
    } catch (err) {
      globalStore.uri = null;
      globalStore.clientPromise = null;
      globalStore.indexesReady = false;
      globalStore.transactionsSupported = null;
      throw err;
    }
    globalStore.uri = uri;
    globalStore.dbName = extractDbName(uri);
    globalStore.clientPromise = client.connect().catch((err) => {
      globalStore.uri = null;
      globalStore.clientPromise = null;
      globalStore.indexesReady = false;
      globalStore.transactionsSupported = null;
      throw err;
    });
  }

  const client = await globalStore.clientPromise;
  const db = client.db(globalStore.dbName);
  // Avoid firing 40+ createIndex calls on every serverless cold start.
  // Run `npm run db:indexes` during deploy, or set AUTO_CREATE_INDEXES=true to opt in.
  const shouldAutoIndex =
    process.env.AUTO_CREATE_INDEXES === "true" ||
    (process.env.VERCEL !== "1" && process.env.AUTO_CREATE_INDEXES !== "false");
  if (shouldAutoIndex && !globalStore.indexesReady) {
    if (!globalStore.indexesPromise) {
      globalStore.indexesPromise = ensureIndexes(db).catch((err) => {
        globalStore.indexesPromise = null;
        console.error("Background ensureIndexes failed:", err?.message || err);
      });
    }
  }
  return { client, db };
};

export const ensureDatabaseIndexes = async ({ force = false } = {}) => {
  const { db } = await getConnection();
  await ensureIndexes(db, { force });
  return true;
};

export const closeDatabaseConnection = async () => {
  if (globalStore.clientPromise) {
    const client = await globalStore.clientPromise;
    await client.close();
    globalStore.clientPromise = null;
    globalStore.indexesReady = false;
    globalStore.indexesPromise = null;
    globalStore.transactionsSupported = null;
    globalStore.uri = null;
  }
};

const toObjectIdFilterValue = (value) => {
  if (value instanceof ObjectId) return value;
  const str = String(value ?? "");
  if (ObjectId.isValid(str) && String(new ObjectId(str)) === str) {
    return new ObjectId(str);
  }
  return null;
};

const buildCondition = (field, condition) => {
  if (condition === undefined) return undefined;

  if (field === "id") {
    if (condition && typeof condition === "object" && !Array.isArray(condition) && !(condition instanceof Date)) {
      if ("in" in condition && Array.isArray(condition.in)) {
        const ids = condition.in.map(toObjectIdFilterValue).filter(Boolean);
        return { _id: { $in: ids } };
      }
      return { _id: { $in: [] } };
    }
    const oid = toObjectIdFilterValue(condition);
    return oid ? { _id: oid } : { _id: { $in: [] } };
  }

  if (condition === null || typeof condition !== "object" || condition instanceof Date) {
    return { [field]: condition };
  }

  const mongoCond = {};
  if ("in" in condition && Array.isArray(condition.in)) {
    mongoCond.$in = condition.in.map((v) =>
      v instanceof Date || typeof v === "boolean" || typeof v === "number" ? v : String(v ?? "")
    );
  }
  if ("contains" in condition) {
    mongoCond.$regex = escapeRegex(String(condition.contains ?? ""));
    mongoCond.$options = "i";
  }
  if ("lt" in condition) {
    mongoCond.$lt = condition.lt instanceof Date ? condition.lt : condition.lt;
  }
  if ("lte" in condition) {
    mongoCond.$lte = condition.lte instanceof Date ? condition.lte : condition.lte;
  }
  if ("gt" in condition) {
    mongoCond.$gt = condition.gt instanceof Date ? condition.gt : condition.gt;
  }
  if ("gte" in condition) {
    mongoCond.$gte = condition.gte instanceof Date ? condition.gte : condition.gte;
  }

  if (Object.keys(mongoCond).length === 0) {
    return { [field]: String(condition) };
  }
  return { [field]: mongoCond };
};

const toMongoFilter = (where) => {
  if (!where || typeof where !== "object") return {};
  const filter = {};
  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;
    if (key === "OR" && Array.isArray(condition)) {
      const clauses = condition
        .map((sub) => toMongoFilter(sub))
        .filter((part) => Object.keys(part).length > 0);
      if (clauses.length) filter.$or = clauses;
      continue;
    }
    const part = buildCondition(key, condition);
    if (!part) continue;
    Object.assign(filter, part);
  }
  return filter;
};

const toMongoSort = (orderBy) => {
  if (!orderBy) return undefined;
  const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
  const sort = {};
  for (const rule of rules) {
    for (const [field, dir] of Object.entries(rule)) {
      const target = field === "id" ? "_id" : field;
      sort[target] = String(dir).toLowerCase() === "desc" ? -1 : 1;
    }
  }
  return Object.keys(sort).length ? sort : undefined;
};

const serializeDoc = (doc, select) => {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  const normalized = {
    id: _id ? String(_id) : "",
    ...rest,
  };
  if (!select) return normalized;
  const out = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled) out[key] = normalized[key];
  }
  return out;
};

const mapMongoError = (error) => {
  if (error?.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0] || "field";
    return createError("P2002", `Unique constraint failed on field: ${field}`, 409);
  }
  return error;
};

const sanitizeDataForWrite = (data) => {
  const copy = {};
  for (const [key, value] of Object.entries(data || {})) {
    if (key === "id" || key === "_id" || value === undefined) continue;
    copy[key] = value;
  }
  return copy;
};

const DEFAULT_SETTINGS = {
  singleton: "system",
  darkMode: false,
  language: "English",
  auditLogging: true,
  voteConfirmation: true,
  ballotSessionMinutes: 15,
  deviceRestrictionEnabled: false,
  broadcastVisibilityMode: "live_results",
  smsSenderId: "SecureVote",
  arkeselPhoneBook: "SecureVote Voters",
};

const getCollection = async (name) => {
  const { db } = await getConnection();
  return db.collection(COLLECTIONS[name]);
};

const toMongoProjection = (select) => {
  if (!select || typeof select !== "object") return undefined;
  const projection = {};
  let hasField = false;
  let wantsId = false;
  for (const [key, enabled] of Object.entries(select)) {
    if (!enabled) continue;
    if (key === "id") {
      wantsId = true;
      projection._id = 1;
      hasField = true;
    } else {
      projection[key] = 1;
      hasField = true;
    }
  }
  if (!hasField) return undefined;
  if (!wantsId) projection._id = 0;
  return projection;
};

const runQueryList = async (collectionName, { where, orderBy, skip, take, select } = {}) => {
  const col = await getCollection(collectionName);
  const projection = toMongoProjection(select);
  const findOpts = projection ? { projection } : undefined;
  let cursor = col.find(toMongoFilter(where), findOpts);
  const sort = toMongoSort(orderBy);
  if (sort) cursor = cursor.sort(sort);
  if (typeof skip === "number" && skip > 0) cursor = cursor.skip(skip);
  if (typeof take === "number" && take >= 0) cursor = cursor.limit(take);
  const docs = await cursor.toArray();
  return docs.map((doc) => serializeDoc(doc, select));
};

const makeCrudClient = (session = null) => {
  const opts = session ? { session } : undefined;

  const client = {
    voter: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("voter");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findMany: async (args = {}) => runQueryList("voter", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("voter");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("voter");
        const now = new Date();
        const doc = {
          status: "Pending",
          hasVoted: false,
          accessRevoked: false,
          votedAt: null,
          signedOffAt: null,
          smsVerificationCode: null,
          smsStatus: "not_sent",
          smsSentAt: null,
          smsError: null,
          smsMessageId: null,
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      update: async ({ where, data }) => {
        const col = await getCollection("voter");
        try {
          const result = await col.findOneAndUpdate(
            toMongoFilter(where),
            { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
            { returnDocument: "after", ...opts }
          );
          if (!result) throw createError("P2025", "Voter not found", 404);
          return serializeDoc(result);
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("voter");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          opts
        );
        return { count: result.modifiedCount };
      },
      upsert: async ({ where, update, create }) => {
        const col = await getCollection("voter");
        const now = new Date();
        const filter = toMongoFilter(where);
        const existing = await col.findOne(filter, opts);
        if (existing) {
          return client.voter.update({ where: { id: String(existing._id) }, data: update });
        }
        try {
          const doc = {
            status: "Pending",
            hasVoted: false,
            accessRevoked: false,
            votedAt: null,
            signedOffAt: null,
            smsVerificationCode: null,
            smsStatus: "not_sent",
            smsSentAt: null,
            smsError: null,
            smsMessageId: null,
            ...sanitizeDataForWrite(create),
            createdAt: now,
            updatedAt: now,
          };
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      delete: async ({ where }) => {
        const col = await getCollection("voter");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Voter not found", 404);
        const voteCol = await getCollection("vote");
        await voteCol.deleteMany({ voterId: String(doc._id) }, opts);
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("voter");
        const filter = toMongoFilter(where);
        const targets = await col.find(filter, { projection: { _id: 1 }, ...opts }).toArray();
        const ids = targets.map((t) => String(t._id));
        if (!ids.length) return { count: 0 };
        const result = await col.deleteMany({ _id: { $in: targets.map((t) => t._id) } }, opts);
        const voteCol = await getCollection("vote");
        await voteCol.deleteMany({ voterId: { $in: ids } }, opts);
        return { count: result.deletedCount };
      },
      bulkUpsert: async (rows = []) => {
        if (!Array.isArray(rows) || rows.length === 0) {
          return { insertedCount: 0, updatedCount: 0, errorCount: 0, errors: [] };
        }
        const col = await getCollection("voter");
        const now = new Date();
        const ops = rows.map((row) => ({
          updateOne: {
            filter: { phone: String(row.phone) },
            update: {
              $set: {
                name: String(row.name),
                status: row.status === "Verified" ? "Verified" : "Pending",
                updatedAt: now,
              },
              $setOnInsert: {
                phone: String(row.phone),
                secretCode: String(row.secretCode),
                hasVoted: false,
                accessRevoked: false,
                votedAt: null,
                signedOffAt: null,
                smsVerificationCode: null,
                smsStatus: "not_sent",
                smsSentAt: null,
                smsError: null,
                smsMessageId: null,
                createdAt: now,
              },
            },
            upsert: true,
          },
        }));
        try {
          const result = await col.bulkWrite(ops, { ordered: false, ...opts });
          const insertedCount = result.upsertedCount || 0;
          const updatedCount = result.matchedCount || 0;
          return { insertedCount, updatedCount, errorCount: 0, errors: [] };
        } catch (err) {
          const res = err?.result;
          if (res && Array.isArray(err?.writeErrors)) {
            const insertedCount = res.nUpserted ?? res.upsertedCount ?? 0;
            const updatedCount = res.nMatched ?? res.matchedCount ?? 0;
            const errors = err.writeErrors.slice(0, 50).map((we) => ({
              index: we.index,
              phone: rows[we.index]?.phone || "",
              code: we.code,
              message: we.code === 11000 ? "Duplicate phone or access code conflict." : String(we.errmsg || "Write failed."),
            }));
            return { insertedCount, updatedCount, errorCount: err.writeErrors.length, errors };
          }
          throw mapMongoError(err);
        }
      },
    },

    election: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("election");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findFirst: async (args = {}) => {
        const rows = await runQueryList("election", { ...args, take: 1 });
        return rows[0] ?? null;
      },
      findMany: async (args = {}) => runQueryList("election", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("election");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("election");
        const now = new Date();
        const doc = {
          status: "draft",
          maxVotes: 1,
          allowWriteIn: false,
          candidates: [],
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      update: async ({ where, data }) => {
        const col = await getCollection("election");
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          { returnDocument: "after", ...opts }
        );
        if (!result) throw createError("P2025", "Election not found", 404);
        return serializeDoc(result);
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("election");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          opts
        );
        return { count: result.modifiedCount ?? 0 };
      },
      delete: async ({ where }) => {
        const col = await getCollection("election");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Election not found", 404);
        const electionId = String(doc._id);
        const [posCol, candCol, voteCol] = await Promise.all([
          getCollection("position"),
          getCollection("candidate"),
          getCollection("vote"),
        ]);
        await Promise.all([
          posCol.deleteMany({ electionId }, opts),
          candCol.deleteMany({ electionId }, opts),
          voteCol.deleteMany({ electionId }, opts),
        ]);
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("election");
        const filter = toMongoFilter(where);
        const targets = await col.find(filter, { projection: { _id: 1 }, ...opts }).toArray();
        if (!targets.length) return { count: 0 };
        const ids = targets.map((t) => String(t._id));
        const result = await col.deleteMany({ _id: { $in: targets.map((t) => t._id) } }, opts);
        const [posCol, candCol, voteCol] = await Promise.all([
          getCollection("position"),
          getCollection("candidate"),
          getCollection("vote"),
        ]);
        await Promise.all([
          posCol.deleteMany({ electionId: { $in: ids } }, opts),
          candCol.deleteMany({ electionId: { $in: ids } }, opts),
          voteCol.deleteMany({ electionId: { $in: ids } }, opts),
        ]);
        return { count: result.deletedCount };
      },
    },

    position: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("position");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findFirst: async (args = {}) => {
        const rows = await runQueryList("position", { ...args, take: 1 });
        return rows[0] ?? null;
      },
      findMany: async (args = {}) => runQueryList("position", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("position");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const electionOid = toObjectIdFilterValue(data.electionId);
        if (!electionOid) throw createError("P2003", "Election not found", 400);
        const electionCol = await getCollection("election");
        const exists = await electionCol.findOne({ _id: electionOid }, { projection: { _id: 1 }, ...opts });
        if (!exists) throw createError("P2003", "Election not found", 400);

        const col = await getCollection("position");
        const now = new Date();
        const doc = {
          description: "",
          maxCandidates: null,
          order: 0,
          ...sanitizeDataForWrite(data),
          electionId: String(data.electionId),
          createdAt: now,
          updatedAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      update: async ({ where, data }) => {
        const col = await getCollection("position");
        const sanitized = sanitizeDataForWrite(data);
        if (sanitized.electionId !== undefined) {
          sanitized.electionId = String(sanitized.electionId);
        }
        try {
          const result = await col.findOneAndUpdate(
            toMongoFilter(where),
            { $set: { ...sanitized, updatedAt: new Date() } },
            { returnDocument: "after", ...opts }
          );
          if (!result) throw createError("P2025", "Position not found", 404);
          return serializeDoc(result);
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      upsert: async ({ where, update, create }) => {
        const col = await getCollection("position");
        const existing = await col.findOne(toMongoFilter(where), opts);
        if (existing) {
          return client.position.update({ where: { id: String(existing._id) }, data: update });
        }
        return client.position.create({ data: create });
      },
      delete: async ({ where }) => {
        const col = await getCollection("position");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Position not found", 404);
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("position");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    candidate: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("candidate");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findMany: async (args = {}) => runQueryList("candidate", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("candidate");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const electionOid = toObjectIdFilterValue(data.electionId);
        if (!electionOid) throw createError("P2003", "Election not found", 400);
        const electionCol = await getCollection("election");
        const exists = await electionCol.findOne({ _id: electionOid }, { projection: { _id: 1 }, ...opts });
        if (!exists) throw createError("P2003", "Election not found", 400);

        const col = await getCollection("candidate");
        const now = new Date();
        const doc = {
          party: "Independent",
          color: "bg-emerald-600",
          ...sanitizeDataForWrite(data),
          electionId: String(data.electionId),
          createdAt: now,
          updatedAt: now,
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      update: async ({ where, data }) => {
        const col = await getCollection("candidate");
        const sanitized = sanitizeDataForWrite(data);
        if (sanitized.electionId !== undefined) {
          const electionOid = toObjectIdFilterValue(sanitized.electionId);
          if (!electionOid) throw createError("P2003", "Election not found", 400);
          const electionCol = await getCollection("election");
          const exists = await electionCol.findOne({ _id: electionOid }, { projection: { _id: 1 }, ...opts });
          if (!exists) throw createError("P2003", "Election not found", 400);
          sanitized.electionId = String(sanitized.electionId);
        }
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitized, updatedAt: new Date() } },
          { returnDocument: "after", ...opts }
        );
        if (!result) throw createError("P2025", "Candidate not found", 404);
        return serializeDoc(result);
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("candidate");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          opts
        );
        return { count: result.modifiedCount };
      },
      delete: async ({ where }) => {
        const col = await getCollection("candidate");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Candidate not found", 404);
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("candidate");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    vote: {
      findMany: async (args = {}) => runQueryList("vote", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("vote");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("vote");
        const doc = {
          position: data.position ?? "General",
          ...sanitizeDataForWrite(data),
          createdAt: new Date(),
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      createMany: async ({ data = [] } = {}) => {
        if (!Array.isArray(data) || data.length === 0) return [];
        const col = await getCollection("vote");
        const now = new Date();
        const docs = data.map((entry) => ({
          position: entry.position ?? "General",
          ...sanitizeDataForWrite(entry),
          createdAt: now,
        }));
        try {
          const result = await col.insertMany(docs, { ordered: true, ...opts });
          return docs.map((doc, idx) =>
            serializeDoc({ _id: result.insertedIds[idx], ...doc })
          );
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      groupBy: async ({ by = [], where, _count, _max } = {}) => {
        const col = await getCollection("vote");
        const pipeline = [];
        const match = toMongoFilter(where);
        if (Object.keys(match).length) pipeline.push({ $match: match });

        const groupId = {};
        for (const field of by) {
          groupId[field] = `$${field}`;
        }
        const groupStage = { _id: groupId };
        if (_count) groupStage.__countAll = { $sum: 1 };
        if (_max) {
          for (const [f, enabled] of Object.entries(_max)) {
            if (enabled) groupStage[`__max_${f}`] = { $max: `$${f}` };
          }
        }
        pipeline.push({ $group: groupStage });

        const rows = await col.aggregate(pipeline, opts).toArray();
        return rows.map((row) => {
          const entry = {};
          for (const field of by) entry[field] = row._id?.[field];
          if (_count) entry._count = { _all: row.__countAll || 0 };
          if (_max) {
            entry._max = {};
            for (const [f, enabled] of Object.entries(_max)) {
              if (enabled) entry._max[f] = row[`__max_${f}`] ?? null;
            }
          }
          return entry;
        });
      },
      countDistinctVoters: async ({ where } = {}) => {
        const col = await getCollection("vote");
        const match = { ...toMongoFilter(where), voterId: { $type: "string", $ne: "" } };
        const rows = await col
          .aggregate([{ $match: match }, { $group: { _id: "$voterId" } }, { $count: "total" }], {
            allowDiskUse: true,
            ...opts,
          })
          .toArray();
        return Number(rows[0]?.total || 0);
      },
      countDistinctVotersByElection: async ({ where } = {}) => {
        const col = await getCollection("vote");
        const match = {
          ...toMongoFilter(where),
          electionId: { $type: "string", $ne: "" },
          voterId: { $type: "string", $ne: "" },
        };
        const rows = await col
          .aggregate(
            [
              { $match: match },
              { $group: { _id: { electionId: "$electionId", voterId: "$voterId" } } },
              { $group: { _id: "$_id.electionId", count: { $sum: 1 } } },
            ],
            { allowDiskUse: true, ...opts }
          )
          .toArray();
        return rows.map((r) => ({ electionId: r._id, count: Number(r.count || 0) }));
      },
      countDistinctVotersByPosition: async ({ where } = {}) => {
        const col = await getCollection("vote");
        const match = {
          ...toMongoFilter(where),
          electionId: { $type: "string", $ne: "" },
          position: { $type: "string", $ne: "" },
          voterId: { $type: "string", $ne: "" },
        };
        const rows = await col
          .aggregate(
            [
              { $match: match },
              {
                $group: {
                  _id: {
                    electionId: "$electionId",
                    position: "$position",
                    voterId: "$voterId",
                  },
                },
              },
              {
                $group: {
                  _id: { electionId: "$_id.electionId", position: "$_id.position" },
                  count: { $sum: 1 },
                },
              },
            ],
            { allowDiskUse: true, ...opts }
          )
          .toArray();
        return rows.map((r) => ({
          electionId: r._id.electionId,
          position: r._id.position,
          count: Number(r.count || 0),
        }));
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("vote");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: sanitizeDataForWrite(data) },
          opts
        );
        return { count: result.modifiedCount };
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("vote");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    admin: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("admin");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findMany: async (args = {}) => runQueryList("admin", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("admin");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("admin");
        const now = new Date();
        const doc = {
          role: "Admin",
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      update: async ({ where, data }) => {
        const col = await getCollection("admin");
        try {
          const result = await col.findOneAndUpdate(
            toMongoFilter(where),
            { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
            { returnDocument: "after", ...opts }
          );
          if (!result) throw createError("P2025", "Admin not found", 404);
          return serializeDoc(result);
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      upsert: async ({ where, update, create }) => {
        const col = await getCollection("admin");
        const existing = await col.findOne(toMongoFilter(where), opts);
        if (existing) {
          const result = await col.findOneAndUpdate(
            { _id: existing._id },
            { $set: { ...sanitizeDataForWrite(update), updatedAt: new Date() } },
            { returnDocument: "after", ...opts }
          );
          return serializeDoc(result);
        }
        return client.admin.create({ data: create });
      },
      delete: async ({ where }) => {
        const col = await getCollection("admin");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Admin not found", 404);
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("admin");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    role: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("role");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findFirst: async (args = {}) => {
        const rows = await runQueryList("role", { ...args, take: 1 });
        return rows[0] ?? null;
      },
      findMany: async (args = {}) => runQueryList("role", args),
      count: async ({ where } = {}) => {
        const col = await getCollection("role");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("role");
        const now = new Date();
        const doc = {
          description: "",
          color: "indigo",
          permissions: [],
          isSystem: false,
          isLocked: false,
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      update: async ({ where, data }) => {
        const col = await getCollection("role");
        try {
          const result = await col.findOneAndUpdate(
            toMongoFilter(where),
            { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
            { returnDocument: "after", ...opts }
          );
          if (!result) throw createError("P2025", "Role not found", 404);
          return serializeDoc(result);
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      upsert: async ({ where, update, create }) => {
        const col = await getCollection("role");
        const existing = await col.findOne(toMongoFilter(where), opts);
        if (existing) {
          return client.role.update({ where: { id: String(existing._id) }, data: update });
        }
        return client.role.create({ data: create });
      },
      delete: async ({ where }) => {
        const col = await getCollection("role");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Role not found", 404);
        return serializeDoc(doc);
      },
    },

    adminSession: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("adminSession");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      create: async ({ data }) => {
        const col = await getCollection("adminSession");
        const now = new Date();
        const doc = {
          ...sanitizeDataForWrite(data),
          createdAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("adminSession");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    voterSession: {
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("voterSession");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findMany: async (args = {}) => runQueryList("voterSession", args),
      create: async ({ data }) => {
        const col = await getCollection("voterSession");
        const now = new Date();
        const doc = {
          ...sanitizeDataForWrite(data),
          lastActiveAt: data?.lastActiveAt instanceof Date ? data.lastActiveAt : now,
          createdAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      update: async ({ where, data }) => {
        const col = await getCollection("voterSession");
        try {
          const result = await col.findOneAndUpdate(
            toMongoFilter(where),
            { $set: sanitizeDataForWrite(data) },
            { returnDocument: "after", ...opts }
          );
          if (!result) throw createError("P2025", "Voter session not found", 404);
          return serializeDoc(result);
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("voterSession");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    auditLog: {
      findMany: async (args = {}) => runQueryList("auditLog", args),
      findFirst: async (args = {}) => {
        const rows = await runQueryList("auditLog", { ...args, take: 1 });
        return rows[0] ?? null;
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("auditLog");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("auditLog");
        const doc = {
          ...sanitizeDataForWrite(data),
          createdAt: data?.createdAt instanceof Date ? data.createdAt : new Date(),
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      createMany: async ({ data = [] } = {}) => {
        if (!Array.isArray(data) || data.length === 0) return { count: 0 };
        const col = await getCollection("auditLog");
        const now = new Date();
        const docs = data.map((entry) => ({
          ...sanitizeDataForWrite(entry),
          createdAt: entry?.createdAt instanceof Date ? entry.createdAt : now,
        }));
        const result = await col.insertMany(docs, { ordered: false, ...opts });
        return { count: result.insertedCount };
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("auditLog");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    smsBroadcast: {
      findMany: async (args = {}) => runQueryList("smsBroadcast", args),
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("smsBroadcast");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("smsBroadcast");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("smsBroadcast");
        const doc = {
          ...sanitizeDataForWrite(data),
          createdAt: new Date(),
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      update: async ({ where, data }) => {
        const col = await getCollection("smsBroadcast");
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          { ...opts, returnDocument: "after" }
        );
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) {
          const err = new Error("Record not found.");
          err.code = "P2025";
          throw err;
        }
        return serializeDoc(doc);
      },
      delete: async ({ where }) => {
        const col = await getCollection("smsBroadcast");
        const result = await col.findOneAndDelete(toMongoFilter(where), opts);
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) {
          const err = new Error("Record not found.");
          err.code = "P2025";
          throw err;
        }
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("smsBroadcast");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    smsDeliveryLog: {
      findMany: async (args = {}) => runQueryList("smsDeliveryLog", args),
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("smsDeliveryLog");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("smsDeliveryLog");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("smsDeliveryLog");
        const doc = {
          ...sanitizeDataForWrite(data),
          createdAt: new Date(),
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      update: async ({ where, data }) => {
        const col = await getCollection("smsDeliveryLog");
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          { ...opts, returnDocument: "after" }
        );
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) {
          const err = new Error("Record not found.");
          err.code = "P2025";
          throw err;
        }
        return serializeDoc(doc);
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("smsDeliveryLog");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          opts
        );
        return { count: result.modifiedCount };
      },
      delete: async ({ where }) => {
        const col = await getCollection("smsDeliveryLog");
        const result = await col.findOneAndDelete(toMongoFilter(where), opts);
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) {
          const err = new Error("Record not found.");
          err.code = "P2025";
          throw err;
        }
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("smsDeliveryLog");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    smsJob: {
      findMany: async (args = {}) => runQueryList("smsJob", args),
      findFirst: async (args = {}) => {
        const rows = await runQueryList("smsJob", { ...args, take: 1 });
        return rows[0] ?? null;
      },
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("smsJob");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("smsJob");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("smsJob");
        const now = new Date();
        const doc = {
          status: "pending",
          attempts: 0,
          maxAttempts: 5,
          nextAttemptAt: now,
          lockedAt: null,
          lockedBy: null,
          lastError: null,
          completedAt: null,
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (error) {
          throw mapMongoError(error);
        }
      },
      upsert: async ({ where, update = {}, create = {} }) => {
        const col = await getCollection("smsJob");
        const filter = toMongoFilter(where);
        const now = new Date();
        const safeUpdate = sanitizeDataForWrite(update);
        const safeCreate = {
          status: "pending",
          attempts: 0,
          maxAttempts: 5,
          nextAttemptAt: now,
          lockedAt: null,
          lockedBy: null,
          lastError: null,
          completedAt: null,
          ...sanitizeDataForWrite(create),
        };
        const insertOnly = {};
        for (const [k, v] of Object.entries(safeCreate)) {
          if (!(k in safeUpdate)) insertOnly[k] = v;
        }
        const updateDoc = {
          $set: { ...safeUpdate, updatedAt: now },
          $setOnInsert: { ...insertOnly, createdAt: now },
        };
        const result = await col.findOneAndUpdate(filter, updateDoc, {
          upsert: true,
          returnDocument: "after",
          ...opts,
        });
        const doc = result?.value !== undefined ? result.value : result;
        return serializeDoc(doc);
      },
      update: async ({ where, data }) => {
        const col = await getCollection("smsJob");
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          { ...opts, returnDocument: "after" }
        );
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) {
          const err = new Error("Record not found.");
          err.code = "P2025";
          throw err;
        }
        return serializeDoc(doc);
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("smsJob");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          opts
        );
        return { count: result.modifiedCount };
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("smsJob");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
      claimNextJob: async ({ workerId, now = new Date(), staleBefore } = {}) => {
        const col = await getCollection("smsJob");
        const filter = staleBefore
          ? {
              $or: [
                { status: "pending", nextAttemptAt: { $lte: now } },
                { status: "processing", lockedAt: { $lte: staleBefore } },
              ],
            }
          : { status: "pending", nextAttemptAt: { $lte: now } };
        const result = await col.findOneAndUpdate(
          filter,
          {
            $set: { status: "processing", lockedAt: now, lockedBy: workerId || "worker", updatedAt: now },
            $inc: { attempts: 1 },
          },
          {
            sort: { nextAttemptAt: 1, createdAt: 1 },
            returnDocument: "after",
            ...opts,
          }
        );
        const doc = result?.value !== undefined ? result.value : result;
        return serializeDoc(doc);
      },
    },

    setting: {
      upsert: async ({ where, update, create }) => {
        const col = await getCollection("setting");
        const filter = toMongoFilter(where);
        const now = new Date();
        const safeUpdate = sanitizeDataForWrite(update);
        const safeCreate = {
          ...DEFAULT_SETTINGS,
          ...sanitizeDataForWrite(create),
        };
        const insertOnly = {};
        for (const [k, v] of Object.entries(safeCreate)) {
          if (!(k in safeUpdate)) insertOnly[k] = v;
        }
        const updateDoc = {
          $set: { ...safeUpdate, updatedAt: now },
          $setOnInsert: insertOnly,
        };
        const result = await col.findOneAndUpdate(filter, updateDoc, {
          upsert: true,
          returnDocument: "after",
          ...opts,
        });
        return serializeDoc(result);
      },
    },

    authorizedDevice: {
      findMany: async (args = {}) => runQueryList("authorizedDevice", args),
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("authorizedDevice");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findFirst: async ({ where, orderBy, select } = {}) => {
        const col = await getCollection("authorizedDevice");
        const options = { ...opts };
        const sort = toMongoSort(orderBy);
        if (sort) options.sort = sort;
        const doc = await col.findOne(toMongoFilter(where), options);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("authorizedDevice");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("authorizedDevice");
        const now = new Date();
        const doc = {
          notes: "",
          status: "pending",
          autoApproveOnEnroll: false,
          enrolledAt: null,
          enrolledIp: null,
          lastSeenAt: null,
          lastIp: null,
          userAgentHint: "",
          registeredBy: "",
          approvedBy: null,
          approvedAt: null,
          revokedAt: null,
          tokenIssuedAt: null,
          enrollmentExpiresAt: null,
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        if (doc.tokenHash === null || doc.tokenHash === undefined) delete doc.tokenHash;
        if (doc.enrollmentCodeHash === null || doc.enrollmentCodeHash === undefined) {
          delete doc.enrollmentCodeHash;
        }
        if (doc.usedEnrollmentCodeHash === null || doc.usedEnrollmentCodeHash === undefined) {
          delete doc.usedEnrollmentCodeHash;
        }
        try {
          const result = await col.insertOne(doc, opts);
          return serializeDoc({ _id: result.insertedId, ...doc });
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      update: async ({ where, data }) => {
        const col = await getCollection("authorizedDevice");
        const rawSet = sanitizeDataForWrite(data);
        const $set = { updatedAt: new Date() };
        const $unset = {};
        for (const [key, value] of Object.entries(rawSet)) {
          if (
            (key === "tokenHash" ||
              key === "enrollmentCodeHash" ||
              key === "usedEnrollmentCodeHash") &&
            value === null
          ) {
            $unset[key] = "";
          } else {
            $set[key] = value;
          }
        }
        const updateOp = Object.keys($unset).length ? { $set, $unset } : { $set };
        try {
          const result = await col.findOneAndUpdate(
            toMongoFilter(where),
            updateOp,
            { returnDocument: "after", ...opts }
          );
          if (!result) throw createError("P2025", "Authorized device not found", 404);
          return serializeDoc(result);
        } catch (err) {
          throw mapMongoError(err);
        }
      },
      delete: async ({ where }) => {
        const col = await getCollection("authorizedDevice");
        const doc = await col.findOneAndDelete(toMongoFilter(where), opts);
        if (!doc) throw createError("P2025", "Authorized device not found", 404);
        return serializeDoc(doc);
      },
    },

    reconciliationReport: {
      findMany: async (args = {}) => runQueryList("reconciliationReport", args),
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("reconciliationReport");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findFirst: async ({ where, orderBy, select } = {}) => {
        const col = await getCollection("reconciliationReport");
        const options = { ...opts };
        const sort = toMongoSort(orderBy);
        if (sort) options.sort = sort;
        const doc = await col.findOne(toMongoFilter(where), options);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("reconciliationReport");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("reconciliationReport");
        const now = new Date();
        const doc = {
          ...sanitizeDataForWrite(data),
          generatedAt: data?.generatedAt instanceof Date ? data.generatedAt : now,
          createdAt: now,
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("reconciliationReport");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    submissionEvent: {
      findMany: async (args = {}) => runQueryList("submissionEvent", args),
      findFirst: async ({ where, orderBy, select } = {}) => {
        const col = await getCollection("submissionEvent");
        const options = { ...opts };
        const sort = toMongoSort(orderBy);
        if (sort) options.sort = sort;
        const doc = await col.findOne(toMongoFilter(where), options);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("submissionEvent");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("submissionEvent");
        const doc = {
          ...sanitizeDataForWrite(data),
          createdAt: data?.createdAt instanceof Date ? data.createdAt : new Date(),
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("submissionEvent");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    voterImportJob: {
      findMany: async (args = {}) => runQueryList("voterImportJob", args),
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("voterImportJob");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      findFirst: async ({ where, orderBy, select } = {}) => {
        const col = await getCollection("voterImportJob");
        const options = { ...opts };
        const sort = toMongoSort(orderBy);
        if (sort) options.sort = sort;
        const doc = await col.findOne(toMongoFilter(where), options);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("voterImportJob");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      create: async ({ data }) => {
        const col = await getCollection("voterImportJob");
        const now = new Date();
        const doc = {
          status: "uploading",
          fileName: "voters.csv",
          defaultStatus: "Verified",
          totalExpected: 0,
          totalBatches: 0,
          receivedBatches: 0,
          processedBatches: 0,
          processedCount: 0,
          insertedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          duplicateCount: 0,
          errorCount: 0,
          errorsPreview: [],
          lastError: null,
          stopRequested: false,
          cancelRequested: false,
          stoppedBy: null,
          stoppedAt: null,
          cancelledBy: null,
          cancelledAt: null,
          resumedBy: null,
          resumedAt: null,
          createdBy: "",
          startedAt: null,
          completedAt: null,
          ...sanitizeDataForWrite(data),
          createdAt: now,
          updatedAt: now,
        };
        const result = await col.insertOne(doc, opts);
        return serializeDoc({ _id: result.insertedId, ...doc });
      },
      update: async ({ where, data }) => {
        const col = await getCollection("voterImportJob");
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          { returnDocument: "after", ...opts }
        );
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) throw createError("P2025", "Import job not found", 404);
        return serializeDoc(doc);
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("voterImportJob");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
    },

    voterImportBatch: {
      findMany: async (args = {}) => runQueryList("voterImportBatch", args),
      findUnique: async ({ where, select } = {}) => {
        const col = await getCollection("voterImportBatch");
        const doc = await col.findOne(toMongoFilter(where), opts);
        return serializeDoc(doc, select);
      },
      count: async ({ where } = {}) => {
        const col = await getCollection("voterImportBatch");
        return col.countDocuments(toMongoFilter(where), opts);
      },
      upsert: async ({ where, update = {}, create = {} }) => {
        const col = await getCollection("voterImportBatch");
        const now = new Date();
        const safeUpdate = sanitizeDataForWrite(update);
        const safeCreate = {
          status: "pending",
          rows: [],
          attempts: 0,
          maxAttempts: 4,
          nextAttemptAt: now,
          lockedAt: null,
          lockedBy: null,
          insertedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          duplicateCount: 0,
          errorCount: 0,
          errors: [],
          lastError: null,
          completedAt: null,
          ...sanitizeDataForWrite(create),
        };
        const insertOnly = {};
        for (const [k, v] of Object.entries(safeCreate)) {
          if (!(k in safeUpdate)) insertOnly[k] = v;
        }
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          {
            $set: { ...safeUpdate, updatedAt: now },
            $setOnInsert: { ...insertOnly, createdAt: now },
          },
          { upsert: true, returnDocument: "after", ...opts }
        );
        const doc = result?.value !== undefined ? result.value : result;
        return serializeDoc(doc);
      },
      update: async ({ where, data }) => {
        const col = await getCollection("voterImportBatch");
        const result = await col.findOneAndUpdate(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          { returnDocument: "after", ...opts }
        );
        const doc = result?.value !== undefined ? result.value : result;
        if (!doc) throw createError("P2025", "Import batch not found", 404);
        return serializeDoc(doc);
      },
      updateMany: async ({ where, data } = {}) => {
        const col = await getCollection("voterImportBatch");
        const result = await col.updateMany(
          toMongoFilter(where),
          { $set: { ...sanitizeDataForWrite(data), updatedAt: new Date() } },
          opts
        );
        return { count: result.modifiedCount };
      },
      deleteMany: async ({ where } = {}) => {
        const col = await getCollection("voterImportBatch");
        const result = await col.deleteMany(toMongoFilter(where), opts);
        return { count: result.deletedCount };
      },
      claimNextBatch: async ({ workerId, now = new Date(), staleBefore, jobId, excludeJobIds = [] } = {}) => {
        const col = await getCollection("voterImportBatch");
        const statusClause = staleBefore
          ? {
              $or: [
                { status: "pending", nextAttemptAt: { $lte: now } },
                { status: "processing", lockedAt: { $lte: staleBefore } },
              ],
            }
          : { status: "pending", nextAttemptAt: { $lte: now } };
        const filter = jobId
          ? { jobId: String(jobId), ...statusClause }
          : Array.isArray(excludeJobIds) && excludeJobIds.length > 0
            ? { jobId: { $nin: excludeJobIds.map(String) }, ...statusClause }
            : statusClause;
        const result = await col.findOneAndUpdate(
          filter,
          {
            $set: { status: "processing", lockedAt: now, lockedBy: workerId || "import-worker", updatedAt: now },
            $inc: { attempts: 1 },
          },
          {
            sort: { nextAttemptAt: 1, createdAt: 1, batchIndex: 1 },
            returnDocument: "after",
            ...opts,
          }
        );
        const doc = result?.value !== undefined ? result.value : result;
        return serializeDoc(doc);
      },
    },

    $transaction: async (input) => {
      if (Array.isArray(input)) {
        return Promise.all(input);
      }
      if (typeof input === "function") {
        if (globalStore.transactionsSupported === false) {
          return input(makeCrudClient(null));
        }
        const { client: mongoClient } = await getConnection();
        const activeSession = mongoClient.startSession();
        try {
          let txResult;
          await activeSession.withTransaction(
            async () => {
              txResult = await input(makeCrudClient(activeSession));
            },
            {
              readPreference: "primary",
              maxCommitTimeMS: 10_000,
            }
          );
          globalStore.transactionsSupported = true;
          return txResult;
        } catch (err) {
          // Graceful fallback if MongoDB deployment is standalone (no replica set)
          if (err?.code === 20 || /Transaction numbers are only allowed/i.test(String(err?.message))) {
            globalStore.transactionsSupported = false;
            return input(makeCrudClient(null));
          }
          throw err;
        } finally {
          await activeSession.endSession();
        }
      }
      throw new Error("Unsupported $transaction input");
    },

    $runCommandRaw: async (command) => {
      const { db } = await getConnection();
      return db.command(command);
    },

    $disconnect: async () => {
      if (globalStore.clientPromise) {
        const mongoClient = await globalStore.clientPromise;
        await mongoClient.close();
        globalStore.clientPromise = null;
        globalStore.indexesReady = false;
      }
    },
  };

  return client;
};

// ─── In-Memory Fallback Adapter (AI Studio runtime when no MongoDB URI is set) ───

const MEMORY_UNIQUE_INDEXES = {
  voter: [["phone"], ["secretCode"]],
  position: [["electionId", "title"]],
  vote: [["voterId", "electionId", "position"]],
  admin: [["username"]],
  role: [["name"]],
  adminSession: [["tokenHash"]],
  voterSession: [["voterId"], ["tokenHash"]],
  smsJob: [["jobKey"]],
  setting: [["singleton"]],
  authorizedDevice: [["tokenHash"], ["enrollmentCodeHash"]],
  voterImportBatch: [["jobId", "batchIndex"]],
};

const MEMORY_DEFAULT_FIELDS = {
  voter: () => ({
    status: "Pending",
    hasVoted: false,
    accessRevoked: false,
    votedAt: null,
    signedOffAt: null,
    smsVerificationCode: null,
    smsStatus: "not_sent",
    smsSentAt: null,
    smsError: null,
    smsMessageId: null,
  }),
  election: () => ({
    status: "draft",
    maxVotes: 1,
    allowWriteIn: false,
    candidates: [],
  }),
  position: () => ({
    description: "",
    maxCandidates: null,
    order: 0,
  }),
  candidate: () => ({
    party: "",
    color: "bg-emerald-600",
  }),
  vote: () => ({
    position: "General",
  }),
  admin: () => ({
    role: "Admin",
  }),
  role: () => ({
    description: "",
    color: "indigo",
    permissions: [],
    isSystem: false,
    isLocked: false,
  }),
  adminSession: () => ({}),
  voterSession: () => ({
    deviceId: null,
    deviceHint: "",
    createdIp: "",
    lastActiveAt: new Date(),
  }),
  auditLog: () => ({}),
  smsBroadcast: () => ({}),
  smsDeliveryLog: () => ({}),
  smsJob: () => ({
    status: "pending",
    attempts: 0,
    maxAttempts: 5,
    nextAttemptAt: new Date(),
    lockedAt: null,
    lockedBy: null,
    lastError: null,
    completedAt: null,
  }),
  setting: () => ({ ...DEFAULT_SETTINGS }),
  authorizedDevice: () => ({
    notes: "",
    status: "pending",
    autoApproveOnEnroll: false,
    tokenHash: null,
    tokenIssuedAt: null,
    enrollmentCodeHash: null,
    usedEnrollmentCodeHash: null,
    enrollmentExpiresAt: null,
    enrolledAt: null,
    enrolledIp: null,
    lastSeenAt: null,
    lastIp: null,
    userAgentHint: "",
    registeredBy: "",
    approvedBy: null,
    approvedAt: null,
    revokedAt: null,
  }),
  reconciliationReport: () => ({}),
  submissionEvent: () => ({
    electionIds: [],
  }),
  voterImportJob: () => ({
    status: "uploading",
    fileName: "voters.csv",
    defaultStatus: "Verified",
    totalExpected: 0,
    totalBatches: 0,
    receivedBatches: 0,
    processedBatches: 0,
    processedCount: 0,
    insertedCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    duplicateCount: 0,
    errorCount: 0,
    errorsPreview: [],
    lastError: null,
    stopRequested: false,
    cancelRequested: false,
    stoppedBy: null,
    stoppedAt: null,
    cancelledBy: null,
    cancelledAt: null,
    resumedBy: null,
    resumedAt: null,
    createdBy: "",
    startedAt: null,
    completedAt: null,
  }),
  voterImportBatch: () => ({
    status: "pending",
    rows: [],
    attempts: 0,
    maxAttempts: 4,
    nextAttemptAt: new Date(),
    lockedAt: null,
    lockedBy: null,
    insertedCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    duplicateCount: 0,
    errorCount: 0,
    errors: [],
    lastError: null,
    completedAt: null,
  }),
};

const cloneValue = (value) => {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(cloneValue);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneValue(v);
  }
  return out;
};

const getMemoryStore = () => {
  if (!globalThis.__securevoteMemoryDb) {
    const store = {};
    for (const key of Object.keys(COLLECTIONS)) {
      store[key] = [];
    }
    globalThis.__securevoteMemoryDb = store;
  }
  return globalThis.__securevoteMemoryDb;
};

const snapshotMemoryStore = (store) => {
  const snap = {};
  for (const [key, list] of Object.entries(store)) {
    snap[key] = list.map(cloneValue);
  }
  return snap;
};

const restoreMemoryStore = (store, snap) => {
  for (const [key, list] of Object.entries(snap)) {
    store[key] = list;
  }
};

const newHexId = () => randomBytes(12).toString("hex");

const valuesEqual = (a, b) => {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return false;
};

const toComparable = (v) => {
  if (v instanceof Date) return v.getTime();
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
};

const matchesCondition = (docValue, condition) => {
  if (condition === undefined) return true;
  if (condition === null || typeof condition !== "object" || condition instanceof Date) {
    return valuesEqual(docValue, condition);
  }
  if ("in" in condition && Array.isArray(condition.in)) {
    return condition.in.some((item) => valuesEqual(docValue, item));
  }
  if ("contains" in condition) {
    return String(docValue ?? "")
      .toLowerCase()
      .includes(String(condition.contains ?? "").toLowerCase());
  }
  if ("lt" in condition) {
    const lhs = toComparable(docValue);
    const rhs = toComparable(condition.lt);
    if (lhs === null || rhs === null || !(lhs < rhs)) return false;
  }
  if ("lte" in condition) {
    const lhs = toComparable(docValue);
    const rhs = toComparable(condition.lte);
    if (lhs === null || rhs === null || !(lhs <= rhs)) return false;
  }
  if ("gt" in condition) {
    const lhs = toComparable(docValue);
    const rhs = toComparable(condition.gt);
    if (lhs === null || rhs === null || !(lhs > rhs)) return false;
  }
  if ("gte" in condition) {
    const lhs = toComparable(docValue);
    const rhs = toComparable(condition.gte);
    if (lhs === null || rhs === null || !(lhs >= rhs)) return false;
  }
  return true;
};

const matchesWhere = (doc, where) => {
  if (!where || typeof where !== "object") return true;
  for (const [field, condition] of Object.entries(where)) {
    if (condition === undefined) continue;
    if (field === "OR" && Array.isArray(condition)) {
      if (!condition.some((sub) => matchesWhere(doc, sub))) return false;
      continue;
    }
    if (!matchesCondition(doc[field], condition)) return false;
  }
  return true;
};

const sortDocs = (docs, orderBy) => {
  if (!orderBy) return docs;
  const rules = (Array.isArray(orderBy) ? orderBy : [orderBy]).flatMap((rule) =>
    Object.entries(rule || {})
  );
  if (!rules.length) return docs;
  return [...docs].sort((a, b) => {
    for (const [field, dir] of rules) {
      const mul = String(dir).toLowerCase() === "desc" ? -1 : 1;
      const av = toComparable(a[field]);
      const bv = toComparable(b[field]);
      if (av === bv) continue;
      if (av === null) return 1 * mul;
      if (bv === null) return -1 * mul;
      if (typeof av === "string" || typeof bv === "string") {
        const cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return cmp * mul;
      } else {
        return (av < bv ? -1 : 1) * mul;
      }
    }
    return 0;
  });
};

const projectDoc = (doc, select) => {
  if (!doc) return null;
  if (!select) return cloneValue(doc);
  const out = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled) out[key] = cloneValue(doc[key]);
  }
  return out;
};

const checkUnique = (store, collectionName, candidateDoc, ignoreId = null) => {
  const indexes = MEMORY_UNIQUE_INDEXES[collectionName] || [];
  const rows = store[collectionName] || [];
  for (const fields of indexes) {
    // Match sparse/partial string unique semantics: skip when any indexed field is null/undefined.
    if (fields.some((f) => candidateDoc[f] === null || candidateDoc[f] === undefined)) {
      continue;
    }
    const conflict = rows.some((row) => {
      if (ignoreId !== null && row.id === ignoreId) return false;
      if (fields.some((f) => row[f] === null || row[f] === undefined)) return false;
      return fields.every((f) => valuesEqual(row[f], candidateDoc[f]));
    });
    if (conflict) {
      throw createError("P2002", `Unique constraint failed on field: ${fields[0]}`, 409);
    }
  }
};

const makeMemoryCrud = (store, name) => {
  const listFiltered = ({ where, orderBy, skip, take, select } = {}) => {
    let rows = (store[name] || []).filter((doc) => matchesWhere(doc, where));
    rows = sortDocs(rows, orderBy);
    if (typeof skip === "number" && skip > 0) rows = rows.slice(skip);
    if (typeof take === "number" && take >= 0) rows = rows.slice(0, take);
    return rows.map((doc) => projectDoc(doc, select));
  };

  const ensureElectionExists = (electionId) => {
    const exists = (store.election || []).some((e) => e.id === String(electionId ?? ""));
    if (!exists) throw createError("P2003", "Election not found", 400);
  };

  const createOne = (data, { enforceElectionFk = false, stringifyElectionId = false, withUpdatedAt = true } = {}) => {
    if (enforceElectionFk) ensureElectionExists(data?.electionId);
    const now = new Date();
    const defaults = MEMORY_DEFAULT_FIELDS[name] ? MEMORY_DEFAULT_FIELDS[name]() : {};
    const sanitized = sanitizeDataForWrite(data);
    if (stringifyElectionId && data?.electionId !== undefined) {
      sanitized.electionId = String(data.electionId);
    }
    const createdAt =
      sanitized.createdAt instanceof Date ? sanitized.createdAt : now;
    const doc = {
      id: newHexId(),
      ...defaults,
      ...cloneValue(sanitized),
      createdAt,
      ...(withUpdatedAt ? { updatedAt: now } : {}),
    };
    checkUnique(store, name, doc);
    store[name].push(doc);
    return cloneValue(doc);
  };

  const label = name.charAt(0).toUpperCase() + name.slice(1);

  return {
    findUnique: async ({ where, select } = {}) => {
      const found = (store[name] || []).find((doc) => matchesWhere(doc, where));
      return projectDoc(found || null, select);
    },
    findFirst: async (args = {}) => {
      const rows = listFiltered({ ...args, take: 1 });
      return rows[0] ?? null;
    },
    findMany: async (args = {}) => listFiltered(args),
    count: async ({ where } = {}) =>
      (store[name] || []).filter((doc) => matchesWhere(doc, where)).length,
    create: async ({ data } = {}) =>
      createOne(data, {
        enforceElectionFk: name === "position" || name === "candidate",
        stringifyElectionId: name === "position" || name === "candidate",
        withUpdatedAt: !["vote", "adminSession", "voterSession", "auditLog", "smsBroadcast", "smsDeliveryLog"].includes(name),
      }),
    createMany: async ({ data = [] } = {}) => {
      if (!Array.isArray(data) || data.length === 0) {
        return name === "vote" ? [] : { count: 0 };
      }
      if (name === "vote") {
        const snap = store.vote.map(cloneValue);
        try {
          const inserted = data.map((entry) =>
            createOne(entry, { withUpdatedAt: false })
          );
          return inserted;
        } catch (err) {
          store.vote = snap;
          throw err;
        }
      }
      for (const entry of data) {
        createOne(entry, { withUpdatedAt: false });
      }
      return { count: data.length };
    },
    update: async ({ where, data } = {}) => {
      const idx = (store[name] || []).findIndex((doc) => matchesWhere(doc, where));
      if (idx < 0) throw createError("P2025", `${label} not found`, 404);
      const sanitized = cloneValue(sanitizeDataForWrite(data));
      if (name === "position" && sanitized.electionId !== undefined) {
        sanitized.electionId = String(sanitized.electionId);
      }
      if (name === "candidate" && sanitized.electionId !== undefined) {
        ensureElectionExists(sanitized.electionId);
        sanitized.electionId = String(sanitized.electionId);
      }
      const next = {
        ...cloneValue(store[name][idx]),
        ...sanitized,
        updatedAt: new Date(),
      };
      checkUnique(store, name, next, store[name][idx].id);
      store[name][idx] = next;
      return cloneValue(next);
    },
    updateMany: async ({ where, data } = {}) => {
      const sanitized = cloneValue(sanitizeDataForWrite(data));
      let count = 0;
      const now = new Date();
      for (let i = 0; i < store[name].length; i += 1) {
        if (!matchesWhere(store[name][i], where)) continue;
        store[name][i] = {
          ...store[name][i],
          ...sanitized,
          ...(name !== "vote" ? { updatedAt: now } : {}),
        };
        count += 1;
      }
      return { count };
    },
    upsert: async ({ where, update, create } = {}) => {
      const idx = (store[name] || []).findIndex((doc) => matchesWhere(doc, where));
      if (idx >= 0) {
        const next = {
          ...cloneValue(store[name][idx]),
          ...cloneValue(sanitizeDataForWrite(update)),
          updatedAt: new Date(),
        };
        checkUnique(store, name, next, store[name][idx].id);
        store[name][idx] = next;
        return cloneValue(next);
      }
      return createOne(
        name === "setting" ? { ...DEFAULT_SETTINGS, ...where, ...create } : create,
        {
          enforceElectionFk: name === "position" || name === "candidate",
          stringifyElectionId: name === "position" || name === "candidate",
          withUpdatedAt: true,
        }
      );
    },
    delete: async ({ where } = {}) => {
      const idx = (store[name] || []).findIndex((doc) => matchesWhere(doc, where));
      if (idx < 0) throw createError("P2025", `${label} not found`, 404);
      const [removed] = store[name].splice(idx, 1);
      if (name === "voter") {
        store.vote = store.vote.filter((v) => v.voterId !== removed.id);
        store.voterSession = (store.voterSession || []).filter((s) => s.voterId !== removed.id);
      } else if (name === "election") {
        store.position = store.position.filter((p) => p.electionId !== removed.id);
        store.candidate = store.candidate.filter((c) => c.electionId !== removed.id);
        store.vote = store.vote.filter((v) => v.electionId !== removed.id);
      }
      return cloneValue(removed);
    },
    deleteMany: async ({ where } = {}) => {
      const targets = [];
      const kept = [];
      for (const doc of store[name] || []) {
        if (matchesWhere(doc, where)) targets.push(doc);
        else kept.push(doc);
      }
      store[name] = kept;
      if (targets.length && name === "voter") {
        const idSet = new Set(targets.map((t) => t.id));
        store.vote = store.vote.filter((v) => !idSet.has(v.voterId));
        store.voterSession = (store.voterSession || []).filter((s) => !idSet.has(s.voterId));
      } else if (targets.length && name === "election") {
        const idSet = new Set(targets.map((t) => t.id));
        store.position = store.position.filter((p) => !idSet.has(p.electionId));
        store.candidate = store.candidate.filter((c) => !idSet.has(c.electionId));
        store.vote = store.vote.filter((v) => !idSet.has(v.electionId));
      }
      return { count: targets.length };
    },
    groupBy: async ({ by = [], where, _count, _max } = {}) => {
      const rows = (store[name] || []).filter((doc) => matchesWhere(doc, where));
      const groups = new Map();
      for (const row of rows) {
        const keyObj = {};
        for (const field of by) keyObj[field] = row[field];
        const mapKey = JSON.stringify(keyObj);
        if (!groups.has(mapKey)) {
          groups.set(mapKey, {
            keyObj,
            count: 0,
            maxValues: {},
          });
        }
        const entry = groups.get(mapKey);
        entry.count += 1;
        if (_max) {
          for (const [f, enabled] of Object.entries(_max)) {
            if (!enabled) continue;
            const cur = entry.maxValues[f];
            const val = row[f];
            if (cur === undefined || cur === null) {
              entry.maxValues[f] = val ?? null;
            } else if (val !== undefined && val !== null && toComparable(val) > toComparable(cur)) {
              entry.maxValues[f] = val;
            }
          }
        }
      }
      return Array.from(groups.values()).map((entry) => {
        const out = { ...entry.keyObj };
        if (_count) out._count = { _all: entry.count };
        if (_max) {
          out._max = {};
          for (const [f, enabled] of Object.entries(_max)) {
            if (enabled) out._max[f] = cloneValue(entry.maxValues[f] ?? null);
          }
        }
        return out;
      });
    },
    ...(name === "vote"
      ? {
          countDistinctVoters: async ({ where } = {}) => {
            const set = new Set();
            for (const row of store.vote || []) {
              if (row.voterId && matchesWhere(row, where)) set.add(row.voterId);
            }
            return set.size;
          },
          countDistinctVotersByElection: async ({ where } = {}) => {
            const map = new Map();
            for (const row of store.vote || []) {
              if (!row.electionId || !row.voterId || !matchesWhere(row, where)) continue;
              if (!map.has(row.electionId)) map.set(row.electionId, new Set());
              map.get(row.electionId).add(row.voterId);
            }
            return Array.from(map.entries(), ([electionId, set]) => ({
              electionId,
              count: set.size,
            }));
          },
          countDistinctVotersByPosition: async ({ where } = {}) => {
            const map = new Map();
            for (const row of store.vote || []) {
              if (!row.electionId || !row.position || !row.voterId || !matchesWhere(row, where)) continue;
              const key = `${row.electionId}\0${row.position}`;
              if (!map.has(key)) map.set(key, { electionId: row.electionId, position: row.position, set: new Set() });
              map.get(key).set.add(row.voterId);
            }
            return Array.from(map.values()).map((entry) => ({
              electionId: entry.electionId,
              position: entry.position,
              count: entry.set.size,
            }));
          },
        }
      : {}),
  };
};

const makeMemoryClient = () => {
  const store = getMemoryStore();
  const client = {};
  for (const key of Object.keys(COLLECTIONS)) {
    client[key] = makeMemoryCrud(store, key);
  }
  client.smsJob.claimNextJob = async ({ workerId, now = new Date(), staleBefore } = {}) => {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    const staleMs = staleBefore ? (staleBefore instanceof Date ? staleBefore.getTime() : Number(staleBefore)) : null;
    const candidates = (store.smsJob || [])
      .filter((job) => {
        if (job.status === "pending") {
          const nextMs = job.nextAttemptAt instanceof Date ? job.nextAttemptAt.getTime() : 0;
          return nextMs <= nowMs;
        }
        if (staleMs !== null && job.status === "processing") {
          const lockedMs = job.lockedAt instanceof Date ? job.lockedAt.getTime() : 0;
          return lockedMs <= staleMs;
        }
        return false;
      })
      .sort((a, b) => {
        const na = a.nextAttemptAt instanceof Date ? a.nextAttemptAt.getTime() : 0;
        const nb = b.nextAttemptAt instanceof Date ? b.nextAttemptAt.getTime() : 0;
        if (na !== nb) return na - nb;
        const ca = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
        const cb = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
        return ca - cb;
      });
    const picked = candidates[0];
    if (!picked) return null;
    picked.status = "processing";
    picked.lockedAt = new Date(nowMs);
    picked.lockedBy = workerId || "worker";
    picked.attempts = (picked.attempts || 0) + 1;
    picked.updatedAt = new Date(nowMs);
    return cloneValue(picked);
  };
  client.voter.bulkUpsert = async (rows = []) => {
    if (!Array.isArray(rows) || rows.length === 0) {
      return { insertedCount: 0, updatedCount: 0, errorCount: 0, errors: [] };
    }
    const list = store.voter || (store.voter = []);
    const byPhone = new Map();
    const usedCodes = new Set();
    for (let i = 0; i < list.length; i += 1) {
      byPhone.set(list[i].phone, i);
      if (list[i].secretCode) usedCodes.add(list[i].secretCode);
    }
    const now = new Date();
    let insertedCount = 0;
    let updatedCount = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const phone = String(row.phone);
      const name = String(row.name);
      const status = row.status === "Verified" ? "Verified" : "Pending";
      const existingIdx = byPhone.get(phone);
      if (existingIdx !== undefined) {
        list[existingIdx] = {
          ...list[existingIdx],
          name,
          status,
          updatedAt: now,
        };
        updatedCount += 1;
      } else {
        const secretCode = String(row.secretCode);
        if (usedCodes.has(secretCode)) {
          errors.push({
            index: i,
            phone,
            code: 11000,
            message: "Duplicate access code conflict.",
          });
          continue;
        }
        const doc = {
          id: newHexId(),
          ...MEMORY_DEFAULT_FIELDS.voter(),
          name,
          phone,
          status,
          secretCode,
          createdAt: now,
          updatedAt: now,
        };
        byPhone.set(phone, list.length);
        usedCodes.add(secretCode);
        list.push(doc);
        insertedCount += 1;
      }
    }
    return { insertedCount, updatedCount, errorCount: errors.length, errors };
  };
  client.voterImportBatch.claimNextBatch = async ({ workerId, now = new Date(), staleBefore, jobId, excludeJobIds = [] } = {}) => {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    const staleMs = staleBefore ? (staleBefore instanceof Date ? staleBefore.getTime() : Number(staleBefore)) : null;
    const excluded = new Set(Array.isArray(excludeJobIds) ? excludeJobIds.map(String) : []);
    const candidates = (store.voterImportBatch || [])
      .filter((batch) => {
        if (jobId && batch.jobId !== String(jobId)) return false;
        if (!jobId && excluded.size > 0 && excluded.has(String(batch.jobId))) return false;
        if (batch.status === "pending") {
          const nextMs = batch.nextAttemptAt instanceof Date ? batch.nextAttemptAt.getTime() : 0;
          return nextMs <= nowMs;
        }
        if (staleMs !== null && batch.status === "processing") {
          const lockedMs = batch.lockedAt instanceof Date ? batch.lockedAt.getTime() : 0;
          return lockedMs <= staleMs;
        }
        return false;
      })
      .sort((a, b) => {
        const na = a.nextAttemptAt instanceof Date ? a.nextAttemptAt.getTime() : 0;
        const nb = b.nextAttemptAt instanceof Date ? b.nextAttemptAt.getTime() : 0;
        if (na !== nb) return na - nb;
        return (a.batchIndex || 0) - (b.batchIndex || 0);
      });
    const picked = candidates[0];
    if (!picked) return null;
    picked.status = "processing";
    picked.lockedAt = new Date(nowMs);
    picked.lockedBy = workerId || "import-worker";
    picked.attempts = (picked.attempts || 0) + 1;
    picked.updatedAt = new Date(nowMs);
    return cloneValue(picked);
  };
  client.$transaction = async (input) => {
    if (Array.isArray(input)) {
      return Promise.all(input);
    }
    if (typeof input === "function") {
      const snapshot = snapshotMemoryStore(store);
      try {
        return await input(client);
      } catch (err) {
        restoreMemoryStore(store, snapshot);
        throw err;
      }
    }
    throw new Error("Unsupported $transaction input");
  };
  client.$runCommandRaw = async (command) => {
    if (command && command.ping) return { ok: 1 };
    return { ok: 1 };
  };
  client.$disconnect = async () => {};
  return client;
};

let warnedMemoryFallback = false;
const mongoClientInstance = makeCrudClient(null);
const memoryClientInstance = makeMemoryClient();

const getActiveClient = () => {
  if (hasExternalDatabaseUrl()) return mongoClientInstance;
  if (!warnedMemoryFallback) {
    warnedMemoryFallback = true;
    console.warn(
      "[AI Studio] No DATABASE_URL/MONGODB_URI configured — using in-memory database (data resets on restart)."
    );
  }
  return memoryClientInstance;
};

export const prisma = new Proxy(
  {},
  {
    get: (_target, prop) => {
      const active = getActiveClient();
      return active[prop];
    },
  }
);

