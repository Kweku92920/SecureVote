/**
 * Server-side SMS service.
 * Credentials are strictly read from environment variables (never hardcoded or sent to the client).
 * Supports:
 *   1. Arkesel SMS API (ARKESEL_API_KEY, optional ARKESEL_SENDER_ID, ARKESEL_WEBHOOK_SECRET, ARKESEL_PHONE_BOOK)
 *      - Plain/text SMS
 *      - Scheduled SMS (&schedule=...)
 *      - Credit balance check
 *      - Contact insert (phone book sync)
 *      - HMAC-SHA256 webhook signature verification
 *   2. Generic public HTTPS SMS webhook (SMS_WEBHOOK_URL, optional SMS_WEBHOOK_API_KEY)
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const generateVerificationCode = () => {
  const bytes = randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `SV-${code}`;
};

export const normalizePhoneNumber = (raw) => {
  const trimmed = String(raw || "").trim();
  const cleaned = trimmed.replace(/[^\d+]/g, "");
  return cleaned.length >= 7 ? cleaned : "";
};

export const formatArkeselPhone = (raw) => {
  const cleaned = normalizePhoneNumber(raw);
  if (!cleaned) return "";
  if (cleaned.startsWith("+")) return cleaned.slice(1);
  if (cleaned.startsWith("00")) return cleaned.slice(2);
  return cleaned;
};

export const sanitizeSenderId = (raw, fallback = "SecureVote") => {
  const envDefault = String(process.env.ARKESEL_SENDER_ID || "").trim();
  const source = String(raw || envDefault || fallback || "SecureVote").trim();
  const cleaned = source.replace(/[^a-zA-Z0-9\s-]/g, "").trim().slice(0, 11);
  return cleaned || "SecureVote";
};

export const sanitizePhoneBook = (raw, fallback = "SecureVote Voters") => {
  const envDefault = String(process.env.ARKESEL_PHONE_BOOK || "").trim();
  const source = String(raw || envDefault || fallback || "SecureVote Voters").trim();
  return source.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 60) || "SecureVote Voters";
};

export const formatArkeselSchedule = (rawDate) => {
  if (!rawDate) return null;
  const dt = new Date(rawDate);
  if (Number.isNaN(dt.getTime())) return { ok: false, error: "Invalid schedule date/time." };
  if (dt.getTime() < Date.now() + 60_000) {
    return { ok: false, error: "Scheduled time must be at least 1 minute in the future." };
  }

  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  let hours = dt.getHours();
  const minutes = String(dt.getMinutes()).padStart(2, "0");
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, "0");

  return { ok: true, formatted: `${year}-${month}-${day} ${hh}:${minutes} ${suffix}`, iso: dt.toISOString() };
};

const isPrivateOrLocalHost = (hostname) => {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
};

export const isSafeWebhookUrl = (raw) => {
  const value = String(raw || "").trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
};

export const getSmsConfigStatus = () => {
  const preferred = String(process.env.SMS_PROVIDER || "").trim().toLowerCase();
  const hasArkesel = Boolean(process.env.ARKESEL_API_KEY?.trim());
  const hasWebhookSecret = Boolean(process.env.ARKESEL_WEBHOOK_SECRET?.trim());
  const rawWebhookUrl = String(process.env.SMS_WEBHOOK_URL || "").trim();
  const hasSafeWebhook = Boolean(rawWebhookUrl && isSafeWebhookUrl(rawWebhookUrl));

  if ((preferred === "arkesel" || !preferred) && hasArkesel) {
    return { configured: true, provider: "arkesel", webhookSecretConfigured: hasWebhookSecret };
  }
  if ((preferred === "webhook" || !preferred) && hasSafeWebhook) {
    return { configured: true, provider: "webhook", webhookSecretConfigured: hasWebhookSecret };
  }
  if (rawWebhookUrl && !hasSafeWebhook) {
    return {
      configured: false,
      provider: null,
      webhookSecretConfigured: hasWebhookSecret,
      error: "SMS_WEBHOOK_URL must be a public https:// endpoint.",
    };
  }
  return { configured: false, provider: null, webhookSecretConfigured: hasWebhookSecret };
};

const safeHexEqual = (a, b) => {
  const left = Buffer.from(String(a || "").trim().toLowerCase(), "utf8");
  const right = Buffer.from(String(b || "").trim().toLowerCase(), "utf8");
  if (!left.length || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
};

export const verifyArkeselWebhookSignature = ({
  rawBody = "",
  queryString = "",
  timestamp = "",
  signature = "",
  webhookId = "",
}) => {
  const secret = String(process.env.ARKESEL_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    return { ok: true, verified: false, mode: "unsigned_no_secret" };
  }

  const ts = String(timestamp || "").trim();
  const sigHeader = String(signature || "").trim();
  if (!ts || !sigHeader) {
    return { ok: false, verified: false, error: "Missing Arkesel webhook signature headers." };
  }

  // Validate freshness window (5 minutes) to prevent replay attacks
  let tsMs = Number(ts);
  if (Number.isFinite(tsMs)) {
    if (tsMs < 1e12) tsMs *= 1000;
  } else {
    tsMs = Date.parse(ts);
  }
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
    return { ok: false, verified: false, error: "Webhook timestamp is invalid or expired." };
  }

  const received = sigHeader.replace(/^sha256=/i, "").trim();
  const candidates = [
    `${ts}.${rawBody}`,
    `${ts}.${queryString}`,
    webhookId ? `${ts}.${webhookId}.${rawBody}` : "",
    webhookId ? `${ts}.${webhookId}.${queryString}` : "",
    webhookId ? `${webhookId}.${ts}.${rawBody}` : "",
    webhookId ? `${webhookId}.${ts}.${queryString}` : "",
    rawBody,
    queryString,
  ].filter(Boolean);

  const matched = candidates.some((payload) => {
    const digest = createHmac("sha256", secret).update(payload, "utf8").digest("hex");
    return safeHexEqual(digest, received);
  });

  if (!matched) {
    return { ok: false, verified: false, error: "Invalid Arkesel webhook signature." };
  }

  return { ok: true, verified: true, mode: "hmac_sha256" };
};

const sendViaArkesel = async ({ phone, body, senderId, schedule = null }) => {
  const apiKey = process.env.ARKESEL_API_KEY.trim();
  const to = formatArkeselPhone(phone);
  if (!to) {
    return { status: "failed", messageId: null, error: "Invalid phone number for Arkesel." };
  }

  const url = new URL("https://sms.arkesel.com/sms/api");
  url.searchParams.set("action", "send-sms");
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("to", to);
  url.searchParams.set("from", sanitizeSenderId(senderId));
  url.searchParams.set("sms", body);
  if (schedule) {
    url.searchParams.set("schedule", schedule);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json, text/plain;q=0.9" },
      signal: controller.signal,
    });
    const text = await response.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }

    if (!response.ok) {
      return {
        status: "failed",
        messageId: null,
        error: String(payload?.message || `Arkesel returned HTTP ${response.status}`).slice(0, 180),
      };
    }

    const code = String(payload?.code ?? "").trim().toLowerCase();
    const message = String(payload?.message ?? text ?? "").trim();

    if (payload && code && code !== "ok" && code !== "200" && code !== "success") {
      return {
        status: "failed",
        messageId: null,
        error: String(message || `Arkesel error code ${payload.code}`).slice(0, 180),
      };
    }

    if (!payload && /invalid|error|fail|insufficient|unauthorized|bad request/i.test(message)) {
      return {
        status: "failed",
        messageId: null,
        error: message.slice(0, 180),
      };
    }

    const extractedId =
      payload?.data?.[0]?.id ||
      payload?.data?.id ||
      payload?.message_id ||
      payload?.id ||
      null;

    return {
      status: schedule ? "scheduled" : "sent",
      messageId: extractedId ? String(extractedId) : null,
      error: null,
      balance: payload?.balance ?? null,
    };
  } catch (err) {
    return {
      status: "failed",
      messageId: null,
      error: err?.name === "AbortError" ? "Arkesel SMS request timed out." : "Arkesel SMS request failed.",
    };
  } finally {
    clearTimeout(timeout);
  }
};

export const checkArkeselBalance = async () => {
  const apiKey = String(process.env.ARKESEL_API_KEY || "").trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      balance: null,
      mainBalance: null,
      user: null,
      error: "ARKESEL_API_KEY is not configured in server Secrets.",
    };
  }

  const url = new URL("https://sms.arkesel.com/sms/api");
  url.searchParams.set("action", "check-balance");
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("response", "json");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      return {
        configured: true,
        ok: false,
        balance: null,
        mainBalance: null,
        user: null,
        error: `Arkesel balance check returned HTTP ${response.status}.`,
      };
    }

    const isError =
      payload.code &&
      !["ok", "200", "success"].includes(String(payload.code).trim().toLowerCase());
    if (isError) {
      return {
        configured: true,
        ok: false,
        balance: null,
        mainBalance: null,
        user: null,
        error: String(payload.message || "Unable to fetch Arkesel balance.").slice(0, 180),
      };
    }

    return {
      configured: true,
      ok: true,
      balance: payload.balance ?? null,
      mainBalance: payload.main_balance ?? null,
      user: payload.user ? String(payload.user) : null,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      balance: null,
      mainBalance: null,
      user: null,
      error: err?.name === "AbortError" ? "Balance check timed out." : "Could not reach Arkesel.",
    };
  } finally {
    clearTimeout(timeout);
  }
};

export const syncContactToArkesel = async ({ phone, name, phoneBook }) => {
  const apiKey = String(process.env.ARKESEL_API_KEY || "").trim();
  if (!apiKey) {
    return { status: "not_configured", error: "ARKESEL_API_KEY is not configured." };
  }

  const formattedPhone = formatArkeselPhone(phone);
  if (!formattedPhone) {
    return { status: "failed", error: "Invalid phone number." };
  }

  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] || "Voter";
  const lastName = parts.slice(1).join(" ");

  const url = new URL("https://sms.arkesel.com/contacts/api");
  url.searchParams.set("action", "subscribe-us");
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("phone_book", sanitizePhoneBook(phoneBook));
  url.searchParams.set("phone_number", formattedPhone);
  url.searchParams.set("first_name", firstName);
  if (lastName) url.searchParams.set("last_name", lastName);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json, text/plain;q=0.9" },
      signal: controller.signal,
    });
    const text = await response.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }

    if (!response.ok) {
      return {
        status: "failed",
        error: String(payload?.message || `Contact sync returned HTTP ${response.status}`).slice(0, 180),
      };
    }

    const code = String(payload?.code ?? "").trim().toLowerCase();
    const message = String(payload?.message ?? text ?? "").trim();
    if (payload && code && !["ok", "200", "success"].includes(code)) {
      // Treat already-exists messages as synced instead of hard failure
      if (/exist|already|duplicate/i.test(message)) {
        return { status: "synced", message: "Already in phone book.", error: null };
      }
      return { status: "failed", error: String(message || "Unable to sync contact.").slice(0, 180) };
    }

    return { status: "synced", message: message.slice(0, 120) || "Synced.", error: null };
  } catch (err) {
    return {
      status: "failed",
      error: err?.name === "AbortError" ? "Contact sync timed out." : "Contact sync request failed.",
    };
  } finally {
    clearTimeout(timeout);
  }
};

const sendViaWebhook = async ({ phone, name, code, body, type = "verification", schedule = null }) => {
  const url = process.env.SMS_WEBHOOK_URL.trim();
  if (!isSafeWebhookUrl(url)) {
    return { status: "failed", messageId: null, error: "Configured SMS webhook URL is not allowed." };
  }
  const apiKey = String(process.env.SMS_WEBHOOK_API_KEY || "").trim();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const payloadBody = {
      to: phone,
      recipientName: name,
      type,
      message: body,
      ...(code ? { verificationCode: code } : {}),
      ...(schedule ? { schedule } : {}),
    };

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payloadBody),
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        status: "failed",
        messageId: null,
        error: `SMS webhook returned HTTP ${response.status}`,
      };
    }
    const payload = await response.json().catch(() => ({}));
    return {
      status: schedule ? "scheduled" : "sent",
      messageId: payload?.id || payload?.messageId ? String(payload.id || payload.messageId) : null,
      error: null,
    };
  } catch (err) {
    return {
      status: "failed",
      messageId: null,
      error: err?.name === "AbortError" ? "SMS webhook timed out." : "SMS webhook request failed.",
    };
  } finally {
    clearTimeout(timeout);
  }
};

const deliverSmsMessage = async ({
  phone,
  name,
  code = null,
  body,
  type = "verification",
  senderId = null,
  schedule = null,
}) => {
  const normalizedPhone = normalizePhoneNumber(phone);
  if (!normalizedPhone) {
    return {
      status: "failed",
      messageId: null,
      error: "Voter does not have a valid phone number.",
      providerConfigured: getSmsConfigStatus().configured,
    };
  }

  const config = getSmsConfigStatus();
  if (!config.configured) {
    return {
      status: "not_configured",
      messageId: null,
      error:
        config.error ||
        "SMS provider is not configured. Set ARKESEL_API_KEY in server Secrets.",
      providerConfigured: false,
    };
  }

  let result;
  if (config.provider === "arkesel") {
    result = await sendViaArkesel({ phone: normalizedPhone, body, senderId, schedule });
  } else {
    result = await sendViaWebhook({ phone: normalizedPhone, name, code, body, type, schedule });
  }

  return {
    ...result,
    providerConfigured: true,
    provider: config.provider,
  };
};

export const sanitizeSmsBody = (raw, maxLength = 480) =>
  String(raw || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, maxLength);

export const getVerifiedVoterActiveCode = (voter) => {
  const isVerified = String(voter?.status || "").trim().toLowerCase() === "verified";
  if (!isVerified || voter?.accessRevoked) return null;
  const existingCode = typeof voter?.secretCode === "string" ? voter.secretCode.trim() : "";
  if (!existingCode || existingCode.toUpperCase().startsWith("REVOKED-")) return null;
  return existingCode;
};

export const sanitizePortalUrl = (raw) => {
  const value = String(raw || "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 240);
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString().replace(/\/+$/, parsed.pathname === "/" ? "" : "/");
  } catch {
    return null;
  }
};

export const renderBroadcastMessage = (
  template,
  voter,
  { includeAccessCode = false, includePortalUrl = false, portalUrl = "" } = {}
) => {
  const fullName = String(voter?.name || "Voter").trim() || "Voter";
  const firstName = fullName.split(/\s+/)[0] || "Voter";
  let text = String(template || "")
    .replace(/\{\{\s*name\s*\}\}/gi, firstName)
    .replace(/\{\{\s*fullName\s*\}\}/gi, fullName);

  const activeCode = includeAccessCode ? getVerifiedVoterActiveCode(voter) : null;

  if (activeCode) {
    if (/\{\{\s*code\s*\}\}/i.test(text)) {
      text = text.replace(/\{\{\s*code\s*\}\}/gi, activeCode);
    } else {
      text = `${text}\nAccess code: ${activeCode}`;
    }
  } else {
    text = text.replace(/\{\{\s*code\s*\}\}/gi, "").replace(/[ \t]{2,}/g, " ");
  }

  const safePortalUrl = includePortalUrl ? sanitizePortalUrl(portalUrl) : null;
  if (safePortalUrl) {
    if (/\{\{\s*portalUrl\s*\}\}/i.test(text)) {
      text = text.replace(/\{\{\s*portalUrl\s*\}\}/gi, safePortalUrl);
    } else {
      text = `${text}\nVote here: ${safePortalUrl}`;
    }
  } else {
    text = text.replace(/\{\{\s*portalUrl\s*\}\}/gi, "").replace(/[ \t]{2,}/g, " ");
  }

  return sanitizeSmsBody(text, 760);
};

const safeRecordDeliveryLog = async (prisma, entry) => {
  if (!prisma?.smsDeliveryLog?.create) return;
  try {
    await prisma.smsDeliveryLog.create({
      data: {
        voterId: entry.voterId || null,
        recipientName: String(entry.recipientName || "").slice(0, 120),
        phone: String(entry.phone || "").slice(0, 40),
        type: String(entry.type || "sms").slice(0, 40),
        preview: sanitizeSmsBody(entry.preview || "", 160),
        code: entry.code || null,
        status: String(entry.status || "pending").slice(0, 40),
        provider: entry.provider || null,
        messageId: entry.messageId || null,
        scheduledFor: entry.scheduledFor || null,
        error: entry.error ? String(entry.error).slice(0, 180) : null,
        broadcastId: entry.broadcastId || null,
      },
    });
  } catch {
    // Non-blocking audit log write
  }
};

export const sendCustomSms = async ({ phone, name, body, type = "broadcast", senderId = null, schedule = null }) =>
  deliverSmsMessage({ phone, name, body: sanitizeSmsBody(body, 640), type, senderId, schedule });

export const sendVerificationSms = async ({ phone, name, code, signedOff = true, senderId = null }) => {
  const safeName = String(name || "Voter").trim().split(/\s+/)[0] || "Voter";
  const body = signedOff
    ? `SecureVote: Hello ${safeName}, you have successfully voted and your session has been signed off. Verification code: ${code}.`
    : `SecureVote: Hello ${safeName}, you have successfully cast your vote. Confirmation code: ${code}.`;

  return deliverSmsMessage({ phone, name, code, body, type: "vote_confirmation", senderId });
};

export const dispatchVoterVerificationSms = async (
  prisma,
  voterId,
  { trigger = "ballot_cast", force = false, markSignedOff = false, senderId = null, onAudit } = {}
) => {
  const voter = await prisma.voter.findUnique({ where: { id: voterId } });
  if (!voter) {
    return { ok: false, status: "not_found", message: "Voter not found." };
  }

  if (voter.smsStatus === "sent" && voter.smsVerificationCode && !force) {
    if (markSignedOff && !voter.signedOffAt) {
      await prisma.voter.update({ where: { id: voterId }, data: { signedOffAt: new Date() } });
    }
    return {
      ok: true,
      skipped: true,
      code: voter.smsVerificationCode,
      status: "sent",
      sentAt: voter.smsSentAt,
      providerConfigured: getSmsConfigStatus().configured,
      error: null,
    };
  }

  const code = voter.smsVerificationCode || generateVerificationCode();
  const delivery = await sendVerificationSms({
    phone: voter.phone,
    name: voter.name,
    code,
    signedOff: Boolean(markSignedOff || voter.accessRevoked || voter.signedOffAt),
    senderId,
  });

  const now = new Date();
  const updateData = {
    smsVerificationCode: code,
    smsStatus: delivery.status,
    smsError: delivery.error || null,
    smsMessageId: delivery.messageId || null,
    ...(delivery.status === "sent" ? { smsSentAt: now } : {}),
    ...(markSignedOff && !voter.signedOffAt ? { signedOffAt: now } : {}),
  };

  await prisma.voter.update({ where: { id: voterId }, data: updateData });
  await safeRecordDeliveryLog(prisma, {
    voterId: voter.id,
    recipientName: voter.name,
    phone: voter.phone,
    type: "vote_confirmation",
    preview: `Vote confirmation (${code})`,
    code,
    status: delivery.status,
    provider: delivery.provider || null,
    messageId: delivery.messageId || null,
    error: delivery.error || null,
  });

  if (typeof onAudit === "function") {
    const label =
      delivery.status === "sent"
        ? `Vote confirmation SMS sent to ${voter.name} (${code}) [${trigger}]`
        : `Vote confirmation SMS ${delivery.status} for ${voter.name} (${code}) [${trigger}]`;
    await onAudit("SMS verification", label);
  }

  return {
    ok: delivery.status === "sent",
    skipped: false,
    code,
    status: delivery.status,
    sentAt: delivery.status === "sent" ? now.toISOString() : voter.smsSentAt,
    providerConfigured: delivery.providerConfigured,
    error: delivery.error || null,
  };
};

export const dispatchBulkBroadcastSms = async (
  prisma,
  {
    title = "",
    message = "",
    audience = "verified",
    voterIds = [],
    includeAccessCode = false,
    includePortalUrl = false,
    portalUrl = "",
    senderId = null,
    scheduleAt = null,
    sentBy = "Super Admin",
    onAudit,
  } = {}
) => {
  const safeMessage = sanitizeSmsBody(message, 480);
  const safeTitle = sanitizeSmsBody(title, 100) || "Election notification";
  const normalizedAudience = ["verified", "verified_not_voted", "selected"].includes(audience)
    ? audience
    : "verified";

  let scheduleParam = null;
  let scheduledForIso = null;
  if (scheduleAt) {
    const parsedSchedule = formatArkeselSchedule(scheduleAt);
    if (!parsedSchedule?.ok) {
      return { ok: false, status: 400, message: parsedSchedule?.error || "Invalid schedule time." };
    }
    scheduleParam = parsedSchedule.formatted;
    scheduledForIso = parsedSchedule.iso;
  }

  const cleanIds = (Array.isArray(voterIds) ? voterIds : [])
    .map((id) => String(id || "").trim())
    .filter(Boolean)
    .slice(0, 500);

  let targetWhere = { status: "Verified" };
  if (normalizedAudience === "selected") {
    if (!cleanIds.length) {
      return { ok: false, status: 400, message: "Select at least one voter to message." };
    }
    targetWhere = { id: { in: cleanIds } };
  } else if (normalizedAudience === "verified_not_voted") {
    targetWhere = { status: "Verified", hasVoted: false };
  }

  const targets = await prisma.voter.findMany({
    where: targetWhere,
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true,
      name: true,
      phone: true,
      status: true,
      hasVoted: true,
      accessRevoked: true,
      secretCode: true,
    },
  });

  if (!targets.length) {
    return {
      ok: false,
      status: 400,
      message:
        normalizedAudience === "selected"
          ? "Select at least one voter to message."
          : normalizedAudience === "verified_not_voted"
            ? "There are no verified voters who still need to vote."
            : "There are no verified voters to notify.",
    };
  }

  const includeCode = Boolean(includeAccessCode);
  const safePortalUrl = includePortalUrl ? sanitizePortalUrl(portalUrl) : null;
  if (includePortalUrl && !safePortalUrl) {
    return {
      ok: false,
      status: 400,
      message: "Enter a valid Voter Portal URL starting with http:// or https://.",
    };
  }
  const requiresCodeToken = includeCode && /\{\{\s*code\s*\}\}/i.test(safeMessage);

  if (requiresCodeToken && !targets.some((v) => Boolean(getVerifiedVoterActiveCode(v)))) {
    return {
      ok: false,
      status: 400,
      message: "None of the selected voters are verified with an existing active secret code.",
    };
  }

  const config = getSmsConfigStatus();
  let sent = 0;
  let scheduled = 0;
  let failed = 0;
  let notConfigured = 0;
  let codesIncluded = 0;
  let codesSkipped = 0;
  let skippedNoActiveCode = 0;
  let firstError = null;

  const broadcastRecord = await prisma.smsBroadcast.create({
    data: {
      title: safeTitle,
      message: safeMessage,
      audience: normalizedAudience,
      includeAccessCode: includeCode,
      includePortalUrl: Boolean(safePortalUrl),
      portalUrl: safePortalUrl || null,
      senderId: sanitizeSenderId(senderId),
      scheduledFor: scheduledForIso,
      totalTargeted: targets.length,
      sentCount: 0,
      scheduledCount: 0,
      failedCount: 0,
      notConfiguredCount: 0,
      providerConfigured: config.configured,
      provider: config.provider || null,
      sentBy: String(sentBy || "Super Admin").slice(0, 80),
      sampleError: null,
    },
  });

  const chunkSize = 5;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const chunk = targets.slice(i, i + chunkSize);
    const outcomes = await Promise.all(
      chunk.map(async (voter) => {
        const activeCode = includeCode ? getVerifiedVoterActiveCode(voter) : null;

        if (includeCode && !activeCode) {
          codesSkipped += 1;
          if (requiresCodeToken) {
            skippedNoActiveCode += 1;
            await safeRecordDeliveryLog(prisma, {
              voterId: voter.id,
              recipientName: voter.name,
              phone: voter.phone,
              type: scheduledForIso ? "scheduled_broadcast" : "broadcast",
              preview: safeTitle,
              status: "skipped",
              provider: config.provider || null,
              messageId: null,
              scheduledFor: scheduledForIso,
              error: "Voter is not verified or has no active secret code",
              broadcastId: broadcastRecord.id,
            });
            return { status: "skipped" };
          }
        } else if (includeCode && activeCode) {
          codesIncluded += 1;
        }

        const rendered = renderBroadcastMessage(safeMessage, voter, {
          includeAccessCode: includeCode && Boolean(activeCode),
          includePortalUrl: Boolean(safePortalUrl),
          portalUrl: safePortalUrl || "",
        });
        const delivery = await sendCustomSms({
          phone: voter.phone,
          name: voter.name,
          body: rendered,
          type: scheduledForIso ? "scheduled_broadcast" : "pre_election_broadcast",
          senderId,
          schedule: scheduleParam,
        });
        await safeRecordDeliveryLog(prisma, {
          voterId: voter.id,
          recipientName: voter.name,
          phone: voter.phone,
          type: scheduledForIso ? "scheduled_broadcast" : "broadcast",
          preview: includeCode ? safeTitle : rendered,
          status: delivery.status,
          provider: delivery.provider || null,
          messageId: delivery.messageId || null,
          scheduledFor: scheduledForIso,
          error: delivery.error || null,
          broadcastId: broadcastRecord.id,
        });
        return delivery;
      })
    );

    for (const outcome of outcomes) {
      if (outcome.status === "sent") sent += 1;
      else if (outcome.status === "scheduled") scheduled += 1;
      else if (outcome.status === "not_configured") notConfigured += 1;
      else if (outcome.status === "skipped") continue;
      else failed += 1;
      if (!firstError && outcome.error) firstError = outcome.error;
    }
  }

  const updatedBroadcast = {
    ...broadcastRecord,
    sentCount: sent,
    scheduledCount: scheduled,
    failedCount: failed,
    notConfiguredCount: notConfigured,
    sampleError: firstError || null,
  };

  // Persist final tally back on broadcast record
  if (typeof prisma.smsBroadcast.update === "function") {
    await prisma.smsBroadcast.update({
      where: { id: broadcastRecord.id },
      data: {
        sentCount: sent,
        scheduledCount: scheduled,
        failedCount: failed,
        notConfiguredCount: notConfigured,
        sampleError: firstError || null,
      },
    });
  }

  if (typeof onAudit === "function") {
    const audienceLabel =
      normalizedAudience === "selected"
        ? "selected voters"
        : normalizedAudience === "verified_not_voted"
          ? "verified voters not yet voted"
          : "all verified voters";
    const codeNote = includeCode
      ? `; existing codes included for ${codesIncluded}, unavailable/unverified for ${codesSkipped}${skippedNoActiveCode ? ` (${skippedNoActiveCode} skipped)` : ""}`
      : "";
    await onAudit(
      scheduledForIso ? "Scheduled SMS broadcast" : "Bulk SMS broadcast",
      `"${safeTitle}" to ${targets.length} ${audienceLabel} (${sent} sent, ${scheduled} scheduled, ${failed} failed, ${notConfigured} pending setup${codeNote}) by ${sentBy}`
    );
  }

  return {
    ok: true,
    sent,
    scheduled,
    failed,
    notConfigured,
    codesIncluded,
    codesSkipped,
    skippedNoActiveCode,
    totalTargeted: targets.length,
    scheduledFor: scheduledForIso,
    smsConfigured: config.configured,
    smsProvider: config.provider,
    error: firstError || null,
    broadcast: updatedBroadcast,
  };
};
