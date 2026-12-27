import net from "node:net";
import { randomUUID } from "node:crypto";

export const IP_ACCESS_DENIED_MESSAGE =
  "Access Denied: Voting is only permitted from an authorized network or IP address. Please contact the election administrator for assistance.";

export const IP_RESTRICTION_EMPTY_WARNING =
  "IP restriction is enabled, but no active authorized IP addresses or network ranges are configured. All voter access is currently blocked until at least one valid IP or CIDR range is added and enabled.";

export const MAX_ALLOWED_IP_RULES = 500;
const MAX_LABEL_LENGTH = 80;

/**
 * Safely resolve Express `trust proxy` setting.
 * - Explicit `TRUST_PROXY` env var always wins:
 *   - "false" | "0" | "off" -> false (direct TCP peer IP only; ignores X-Forwarded-For)
 *   - "true" -> 1 (never blindly trust unlimited proxy hops)
 *   - integer N -> trust N rightmost proxy hops (clamped to 10)
 *   - subnet/keyword string (e.g. "loopback, 10.0.0.0/8") -> passed through to proxy-addr
 * - In managed reverse-proxy runtimes (Cloud Run, Vercel, production), default to 1 hop
 *   so the proxy-appended client IP is used and spoofed left-hand X-Forwarded-For entries
 *   are discarded.
 * - On bare direct local connections, default to false so X-Forwarded-For cannot be spoofed.
 */
export const resolveTrustProxy = (env = process.env) => {
  const raw = env.TRUST_PROXY;
  if (raw !== undefined && String(raw).trim() !== "") {
    const trimmed = String(raw).trim();
    const lowered = trimmed.toLowerCase();
    if (lowered === "false" || lowered === "0" || lowered === "off") return false;
    if (lowered === "true") return 1;
    if (/^\d+$/.test(lowered)) return Math.min(Math.max(Number(lowered), 0), 10);
    return trimmed;
  }
  if (env.K_SERVICE || env.VERCEL || env.NODE_ENV === "production") {
    return 1;
  }
  return false;
};

const IPV4_MAPPED_PREFIX = 0xffffn << 32n;
const IPV4_MASK = 0xffffffffn;
const IPV6_MASK = (1n << 128n) - 1n;

const parseIpv4ToBigInt = (ip) => {
  if (!net.isIPv4(ip)) return null;
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    value = (value << 8n) + BigInt(num);
  }
  return value;
};

const formatIpv4FromBigInt = (value) => {
  const v = value & IPV4_MASK;
  return [
    String((v >> 24n) & 255n),
    String((v >> 16n) & 255n),
    String((v >> 8n) & 255n),
    String(v & 255n),
  ].join(".");
};

const expandIpv6Groups = (ip) => {
  const lower = ip.toLowerCase();
  if (lower.includes("%")) return null; // Reject zone IDs

  let working = lower;
  // Convert trailing embedded IPv4 (e.g., ::ffff:192.0.2.1) into 2 hex groups
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const v4Part = working.slice(lastColon + 1);
    const v4 = parseIpv4ToBigInt(v4Part);
    if (v4 === null) return null;
    const high = Number((v4 >> 16n) & 0xffffn).toString(16);
    const low = Number(v4 & 0xffffn).toString(16);
    working = `${working.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const dblSplit = working.split("::");
  if (dblSplit.length > 2) return null;

  let groups;
  if (dblSplit.length === 2) {
    const left = dblSplit[0] ? dblSplit[0].split(":") : [];
    const right = dblSplit[1] ? dblSplit[1].split(":") : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill("0"), ...right];
  } else {
    groups = working.split(":");
  }

  if (groups.length !== 8) return null;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
  }
  return groups;
};

const formatCanonicalIpv6 = (value) => {
  const groups = [];
  for (let i = 7; i >= 0; i -= 1) {
    groups.push(Number((value >> BigInt(i * 16)) & 0xffffn).toString(16));
  }
  // Compress longest run of zeros (RFC 5952 style)
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i += 1) {
    if (groups[i] === "0") {
      if (curStart === -1) curStart = i;
      curLen += 1;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestLen < 2) return groups.join(":");
  const left = groups.slice(0, bestStart).join(":");
  const right = groups.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
};

/**
 * Parse a single IPv4 or IPv6 address (no CIDR suffix).
 */
export const parseIpAddress = (raw) => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("/") || trimmed.includes("%")) return null;

  const version = net.isIP(trimmed);
  if (version === 4) {
    const value = parseIpv4ToBigInt(trimmed);
    if (value === null) return null;
    return {
      version: 4,
      value,
      bits: 32,
      canonical: formatIpv4FromBigInt(value),
      isIpv4Mapped: false,
    };
  }
  if (version === 6) {
    const groups = expandIpv6Groups(trimmed);
    if (!groups) return null;
    let value = 0n;
    for (const g of groups) {
      value = (value << 16n) + BigInt(parseInt(g, 16));
    }
    const isIpv4Mapped = (value & ~IPV4_MASK) === IPV4_MAPPED_PREFIX;
    return {
      version: 6,
      value,
      bits: 128,
      canonical: isIpv4Mapped
        ? `::ffff:${formatIpv4FromBigInt(value & IPV4_MASK)}`
        : formatCanonicalIpv6(value),
      isIpv4Mapped,
    };
  }
  return null;
};

/**
 * Parse and normalize an IPv4 address, IPv6 address, or CIDR range.
 * Rejects malformed octets, ports, wildcards, zone IDs, and out-of-range prefixes.
 */
export const parseIpRule = (raw) => {
  if (typeof raw !== "string") return { ok: false, error: "IP address must be a text value." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "IP address or CIDR range is required." };
  if (/\s/.test(trimmed)) return { ok: false, error: "IP address or CIDR range cannot contain spaces." };
  if (trimmed.includes("*")) return { ok: false, error: "Wildcards are not supported. Use a valid IP or CIDR range." };
  if (trimmed.includes("%")) return { ok: false, error: "IPv6 zone identifiers are not supported." };

  const slashParts = trimmed.split("/");
  if (slashParts.length > 2) {
    return { ok: false, error: "Invalid CIDR notation. Use a single '/' followed by a prefix length." };
  }

  const addrPart = slashParts[0];
  const parsed = parseIpAddress(addrPart);
  if (!parsed) {
    return { ok: false, error: "Enter a valid IPv4 address, IPv6 address, or CIDR range." };
  }

  if (slashParts.length === 1) {
    return {
      ok: true,
      version: parsed.version,
      isCidr: false,
      type: parsed.version === 4 ? "ipv4" : "ipv6",
      prefix: parsed.bits,
      bits: parsed.bits,
      network: parsed.value,
      mask: parsed.version === 4 ? IPV4_MASK : IPV6_MASK,
      canonical: parsed.canonical,
      normalizedKey: parsed.isIpv4Mapped
        ? `v4:${formatIpv4FromBigInt(parsed.value & IPV4_MASK)}/32`
        : `v${parsed.version}:${parsed.canonical}/${parsed.bits}`,
      permitsAll: false,
    };
  }

  const prefixRaw = slashParts[1];
  if (!/^(?:0|[1-9]\d{0,2})$/.test(prefixRaw)) {
    return {
      ok: false,
      error: `Invalid CIDR prefix "/${prefixRaw}". Use a whole number from 0 to ${parsed.bits}.`,
    };
  }
  const prefix = Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > parsed.bits) {
    return {
      ok: false,
      error: `CIDR prefix for IPv${parsed.version} must be between 0 and ${parsed.bits}.`,
    };
  }

  const fullMask = parsed.version === 4 ? IPV4_MASK : IPV6_MASK;
  const shift = BigInt(parsed.bits - prefix);
  const mask = prefix === 0 ? 0n : ((fullMask << shift) & fullMask);
  const network = parsed.value & mask;
  const canonicalNetwork =
    parsed.version === 4
      ? formatIpv4FromBigInt(network)
      : formatCanonicalIpv6(network);

  return {
    ok: true,
    version: parsed.version,
    isCidr: true,
    type: parsed.version === 4 ? "ipv4-cidr" : "ipv6-cidr",
    prefix,
    bits: parsed.bits,
    network,
    mask,
    canonical: `${canonicalNetwork}/${prefix}`,
    normalizedKey: `v${parsed.version}:${canonicalNetwork}/${prefix}`,
    permitsAll: prefix === 0,
  };
};

/**
 * Normalize an address for display/logging (unwraps IPv4-mapped IPv6 like ::ffff:203.0.113.5).
 */
export const normalizeClientIpForDisplay = (rawIp) => {
  const parsed = parseIpAddress(String(rawIp || ""));
  if (!parsed) return rawIp ? String(rawIp).trim() : "unknown";
  if (parsed.isIpv4Mapped) {
    return formatIpv4FromBigInt(parsed.value & IPV4_MASK);
  }
  return parsed.canonical;
};

/**
 * Extract the client IP ONLY from Express's trusted `req.ip` (respecting `app.set("trust proxy", ...)`),
 * falling back to `req.socket.remoteAddress`.
 * NEVER reads arbitrary X-Forwarded-For, X-Real-IP, CF-Connecting-IP, body, or query parameters directly.
 */
export const getTrustedClientIp = (req) => {
  const expressIp = typeof req?.ip === "string" ? req.ip.trim() : "";
  const socketIp = typeof req?.socket?.remoteAddress === "string" ? req.socket.remoteAddress.trim() : "";
  const raw = expressIp || socketIp;
  if (!raw) return "";
  return normalizeClientIpForDisplay(raw);
};

/**
 * Test whether a parsed client IP matches a parsed IP/CIDR rule.
 * Correctly handles IPv4-mapped IPv6 sockets (::ffff:a.b.c.d) against IPv4 rules.
 */
export const ipMatchesRule = (clientIpRaw, rule) => {
  if (!rule?.ok) return false;
  const client = parseIpAddress(String(clientIpRaw || ""));
  if (!client) return false;

  if (client.version === rule.version) {
    return (client.value & rule.mask) === rule.network;
  }

  // Client arrived via IPv4-mapped IPv6 (e.g. dual-stack Node socket ::ffff:192.0.2.1)
  if (client.version === 6 && client.isIpv4Mapped && rule.version === 4) {
    const v4Value = client.value & IPV4_MASK;
    return (v4Value & rule.mask) === rule.network;
  }

  // Client is plain IPv4 and rule is an IPv4-mapped IPv6 address/range
  if (client.version === 4 && rule.version === 6 && rule.prefix >= 96 && (rule.network & ~IPV4_MASK) === IPV4_MAPPED_PREFIX) {
    const v6MappedClient = IPV4_MAPPED_PREFIX | client.value;
    return (v6MappedClient & rule.mask) === rule.network;
  }

  return false;
};

/**
 * Normalize persisted `allowedIps` entries for reading (never throws on legacy docs).
 */
export const normalizeStoredAllowedIps = (rawList) => {
  if (!Array.isArray(rawList)) return [];
  const items = [];
  for (const raw of rawList) {
    const isStr = typeof raw === "string";
    const valueInput = isStr ? raw : raw?.value;
    const parsed = parseIpRule(typeof valueInput === "string" ? valueInput : "");
    if (!parsed.ok) continue;
    const id = !isStr && typeof raw?.id === "string" && raw.id.trim() ? raw.id.trim() : randomUUID();
    const label = !isStr && typeof raw?.label === "string" ? raw.label.trim().slice(0, MAX_LABEL_LENGTH) : "";
    const enabled = isStr ? true : raw?.enabled !== false;
    const nowIso = new Date().toISOString();
    items.push({
      id,
      value: parsed.canonical,
      label,
      enabled,
      type: parsed.type,
      permitsAll: parsed.permitsAll,
      createdAt: !isStr && typeof raw?.createdAt === "string" ? raw.createdAt : nowIso,
      updatedAt: !isStr && typeof raw?.updatedAt === "string" ? raw.updatedAt : nowIso,
    });
  }
  return items;
};

/**
 * Strictly validate an incoming `allowedIps` array from PUT /api/settings.
 * Returns `{ ok: true, entries }` or `{ ok: false, message, invalidEntries }`.
 */
export const validateAllowedIpsInput = (rawList) => {
  if (!Array.isArray(rawList)) {
    return {
      ok: false,
      message: "allowedIps must be an array of IP addresses or CIDR ranges.",
      invalidEntries: [{ index: 0, value: "", error: "Expected an array." }],
    };
  }
  if (rawList.length > MAX_ALLOWED_IP_RULES) {
    return {
      ok: false,
      message: `A maximum of ${MAX_ALLOWED_IP_RULES} allowed IP rules can be configured.`,
      invalidEntries: [],
    };
  }

  const invalidEntries = [];
  const seen = new Set();
  const entries = [];
  const nowIso = new Date().toISOString();

  for (let index = 0; index < rawList.length; index += 1) {
    const raw = rawList[index];
    const isStr = typeof raw === "string";
    if (!isStr && (!raw || typeof raw !== "object")) {
      invalidEntries.push({ index, value: String(raw ?? ""), error: "Entry must be an IP string or rule object." });
      continue;
    }

    const valueInput = isStr ? raw : raw.value;
    const parsed = parseIpRule(typeof valueInput === "string" ? valueInput : "");
    if (!parsed.ok) {
      invalidEntries.push({ index, value: String(valueInput ?? ""), error: parsed.error });
      continue;
    }

    if (seen.has(parsed.normalizedKey)) {
      invalidEntries.push({
        index,
        value: parsed.canonical,
        error: `Duplicate entry "${parsed.canonical}" is already in the list.`,
      });
      continue;
    }
    seen.add(parsed.normalizedKey);

    const rawId = !isStr && typeof raw.id === "string" ? raw.id.trim().slice(0, 64) : "";
    const label = !isStr && typeof raw.label === "string" ? raw.label.trim().slice(0, MAX_LABEL_LENGTH) : "";
    const enabled = isStr ? true : raw.enabled !== false;

    entries.push({
      id: rawId || randomUUID(),
      value: parsed.canonical,
      label,
      enabled,
      type: parsed.type,
      createdAt: !isStr && typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    });
  }

  if (invalidEntries.length > 0) {
    return {
      ok: false,
      message: invalidEntries[0].error || "One or more IP address entries are invalid.",
      invalidEntries,
    };
  }

  return { ok: true, entries };
};

/**
 * Evaluate whether `clientIp` is permitted under the persisted settings.
 * Fails safely (DENIES) whenever IP restriction is enabled with:
 * - zero valid enabled rules
 * - missing or unparseable client IP
 * - no matching rule
 */
export const evaluateIpAccess = (clientIp, settings = {}) => {
  if (!settings?.ipRestriction) {
    return {
      allowed: true,
      restricted: false,
      reason: "disabled",
      matchedRule: null,
      activeRuleCount: 0,
    };
  }

  const stored = Array.isArray(settings.allowedIps) ? settings.allowedIps : [];
  const activeRules = [];
  for (const item of stored) {
    const isStr = typeof item === "string";
    if (!isStr && item?.enabled === false) continue;
    const rawVal = isStr ? item : item?.value;
    const parsed = parseIpRule(typeof rawVal === "string" ? rawVal : "");
    if (parsed.ok) activeRules.push({ raw: rawVal, parsed });
  }

  if (activeRules.length === 0) {
    return {
      allowed: false,
      restricted: true,
      reason: "no_valid_rules",
      matchedRule: null,
      activeRuleCount: 0,
    };
  }

  const parsedClient = parseIpAddress(String(clientIp || ""));
  if (!parsedClient) {
    return {
      allowed: false,
      restricted: true,
      reason: "unknown_client_ip",
      matchedRule: null,
      activeRuleCount: activeRules.length,
    };
  }

  for (const rule of activeRules) {
    if (ipMatchesRule(parsedClient.canonical, rule.parsed)) {
      return {
        allowed: true,
        restricted: true,
        reason: "matched",
        matchedRule: rule.parsed.canonical,
        activeRuleCount: activeRules.length,
      };
    }
  }

  return {
    allowed: false,
    restricted: true,
    reason: "not_allowed",
    matchedRule: null,
    activeRuleCount: activeRules.length,
  };
};
