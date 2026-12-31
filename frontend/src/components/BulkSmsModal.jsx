import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { Send, Clock, CheckCircle2, AlertCircle, Users } from "lucide-react";
import { api } from "../lib/api";
import { useConfirm } from "../context/ConfirmContext";
import { Badge, Button, Input, Label, Modal, Select, Textarea } from "./ui";

const TEMPLATES = [
  {
    id: "opening",
    label: "Voting opens soon",
    title: "Election opening reminder",
    message:
      "Hello {{name}}, voting in the upcoming election opens shortly. Please have your verified access code ready to cast your ballot securely.",
  },
  {
    id: "reminder",
    label: "Reminder to vote",
    title: "Voting reminder",
    message:
      "Hello {{name}}, this is a friendly reminder to cast your vote in the active election. Thank you for participating.",
  },
  {
    id: "closing",
    label: "Final hours notice",
    title: "Final hours to vote",
    message:
      "Hello {{name}}, voting closes soon. If you have not cast your ballot yet, please sign in now to submit your vote.",
  },
  {
    id: "update",
    label: "Schedule update",
    title: "Election schedule update",
    message:
      "Hello {{name}}, please check the voting portal for an important update regarding today's election schedule.",
  },
];

const formatTimestamp = (value) => {
  if (!value) return "";
  try {
    return new Date(value).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const BulkSmsModal = ({ isOpen, onClose, onSent }) => {
  const confirm = useConfirm();
  const [tab, setTab] = useState("compose");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const [smsConfigured, setSmsConfigured] = useState(true);
  const [audienceCounts, setAudienceCounts] = useState({
    verified: 0,
    verifiedNotVoted: 0,
    verifiedWithActiveCode: 0,
    verifiedNotVotedWithActiveCode: 0,
  });
  const [broadcasts, setBroadcasts] = useState([]);

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState("verified");
  const [includeAccessCode, setIncludeAccessCode] = useState(false);
  const [includePortalUrl, setIncludePortalUrl] = useState(false);
  const [portalUrl, setPortalUrl] = useState(() =>
    typeof window !== "undefined" ? `${window.location.origin}/login/voter` : ""
  );

  const loadHistory = useCallback(async () => {
    try {
      setLoading(true);
      const data = await api.get("/sms/broadcasts");
      setSmsConfigured(Boolean(data.smsConfigured));
      setAudienceCounts(
        data.audienceCounts || {
          verified: 0,
          verifiedNotVoted: 0,
          verifiedWithActiveCode: 0,
          verifiedNotVotedWithActiveCode: 0,
        }
      );
      setBroadcasts(Array.isArray(data.broadcasts) ? data.broadcasts : []);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setTab("compose");
      loadHistory();
    }
  }, [isOpen, loadHistory]);

  const targetCount =
    audience === "verified_not_voted" ? audienceCounts.verifiedNotVoted : audienceCounts.verified;

  const eligibleCodeCount =
    audience === "verified_not_voted"
      ? Number(audienceCounts.verifiedNotVotedWithActiveCode || 0)
      : Number(audienceCounts.verifiedWithActiveCode || 0);

  const previewText = useMemo(() => {
    let text = (message.trim() || "Your pre-election announcement will appear here.")
      .replace(/\{\{\s*name\s*\}\}/gi, "Ama")
      .replace(/\{\{\s*fullName\s*\}\}/gi, "Ama Mensah");
    if (includeAccessCode) {
      if (/\{\{\s*code\s*\}\}/i.test(text)) {
        text = text.replace(/\{\{\s*code\s*\}\}/gi, "[Existing secret code]");
      } else {
        text = `${text}\nAccess code: [Existing secret code]`;
      }
    } else {
      text = text.replace(/\{\{\s*code\s*\}\}/gi, "").replace(/[ \t]{2,}/g, " ");
    }
    const cleanUrl = portalUrl.trim();
    if (includePortalUrl && cleanUrl) {
      if (/\{\{\s*portalUrl\s*\}\}/i.test(text)) {
        text = text.replace(/\{\{\s*portalUrl\s*\}\}/gi, cleanUrl);
      } else {
        text = `${text}\nVote here: ${cleanUrl}`;
      }
    } else {
      text = text.replace(/\{\{\s*portalUrl\s*\}\}/gi, "").replace(/[ \t]{2,}/g, " ");
    }
    return text.trim();
  }, [message, includeAccessCode, includePortalUrl, portalUrl]);

  const segmentCount = Math.max(Math.ceil(previewText.length / 160), 1);

  const applyTemplate = (tpl) => {
    setTitle(tpl.title);
    setMessage(tpl.message);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const cleaned = message.trim();
    if (cleaned.length < 5) {
      toast.error("Enter a message of at least 5 characters.");
      return;
    }
    if (targetCount === 0) {
      toast.error("There are no verified voters in the selected audience.");
      return;
    }

    const cleanPortalUrl = portalUrl.trim();
    if (includePortalUrl && !/^https?:\/\/\S+/i.test(cleanPortalUrl)) {
      toast.error("Enter a valid Voter Portal URL starting with http:// or https://.");
      return;
    }

    const audienceLabel =
      audience === "verified_not_voted"
        ? `${targetCount} verified voter${targetCount === 1 ? "" : "s"} who have not voted yet`
        : `all ${targetCount} verified voter${targetCount === 1 ? "" : "s"}`;

    const confirmed = await confirm({
      title: "Send bulk SMS notification?",
      message: `This will dispatch this message to ${audienceLabel}.`,
      confirmText: "Send broadcast",
      cancelText: "Review again",
      danger: false,
    });
    if (!confirmed) return;

    try {
      setSending(true);
      const result = await api.post("/sms/broadcast", {
        title: title.trim(),
        message: cleaned,
        audience,
        includeAccessCode,
        includePortalUrl,
        portalUrl: includePortalUrl ? cleanPortalUrl : "",
      });

      setSmsConfigured(Boolean(result.smsConfigured));
      const summary = [
        result.sent ? `${result.sent} sent` : null,
        result.notConfigured ? `${result.notConfigured} pending SMS setup` : null,
        result.failed ? `${result.failed} failed` : null,
        result.skippedNoActiveCode ? `${result.skippedNoActiveCode} skipped (no active code)` : null,
        includeAccessCode ? `${result.codesIncluded || 0} with existing code` : null,
        includeAccessCode && result.codesSkipped > 0 && !result.skippedNoActiveCode
          ? `${result.codesSkipped} without eligible code`
          : null,
      ]
        .filter(Boolean)
        .join(", ");

      if (result.sent > 0) {
        toast.success(`Broadcast complete: ${summary}.`);
      } else if (result.notConfigured > 0) {
        toast.warning(`Broadcast logged (${summary}). Configure SMS provider Secrets to send live texts.`);
      } else if (result.skippedNoActiveCode > 0) {
        toast.info(`No messages sent (${summary}).`);
      } else {
        toast.error(result.error || `Broadcast failed (${summary}).`);
      }

      setTitle("");
      setMessage("");
      setIncludeAccessCode(false);
      setIncludePortalUrl(false);
      await loadHistory();
      setTab("history");
      onSent?.(result);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={() => !sending && onClose?.()}
      title="Bulk SMS Broadcast"
      description="Send pre-election updates and reminders to verified voters."
      size="lg"
      footer={
        tab === "compose" ? (
          <>
            <Button variant="secondary" disabled={sending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="bulk-sms-broadcast-form"
              loading={sending}
              disabled={sending || targetCount === 0 || message.trim().length < 5}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              Send to {targetCount} voter{targetCount === 1 ? "" : "s"}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Bulk SMS sections"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[12px] bg-[var(--sv-surface)] border border-[var(--sv-border)] shadow-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "compose"}
            onClick={() => setTab("compose")}
            className={`inline-flex items-center justify-center h-8.5 px-3.5 text-[13px] font-semibold rounded-[9px] transition-all duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
              tab === "compose"
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
            }`}
          >
            Compose message
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            onClick={() => setTab("history")}
            className={`inline-flex items-center justify-center h-8.5 px-3.5 text-[13px] font-semibold rounded-[9px] transition-all duration-150 whitespace-nowrap tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
              tab === "history"
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
            }`}
          >
            History ({broadcasts.length})
          </button>
        </div>

        {!smsConfigured && (
          <div className="px-3.5 py-2.5 rounded-[10px] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-border)] text-[12.5px] text-[var(--sv-warning-text)]">
            Live SMS delivery is not configured yet. Add <span className="font-mono font-semibold">ARKESEL_API_KEY</span> in server Secrets to deliver real messages.
          </div>
        )}

        {tab === "compose" ? (
          <form id="bulk-sms-broadcast-form" onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="broadcast-audience">Recipient audience</Label>
                <Select
                  id="broadcast-audience"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                >
                  <option value="verified">
                    All verified voters ({audienceCounts.verified})
                  </option>
                  <option value="verified_not_voted">
                    Verified, not voted yet ({audienceCounts.verifiedNotVoted})
                  </option>
                </Select>
              </div>
              <div>
                <Label htmlFor="broadcast-title">Campaign label (internal)</Label>
                <Input
                  id="broadcast-title"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Pre-election reminder"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[12px] font-semibold text-[var(--sv-text-muted)]">
                Quick templates
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="h-7 px-2.5 text-[12px] font-semibold rounded-[8px] border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-hover)] hover:border-[var(--sv-accent-border)] hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <Label htmlFor="broadcast-message" className="mb-0">
                  SMS message
                </Label>
                <span className="text-[11.5px] font-medium text-[var(--sv-text-muted)] tabular-nums">
                  {message.length}/480 · {segmentCount} SMS segment{segmentCount === 1 ? "" : "s"}
                </span>
              </div>
              <Textarea
                id="broadcast-message"
                required
                rows={4}
                maxLength={480}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write your election announcement or reminder. Use {{name}} to greet each voter by first name."
              />
              <p className="text-[11.5px] text-[var(--sv-text-muted)] mt-1">
                Available placeholders: <span className="font-mono">{"{{name}}"}</span>,{" "}
                <span className="font-mono">{"{{fullName}}"}</span>
                {includeAccessCode ? (
                  <>
                    , <span className="font-mono">{"{{code}}"}</span>
                  </>
                ) : null}
                {includePortalUrl ? (
                  <>
                    , <span className="font-mono">{"{{portalUrl}}"}</span>
                  </>
                ) : null}
              </p>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-start gap-2.5 p-3 rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAccessCode}
                  onChange={(e) => setIncludeAccessCode(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded-[4px] border-[var(--sv-border-strong)] accent-indigo-600 cursor-pointer"
                />
                <span className="text-[12.5px] text-[var(--sv-text-secondary)] leading-snug">
                  <strong className="text-[var(--sv-text)] font-semibold">
                    Include each voter&apos;s active access code
                  </strong>{" "}
                  <span className="block text-[12px] text-[var(--sv-text-muted)]">
                    Uses each verified voter&apos;s existing secret code without generating a new one. Unverified or revoked voters are excluded.
                    {targetCount > 0 && (
                      <span className="block mt-1 font-medium text-[var(--sv-text-secondary)] tabular-nums">
                        {eligibleCodeCount} of {targetCount} verified recipient{targetCount === 1 ? "" : "s"} ha{eligibleCodeCount === 1 ? "s" : "ve"} an active secret code.
                      </span>
                    )}
                  </span>
                </span>
              </label>

              <div className="p-3 rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePortalUrl}
                    onChange={(e) => setIncludePortalUrl(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded-[4px] border-[var(--sv-border-strong)] accent-indigo-600 cursor-pointer"
                  />
                  <span className="text-[12.5px] text-[var(--sv-text-secondary)] leading-snug">
                    <strong className="text-[var(--sv-text)] font-semibold">
                      Include Voter Portal URL
                    </strong>
                    <span className="block text-[12px] text-[var(--sv-text-muted)]">
                      Appends a direct link to the voting portal (or replaces <span className="font-mono">{"{{portalUrl}}"}</span> in your message).
                    </span>
                  </span>
                </label>
                {includePortalUrl && (
                  <div className="pl-6.5">
                    <Label htmlFor="broadcast-portal-url" className="text-[12px] mb-1">
                      Voter Portal URL
                    </Label>
                    <Input
                      id="broadcast-portal-url"
                      type="url"
                      value={portalUrl}
                      onChange={(e) => setPortalUrl(e.target.value)}
                      placeholder="https://vote.example.org/login/voter"
                      className="h-9 text-[12.5px] font-mono"
                      required={includePortalUrl}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Sample Preview */}
            <div className="p-3.5 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-bg)] space-y-1.5">
              <p className="text-[11.5px] font-semibold text-[var(--sv-text-muted)]">
                Sample preview (Ama Mensah)
              </p>
              <p className="text-[13px] text-[var(--sv-text)] whitespace-pre-wrap leading-relaxed">
                {previewText}
              </p>
            </div>
          </form>
        ) : loading ? (
          <p className="text-[13px] text-[var(--sv-text-muted)] py-6 text-center">
            Loading broadcast history...
          </p>
        ) : broadcasts.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <Users className="w-6 h-6 text-[var(--sv-text-muted)] mx-auto" aria-hidden="true" />
            <p className="text-[13.5px] font-semibold text-[var(--sv-text)]">No broadcasts sent yet</p>
            <p className="text-[12.5px] text-[var(--sv-text-muted)]">
              Pre-election announcements sent from here will appear in this log.
            </p>
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto space-y-2.5 pr-1">
            {broadcasts.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-bg)] space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-bold text-[var(--sv-text)] truncate">
                      {item.title || "Pre-election update"}
                    </p>
                    <p className="text-[11.5px] text-[var(--sv-text-muted)] tabular-nums">
                      {item.audience === "verified_not_voted"
                        ? "Verified (not voted)"
                        : "All verified voters"}{" "}
                      · {item.totalTargeted} targeted · {formatTimestamp(item.createdAt)} · by{" "}
                      {item.sentBy || "Super Admin"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.sentCount > 0 && (
                      <Badge tone="success">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        {item.sentCount} sent
                      </Badge>
                    )}
                    {item.notConfiguredCount > 0 && (
                      <Badge tone="warning">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {item.notConfiguredCount} pending setup
                      </Badge>
                    )}
                    {item.failedCount > 0 && (
                      <Badge tone="danger">
                        <AlertCircle className="w-3 h-3" aria-hidden="true" />
                        {item.failedCount} failed
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-[12.5px] text-[var(--sv-text-secondary)] whitespace-pre-wrap leading-relaxed">
                  {item.message}
                </p>
                {item.sampleError && item.failedCount > 0 && (
                  <p className="text-[11.5px] text-[var(--sv-danger-text)]">
                    Error: {item.sampleError}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default BulkSmsModal;
