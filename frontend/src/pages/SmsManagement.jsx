import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  Send,
  Clock,
  RefreshCw,
  Wallet,
  Users,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Search,
  UserCheck,
  MessageSquare,
  CalendarClock,
  Save,
  CloudUpload,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import StatCard from "../components/StatCard";
import { api } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  Label,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from "../components/ui";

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
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
};

const statusBadgeMeta = (status) => {
  const key = String(status || "").toLowerCase();
  if (key === "delivered") return { tone: "success", label: "Delivered" };
  if (key === "sent") return { tone: "cyan", label: "Sent" };
  if (key === "scheduled") return { tone: "accent", label: "Scheduled" };
  if (key === "failed" || key === "expired") return { tone: "danger", label: key === "expired" ? "Expired" : "Failed" };
  if (key === "skipped") return { tone: "warning", label: "Skipped" };
  if (key === "not_configured") return { tone: "warning", label: "Pending setup" };
  return { tone: "neutral", label: "Pending" };
};

const typeLabel = (type) => {
  switch (String(type || "")) {
    case "vote_confirmation":
      return "Vote confirmation";
    case "scheduled_broadcast":
      return "Scheduled SMS";
    case "broadcast":
      return "Broadcast";
    case "webhook_callback":
      return "Webhook";
    default:
      return "SMS";
  }
};

const audienceLabel = (audience) => {
  if (audience === "verified_not_voted") return "Verified, not voted";
  if (audience === "selected") return "Selected voters";
  return "All verified voters";
};

const getMinScheduleInput = () => {
  const dt = new Date(Date.now() + 5 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};

const SmsManagement = ({ user }) => {
  const confirm = useConfirm();
  const canBroadcast = hasPermission(user, "sms:broadcast");
  const canEdit = hasPermission(user, "sms:edit");
  const canDelete = hasPermission(user, "sms:delete");
  const canConfigure = hasPermission(user, "sms:configure");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [smsConfigured, setSmsConfigured] = useState(false);
  const [smsProvider, setSmsProvider] = useState(null);
  const [webhookSecretConfigured, setWebhookSecretConfigured] = useState(false);
  const [webhookPath, setWebhookPath] = useState("/api/webhooks/arkesel");
  const [audienceCounts, setAudienceCounts] = useState({
    totalVoters: 0,
    verified: 0,
    verifiedNotVoted: 0,
    verifiedWithActiveCode: 0,
    verifiedNotVotedWithActiveCode: 0,
  });
  const [voters, setVoters] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [deliveryLogs, setDeliveryLogs] = useState([]);

  // Connection & sender settings
  const [senderId, setSenderId] = useState("SecureVote");
  const [phoneBook, setPhoneBook] = useState("SecureVote Voters");
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncingContacts, setSyncingContacts] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Balance check
  const [balanceInfo, setBalanceInfo] = useState({
    loading: false,
    ok: false,
    balance: null,
    mainBalance: null,
    user: null,
    error: null,
  });

  // Compose & send/schedule
  const [sendMode, setSendMode] = useState("now"); // "now" | "schedule"
  const [scheduleAt, setScheduleAt] = useState(getMinScheduleInput);
  const [audience, setAudience] = useState("verified");
  const [selectedVoterIds, setSelectedVoterIds] = useState([]);
  const [selectedHasCodeMap, setSelectedHasCodeMap] = useState({});
  const [voterSearch, setVoterSearch] = useState("");
  const [debouncedVoterSearch, setDebouncedVoterSearch] = useState("");
  const [voterPage, setVoterPage] = useState(1);
  const [voterPageSize] = useState(25);
  const [votersPagination, setVotersPagination] = useState({
    total: 0,
    page: 1,
    pageSize: 25,
    totalPages: 1,
  });
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [includeAccessCode, setIncludeAccessCode] = useState(false);
  const [includePortalUrl, setIncludePortalUrl] = useState(false);
  const [portalUrl, setPortalUrl] = useState(() =>
    typeof window !== "undefined" ? `${window.location.origin}/login/voter` : ""
  );
  const [sending, setSending] = useState(false);

  // Activity tabs
  const [activityTab, setActivityTab] = useState("broadcasts");

  // Edit / Delete sent SMS records
  const [editingBroadcast, setEditingBroadcast] = useState(null);
  const [broadcastForm, setBroadcastForm] = useState({
    title: "",
    message: "",
    senderId: "",
    scheduledFor: "",
  });
  const [savingBroadcast, setSavingBroadcast] = useState(false);

  const [editingLog, setEditingLog] = useState(null);
  const [logForm, setLogForm] = useState({
    recipientName: "",
    phone: "",
    preview: "",
    status: "sent",
    scheduledFor: "",
  });
  const [savingLog, setSavingLog] = useState(false);

  const toDateTimeLocal = (value) => {
    if (!value) return "";
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  };

  const openEditBroadcast = (item) => {
    setEditingBroadcast(item);
    setBroadcastForm({
      title: item.title || "",
      message: item.message || "",
      senderId: item.senderId || senderId || "SecureVote",
      scheduledFor: toDateTimeLocal(item.scheduledFor),
    });
  };

  const handleSaveBroadcast = async (event) => {
    event.preventDefault();
    if (!editingBroadcast) return;
    if (broadcastForm.message.trim().length < 5) {
      toast.error("Message must be at least 5 characters.");
      return;
    }
    try {
      setSavingBroadcast(true);
      const updated = await api.patch(`/sms/broadcasts/${editingBroadcast.id}`, {
        title: broadcastForm.title.trim(),
        message: broadcastForm.message.trim(),
        senderId: broadcastForm.senderId.trim(),
        scheduledFor: broadcastForm.scheduledFor || null,
      });
      setBroadcasts((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      setEditingBroadcast(null);
      toast.success("SMS broadcast updated.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSavingBroadcast(false);
    }
  };

  const handleDeleteBroadcast = async (item) => {
    const ok = await confirm({
      title: "Delete SMS broadcast?",
      message: `Remove "${item.title || "this broadcast"}" and its linked delivery logs from SecureVote? Messages already delivered by the carrier are not recalled.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/sms/broadcasts/${item.id}`);
      setBroadcasts((prev) => prev.filter((b) => b.id !== item.id));
      setDeliveryLogs((prev) => prev.filter((l) => l.broadcastId !== item.id));
      toast.success("SMS broadcast deleted.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const openEditLog = (log) => {
    setEditingLog(log);
    setLogForm({
      recipientName: log.recipientName || "",
      phone: log.phone || "",
      preview: log.preview || "",
      status: log.status || "sent",
      scheduledFor: toDateTimeLocal(log.scheduledFor),
    });
  };

  const handleSaveLog = async (event) => {
    event.preventDefault();
    if (!editingLog) return;
    if (!logForm.preview.trim()) {
      toast.error("Message text cannot be empty.");
      return;
    }
    try {
      setSavingLog(true);
      const updated = await api.patch(`/sms/logs/${editingLog.id}`, {
        recipientName: logForm.recipientName.trim(),
        phone: logForm.phone.trim(),
        preview: logForm.preview.trim(),
        status: logForm.status,
        scheduledFor: logForm.scheduledFor || null,
      });
      setDeliveryLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setEditingLog(null);
      toast.success("SMS record updated.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSavingLog(false);
    }
  };

  const handleDeleteLog = async (log) => {
    const ok = await confirm({
      title: "Delete SMS record?",
      message: `Remove the SMS record for ${log.recipientName || log.phone || "this recipient"} from the delivery log? Messages already delivered by the carrier are not recalled.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/sms/logs/${log.id}`);
      setDeliveryLogs((prev) => prev.filter((l) => l.id !== log.id));
      toast.success("SMS record deleted.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const webhookUrl = useMemo(() => {
    if (typeof window === "undefined") return webhookPath;
    return `${window.location.origin}${webhookPath}`;
  }, [webhookPath]);

  const loadBalance = useCallback(async ({ silent = false } = {}) => {
    setBalanceInfo((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await api.get("/sms/balance");
      setBalanceInfo({
        loading: false,
        ok: Boolean(res?.ok),
        balance: res?.balance ?? null,
        mainBalance: res?.mainBalance ?? null,
        user: res?.user || null,
        error: res?.ok ? null : res?.error || null,
      });
      if (!silent && res?.ok) {
        toast.success("Arkesel SMS balance updated.");
      }
    } catch (error) {
      setBalanceInfo({
        loading: false,
        ok: false,
        balance: null,
        mainBalance: null,
        user: null,
        error: error.message || "Unable to fetch balance.",
      });
      if (!silent) toast.error(error.message);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = voterSearch.trim();
      setDebouncedVoterSearch((prev) => {
        if (prev !== trimmed) setVoterPage(1);
        return trimmed;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [voterSearch]);

  const loadOverview = useCallback(
    async ({ silent = false } = {}) => {
      try {
        if (silent) setRefreshing(true);
        else setLoading(true);
        const params = new URLSearchParams();
        params.set("page", String(voterPage));
        params.set("pageSize", String(voterPageSize));
        if (debouncedVoterSearch) {
          params.set("search", debouncedVoterSearch);
        }
        const data = await api.get(`/sms/overview?${params.toString()}`);
        setSmsConfigured(Boolean(data.smsConfigured));
        setSmsProvider(data.smsProvider || null);
        setWebhookSecretConfigured(Boolean(data.webhookSecretConfigured));
        setWebhookPath(data.webhookPath || "/api/webhooks/arkesel");
        setSenderId(data.senderId || "SecureVote");
        setPhoneBook(data.phoneBook || "SecureVote Voters");
        setAudienceCounts(
          data.audienceCounts || {
            totalVoters: 0,
            verified: 0,
            verifiedNotVoted: 0,
            verifiedWithActiveCode: 0,
            verifiedNotVotedWithActiveCode: 0,
          }
        );
        const nextVoters = Array.isArray(data.voters) ? data.voters : [];
        setVoters(nextVoters);
        if (data.votersPagination && typeof data.votersPagination.total === "number") {
          setVotersPagination(data.votersPagination);
        } else {
          setVotersPagination({
            total: nextVoters.length,
            page: 1,
            pageSize: voterPageSize,
            totalPages: 1,
          });
        }
        setBroadcasts(Array.isArray(data.broadcasts) ? data.broadcasts : []);
        setDeliveryLogs(Array.isArray(data.deliveryLogs) ? data.deliveryLogs : []);
      } catch (error) {
        toast.error(error.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [voterPage, voterPageSize, debouncedVoterSearch]
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (smsConfigured && smsProvider === "arkesel") {
      loadBalance({ silent: true });
    }
  }, [smsConfigured, smsProvider, loadBalance]);

  const selectedCount = selectedVoterIds.length;
  const targetCount =
    audience === "selected"
      ? selectedCount
      : audience === "verified_not_voted"
        ? audienceCounts.verifiedNotVoted
        : audienceCounts.verified;

  const eligibleCodeCount = useMemo(() => {
    if (audience === "selected") {
      return selectedVoterIds.reduce(
        (count, id) => count + (selectedHasCodeMap[id] ? 1 : 0),
        0
      );
    }
    if (audience === "verified_not_voted") {
      return Number(audienceCounts.verifiedNotVotedWithActiveCode || 0);
    }
    return Number(audienceCounts.verifiedWithActiveCode || 0);
  }, [audience, audienceCounts, selectedVoterIds, selectedHasCodeMap]);

  const previewText = useMemo(() => {
    let text = (message.trim() || "Your message to voters will appear here.")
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

  const totalSentOrScheduled = useMemo(() => {
    return broadcasts.reduce(
      (acc, item) => acc + Number(item.sentCount || 0) + Number(item.scheduledCount || 0),
      0
    );
  }, [broadcasts]);

  const toggleVoterSelection = (voter) => {
    setSelectedVoterIds((prev) =>
      prev.includes(voter.id) ? prev.filter((item) => item !== voter.id) : [...prev, voter.id]
    );
    setSelectedHasCodeMap((prev) => ({
      ...prev,
      [voter.id]: Boolean(voter.hasActiveCode),
    }));
  };

  const selectAllOnPage = () => {
    const pageIds = voters.map((v) => v.id);
    setSelectedVoterIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    setSelectedHasCodeMap((prev) => {
      const next = { ...prev };
      for (const v of voters) {
        next[v.id] = Boolean(v.hasActiveCode);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedVoterIds([]);
    setSelectedHasCodeMap({});
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      toast.success("Webhook callback URL copied.");
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      toast.error("Could not copy URL.");
    }
  };

  const handleSaveConfig = async (event) => {
    event.preventDefault();
    try {
      setSavingConfig(true);
      const res = await api.put("/sms/config", {
        smsSenderId: senderId,
        arkeselPhoneBook: phoneBook,
      });
      setSenderId(res.senderId);
      setPhoneBook(res.phoneBook);
      toast.success("Sender settings saved.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncContacts = async () => {
    const ok = await confirm({
      title: "Sync verified voters to Arkesel?",
      message: `This will add up to ${audienceCounts.verified} verified voter phone numbers to the "${phoneBook}" phone book in Arkesel.`,
      confirmLabel: "Sync contacts",
      danger: false,
    });
    if (!ok) return;

    try {
      setSyncingContacts(true);
      const res = await api.post("/sms/contacts/sync", { phoneBook });
      if (res.notConfigured > 0 && res.synced === 0) {
        toast.info("Add ARKESEL_API_KEY in server Secrets to sync voter contacts.");
      } else if (res.failed > 0 && res.synced === 0) {
        toast.error(res.error || "Could not sync contacts to Arkesel.");
      } else {
        toast.success(
          `Synced ${res.synced} contact(s) to "${res.phoneBook}"${res.failed ? ` (${res.failed} failed)` : ""}.`
        );
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSyncingContacts(false);
    }
  };

  const handleSubmitSms = async (event) => {
    event.preventDefault();
    const cleaned = message.trim();
    if (cleaned.length < 5) {
      toast.error("Enter a message of at least 5 characters.");
      return;
    }
    if (targetCount === 0) {
      toast.error(
        audience === "selected"
          ? "Select at least one voter to message."
          : "There are no voters in the selected audience."
      );
      return;
    }
    if (sendMode === "schedule" && !scheduleAt) {
      toast.error("Choose a date and time to schedule the SMS.");
      return;
    }

    const cleanPortalUrl = portalUrl.trim();
    if (includePortalUrl && !/^https?:\/\/\S+/i.test(cleanPortalUrl)) {
      toast.error("Enter a valid Voter Portal URL starting with http:// or https://.");
      return;
    }

    const isScheduled = sendMode === "schedule";
    const confirmed = await confirm({
      title: isScheduled
        ? `Schedule SMS for ${targetCount} voter${targetCount === 1 ? "" : "s"}?`
        : `Send SMS to ${targetCount} voter${targetCount === 1 ? "" : "s"}?`,
      message: isScheduled
        ? `Scheduled for ${formatTimestamp(scheduleAt)} via Sender ID "${senderId}".`
        : `Messages will be sent immediately from Sender ID "${senderId}".`,
      confirmLabel: isScheduled ? "Schedule SMS" : "Send now",
      danger: false,
    });
    if (!confirmed) return;

    try {
      setSending(true);
      const res = await api.post("/sms/broadcast", {
        title: title.trim() || "Election notification",
        message: cleaned,
        audience,
        voterIds: audience === "selected" ? selectedVoterIds : [],
        includeAccessCode,
        includePortalUrl,
        portalUrl: includePortalUrl ? cleanPortalUrl : "",
        scheduleAt: isScheduled ? scheduleAt : null,
      });

      if (res.sent > 0 || res.scheduled > 0) {
        const parts = [];
        if (res.sent > 0) parts.push(`${res.sent} sent`);
        if (res.scheduled > 0) parts.push(`${res.scheduled} scheduled`);
        if (res.failed > 0) parts.push(`${res.failed} failed`);
        if (res.skippedNoActiveCode > 0) {
          parts.push(`${res.skippedNoActiveCode} skipped (no active code)`);
        }
        if (includeAccessCode) {
          parts.push(`${res.codesIncluded || 0} with existing code`);
          if (res.codesSkipped > 0 && !res.skippedNoActiveCode) {
            parts.push(`${res.codesSkipped} without eligible code`);
          }
        }
        toast.success(`SMS complete: ${parts.join(", ")}.`);
      } else if (res.notConfigured > 0) {
        const codeNote =
          includeAccessCode && res.skippedNoActiveCode > 0
            ? ` ${res.skippedNoActiveCode} skipped (no active code).`
            : "";
        toast.info(`Message saved in history.${codeNote} Add ARKESEL_API_KEY in server Secrets to send live SMS.`);
      } else if (res.skippedNoActiveCode > 0) {
        toast.info(
          `No messages sent. ${res.skippedNoActiveCode} voter${res.skippedNoActiveCode === 1 ? " was" : "s were"} skipped because they are not verified or have no active secret code.`
        );
      } else {
        toast.error(res.error || "Messages could not be delivered.");
      }

      setTitle("");
      setMessage("");
      setIncludeAccessCode(false);
      setIncludePortalUrl(false);
      if (audience === "selected") setSelectedVoterIds([]);
      await loadOverview({ silent: true });
      if (smsConfigured && smsProvider === "arkesel") {
        loadBalance({ silent: true });
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-5 text-left">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-[18px]" />
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Skeleton className="h-9 w-32 rounded-[10px]" />
          <Skeleton className="h-9 w-24 rounded-[10px]" />
        </div>
        <Skeleton className="h-96 rounded-[18px]" />
      </div>
    );
  }

  return (
    <div className="space-y-5 text-left">
      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="SMS Provider"
          value={smsConfigured ? "Arkesel" : "Setup"}
          tone={smsConfigured ? "success" : "warning"}
          icon={MessageSquare}
          hint={
            smsConfigured
              ? webhookSecretConfigured
                ? "Connected with signed webhooks"
                : "Connected (unsigned webhooks)"
              : "Add ARKESEL_API_KEY in Secrets"
          }
        />
        <StatCard
          label="SMS Balance"
          value={
            balanceInfo.loading
              ? "…"
              : balanceInfo.ok && balanceInfo.balance !== null
                ? String(balanceInfo.balance)
                : "—"
          }
          tone="indigo"
          icon={Wallet}
          hint={
            balanceInfo.ok
              ? balanceInfo.mainBalance !== null
                ? `Main balance: ${balanceInfo.mainBalance}`
                : balanceInfo.user || "Available SMS units"
              : balanceInfo.error || "Click Check balance to refresh"
          }
        />
        <StatCard
          label="Verified Voters"
          value={audienceCounts.verified}
          tone="cyan"
          icon={UserCheck}
          hint={`${audienceCounts.verifiedNotVoted} have not voted yet`}
        />
        <StatCard
          label="Messages Sent"
          value={totalSentOrScheduled}
          tone="orange"
          icon={Send}
          hint={`${broadcasts.length} broadcast${broadcasts.length === 1 ? "" : "s"} recorded`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          loading={balanceInfo.loading}
          onClick={() => loadBalance()}
        >
          <Wallet className="w-4 h-4" aria-hidden="true" />
          Check balance
        </Button>
        <Button
          variant="secondary"
          size="sm"
          loading={refreshing}
          onClick={() => loadOverview({ silent: true })}
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {!smsConfigured && (
        <div className="rounded-[16px] border-[1.5px] border-[#D95D14]/75 dark:border-orange-400/45 bg-[#FFF5EB] dark:bg-orange-500/[0.11] p-4 flex items-start gap-3">
          <span className="w-9 h-9 rounded-[10px] bg-[#E25E10] dark:bg-orange-500 text-white flex items-center justify-center shrink-0">
            <AlertCircle className="w-4.5 h-4.5" aria-hidden="true" />
          </span>
          <div className="text-[13.5px] text-[#7A3006] dark:text-orange-200 space-y-1">
            <p className="font-bold">Arkesel API key not configured yet</p>
            <p className="text-[#80553B] dark:text-orange-300/85">
              Add <span className="font-mono font-semibold">ARKESEL_API_KEY</span> and{" "}
              <span className="font-mono font-semibold">ARKESEL_WEBHOOK_SECRET</span> in server
              Secrets to enable live SMS delivery, balance checks, contact sync, and signed delivery
              callbacks. Messages are still logged here safely while setup is pending.
            </p>
          </div>
        </div>
      )}

      {/* Main workspace grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Compose & Schedule SMS */}
        <Card className="xl:col-span-7">
          <CardHeader
            tone="purple"
            icon={Send}
            title="Compose SMS"
            description="Send immediately or schedule an SMS directly to voters from SecureVote."
            action={
              <div className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => setSendMode("now")}
                  className={`inline-flex items-center justify-center h-8.5 px-3.5 rounded-[9px] text-[13px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                    sendMode === "now"
                      ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                      : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                  }`}
                >
                  Send now
                </button>
                <button
                  type="button"
                  onClick={() => setSendMode("schedule")}
                  className={`inline-flex items-center justify-center gap-1.5 h-8.5 px-3.5 rounded-[9px] text-[13px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                    sendMode === "schedule"
                      ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                      : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                  Schedule
                </button>
              </div>
            }
          />
          <CardBody>
            <form onSubmit={handleSubmitSms} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="sms-audience">Recipients</Label>
                  <Select
                    id="sms-audience"
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                  >
                    <option value="verified">
                      All verified voters ({audienceCounts.verified})
                    </option>
                    <option value="verified_not_voted">
                      Verified, not voted yet ({audienceCounts.verifiedNotVoted})
                    </option>
                    <option value="selected">
                      Specific voter(s) ({selectedCount} selected)
                    </option>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="sms-title">Message label</Label>
                  <Input
                    id="sms-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Voting reminder"
                    maxLength={100}
                  />
                </div>
              </div>

              {sendMode === "schedule" && (
                <div>
                  <Label htmlFor="sms-schedule">Schedule date &amp; time</Label>
                  <Input
                    id="sms-schedule"
                    type="datetime-local"
                    value={scheduleAt}
                    min={getMinScheduleInput()}
                    onChange={(e) => setScheduleAt(e.target.value)}
                    required
                  />
                  <p className="mt-1 text-[12px] text-[var(--sv-text-muted)]">
                    Arkesel queues scheduled messages for delivery at this local time (at least 1 minute in the future).
                  </p>
                </div>
              )}

              {audience === "selected" && (
                <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-3 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="relative flex-1">
                      <Search
                        className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <Input
                        value={voterSearch}
                        onChange={(e) => setVoterSearch(e.target.value)}
                        placeholder="Search voter name or phone…"
                        className="pl-9 h-9 text-[13px]"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={selectAllOnPage}
                        className="text-[12px] font-semibold text-[var(--sv-accent)] hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                      >
                        Select page
                      </button>
                      {selectedCount > 0 && (
                        <button
                          type="button"
                          onClick={clearSelection}
                          className="text-[12px] font-semibold text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                        >
                          Clear ({selectedCount})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-[var(--sv-border)] rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface)]">
                    {voters.length === 0 ? (
                      <p className="p-3 text-[12.5px] text-[var(--sv-text-muted)] text-center">
                        No voters match your search.
                      </p>
                    ) : (
                      voters.map((voter) => {
                        const checked = selectedVoterIds.includes(voter.id);
                        return (
                          <label
                            key={voter.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-[var(--sv-surface-subtle)] transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleVoterSelection(voter)}
                                className="w-4 h-4 rounded border-[var(--sv-border)] accent-indigo-600 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-[13px] font-semibold text-[var(--sv-text)] truncate">
                                  {voter.name}
                                </p>
                                <p className="text-[12px] font-mono text-[var(--sv-text-muted)] truncate">
                                  {voter.phone || "No phone"}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {includeAccessCode && !voter.hasActiveCode && (
                                <span className="text-[11px] font-medium text-[var(--sv-warning-text)]">
                                  No active code
                                </span>
                              )}
                              <Badge tone={voter.hasVoted ? "success" : "neutral"}>
                                {voter.hasVoted ? "Voted" : voter.status}
                              </Badge>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>

                  {votersPagination.total > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--sv-text-muted)] pt-1">
                      <span className="tabular-nums">
                        Showing{" "}
                        <strong className="text-[var(--sv-text)] font-semibold">
                          {votersPagination.total === 0
                            ? 0
                            : (votersPagination.page - 1) * votersPagination.pageSize + 1}
                          –
                          {Math.min(
                            votersPagination.page * votersPagination.pageSize,
                            votersPagination.total
                          )}
                        </strong>{" "}
                        of{" "}
                        <strong className="text-[var(--sv-text)] font-semibold">
                          {votersPagination.total.toLocaleString()}
                        </strong>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums mr-1">
                          Page {votersPagination.page} / {Math.max(votersPagination.totalPages, 1)}
                        </span>
                        <button
                          type="button"
                          disabled={votersPagination.page <= 1}
                          onClick={() => setVoterPage((p) => Math.max(p - 1, 1))}
                          aria-label="Previous voters page"
                          className="inline-flex items-center gap-0.5 h-7.5 px-2.5 rounded-[8px] border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] font-semibold enabled:hover:bg-[var(--sv-surface-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Prev
                        </button>
                        <button
                          type="button"
                          disabled={votersPagination.page >= Math.max(votersPagination.totalPages, 1)}
                          onClick={() =>
                            setVoterPage((p) => Math.min(p + 1, Math.max(votersPagination.totalPages, 1)))
                          }
                          aria-label="Next voters page"
                          className="inline-flex items-center gap-0.5 h-7.5 px-2.5 rounded-[8px] border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] font-semibold enabled:hover:bg-[var(--sv-surface-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                        >
                          Next
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <Label htmlFor="sms-message" className="mb-0">
                    Message
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setTitle(tpl.title);
                          setMessage(tpl.message);
                        }}
                        className="h-7 px-2.5 rounded-[8px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] text-[11.5px] font-semibold text-[var(--sv-text-secondary)] hover:border-[var(--sv-accent-border)] hover:text-[var(--sv-accent)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Textarea
                  id="sms-message"
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Hello {{name}}, voting opens at 8:00 AM. Cast your ballot securely through the voter portal."
                  maxLength={480}
                  required
                />
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--sv-text-muted)]">
                  <span>
                    Tokens: <code className="font-mono">{"{{name}}"}</code>,{" "}
                    <code className="font-mono">{"{{fullName}}"}</code>
                    {includeAccessCode && (
                      <>
                        , <code className="font-mono">{"{{code}}"}</code>
                      </>
                    )}
                    {includePortalUrl && (
                      <>
                        , <code className="font-mono">{"{{portalUrl}}"}</code>
                      </>
                    )}
                  </span>
                  <span className="tabular-nums font-medium">
                    {previewText.length} chars · {segmentCount} SMS segment
                    {segmentCount === 1 ? "" : "s"}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-3">
                  <input
                    type="checkbox"
                    checked={includeAccessCode}
                    onChange={(e) => setIncludeAccessCode(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-[var(--sv-border)] accent-indigo-600 shrink-0"
                  />
                  <span className="text-[13px] text-[var(--sv-text-secondary)]">
                    <strong className="font-semibold text-[var(--sv-text)]">
                      Include voter&apos;s active access code
                    </strong>
                    <span className="block text-[12px] text-[var(--sv-text-muted)]">
                      Uses each verified voter&apos;s existing secret code without generating a new one. Unverified or revoked voters are excluded.
                      {targetCount > 0 && (
                        <span className="block mt-1 font-medium text-[var(--sv-text-secondary)] tabular-nums">
                          {eligibleCodeCount} of {targetCount} selected recipient{targetCount === 1 ? "" : "s"} ha{eligibleCodeCount === 1 ? "s" : "ve"} an active secret code.
                        </span>
                      )}
                    </span>
                  </span>
                </label>

                <div className="rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-3 space-y-2.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePortalUrl}
                      onChange={(e) => setIncludePortalUrl(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-[var(--sv-border)] accent-indigo-600 shrink-0"
                    />
                    <span className="text-[13px] text-[var(--sv-text-secondary)]">
                      <strong className="font-semibold text-[var(--sv-text)]">
                        Include Voter Portal URL
                      </strong>
                      <span className="block text-[12px] text-[var(--sv-text-muted)]">
                        Appends a direct link to the voting portal (or replaces <code className="font-mono">{"{{portalUrl}}"}</code> in your message).
                      </span>
                    </span>
                  </label>
                  {includePortalUrl && (
                    <div className="pl-6.5">
                      <Label htmlFor="sms-portal-url" className="text-[12px] mb-1">
                        Voter Portal URL
                      </Label>
                      <Input
                        id="sms-portal-url"
                        type="url"
                        value={portalUrl}
                        onChange={(e) => setPortalUrl(e.target.value)}
                        placeholder="https://vote.example.org/login/voter"
                        className="h-9 text-[13px] font-mono"
                        required={includePortalUrl}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Preview */}
              <div className="rounded-[14px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11.5px] font-bold text-[var(--sv-text-muted)]">
                  <span>Preview · From {senderId}</span>
                  <span>
                    {targetCount} recipient{targetCount === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="text-[13.5px] text-[var(--sv-text)] whitespace-pre-wrap leading-relaxed">
                  {previewText}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                {canBroadcast ? (
                  <Button type="submit" loading={sending} disabled={sending || targetCount === 0}>
                    {sendMode === "schedule" ? (
                      <CalendarClock className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                    {sendMode === "schedule"
                      ? `Schedule for ${targetCount} voter${targetCount === 1 ? "" : "s"}`
                      : `Send to ${targetCount} voter${targetCount === 1 ? "" : "s"}`}
                  </Button>
                ) : (
                  <p className="text-[12.5px] font-medium text-[var(--sv-text-muted)]">
                    Read-only access — sending SMS requires broadcast permission.
                  </p>
                )}
              </div>
            </form>
          </CardBody>
        </Card>

        {/* Right column: Arkesel Settings, Contacts & Webhook */}
        <div className="xl:col-span-5 space-y-6">
          <Card>
            <CardHeader
              tone="blue"
              icon={CloudUpload}
              title="Arkesel Sender & Contacts"
              description="Configure the sender name and phone book used for voter messages."
            />
            <CardBody>
              <form onSubmit={handleSaveConfig} className="space-y-4">
                <div>
                  <Label htmlFor="arkesel-sender">Sender ID</Label>
                  <Input
                    id="arkesel-sender"
                    value={senderId}
                    onChange={(e) => setSenderId(e.target.value)}
                    placeholder="SecureVote"
                    maxLength={11}
                  />
                  <p className="mt-1 text-[12px] text-[var(--sv-text-muted)]">
                    Up to 11 alphanumeric characters. Must be approved on your Arkesel account.
                  </p>
                </div>

                <div>
                  <Label htmlFor="arkesel-phonebook">Phone book name</Label>
                  <Input
                    id="arkesel-phonebook"
                    value={phoneBook}
                    onChange={(e) => setPhoneBook(e.target.value)}
                    placeholder="SecureVote Voters"
                    maxLength={60}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {canConfigure && (
                    <>
                      <Button type="submit" loading={savingConfig}>
                        <Save className="w-4 h-4" aria-hidden="true" />
                        Save settings
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        loading={syncingContacts}
                        disabled={audienceCounts.verified === 0}
                        onClick={handleSyncContacts}
                      >
                        <CloudUpload className="w-4 h-4" aria-hidden="true" />
                        Sync verified voters
                      </Button>
                    </>
                  )}
                </div>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              tone={webhookSecretConfigured ? "green" : "orange"}
              icon={Check}
              title="Delivery Callback Webhook"
              description="Paste this URL in Arkesel to receive live delivery status updates inside SecureVote."
              action={
                <Badge tone={webhookSecretConfigured ? "success" : "warning"}>
                  {webhookSecretConfigured ? "Signed (HMAC)" : "Unsigned"}
                </Badge>
              }
            />
            <CardBody className="space-y-3">
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={webhookUrl}
                  aria-label="Arkesel webhook callback URL"
                  className="font-mono text-[12px]"
                />
                <Button variant="secondary" type="button" onClick={handleCopyWebhook}>
                  {copiedWebhook ? (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  )}
                  {copiedWebhook ? "Copied" : "Copy"}
                </Button>
              </div>
              <p className="text-[12.5px] text-[var(--sv-text-muted)] leading-relaxed">
                When <span className="font-mono font-semibold text-[var(--sv-text-secondary)]">ARKESEL_WEBHOOK_SECRET</span> is
                set in server Secrets, every callback is verified against{" "}
                <span className="font-mono">X-Arkesel-Webhook-Timestamp</span>,{" "}
                <span className="font-mono">X-Arkesel-Webhook-Signature</span>, and{" "}
                <span className="font-mono">X-Arkesel-Webhook-Id</span>.
              </p>
              <div className="rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-3 text-[12px] space-y-1 text-[var(--sv-text-secondary)]">
                <p className="font-bold text-[var(--sv-text)]">Server environment keys</p>
                <p>
                  <code className="font-mono">ARKESEL_API_KEY</code> — required for sending,
                  scheduling, balance checks, and contact sync.
                </p>
                <p>
                  <code className="font-mono">ARKESEL_WEBHOOK_SECRET</code> — verifies signed
                  delivery callbacks.
                </p>
                <p className="text-[var(--sv-text-muted)]">
                  Keys are never stored in the browser or database.
                </p>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* Activity tabs: Broadcast History & Individual Delivery Logs */}
      <Card>
        <CardHeader
          tone="purple"
          icon={MessageSquare}
          title="Messaging Activity"
          description="Track broadcasts, scheduled SMS campaigns, and automatic post-vote confirmations."
          action={
            <div className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setActivityTab("broadcasts")}
                className={`inline-flex items-center justify-center h-8.5 px-3.5 rounded-[9px] text-[13px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                  activityTab === "broadcasts"
                    ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                    : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                }`}
              >
                Broadcasts ({broadcasts.length})
              </button>
              <button
                type="button"
                onClick={() => setActivityTab("logs")}
                className={`inline-flex items-center justify-center h-8.5 px-3.5 rounded-[9px] text-[13px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                  activityTab === "logs"
                    ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                    : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                }`}
              >
                Delivery log ({deliveryLogs.length})
              </button>
            </div>
          }
        />
        <CardBody className="p-0">
          {activityTab === "broadcasts" ? (
            broadcasts.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={Users}
                  title="No broadcasts yet"
                  description="Pre-election updates and scheduled SMS campaigns you send will appear here."
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--sv-border)]">
                {broadcasts.map((item) => (
                  <div key={item.id} className="p-4 sm:px-6 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[14px] font-bold text-[var(--sv-text)]">{item.title}</p>
                        <p className="text-[12px] text-[var(--sv-text-muted)] flex flex-wrap items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{formatTimestamp(item.createdAt)}</span>
                          <span>· {audienceLabel(item.audience)}</span>
                          {item.senderId && <span>· From {item.senderId}</span>}
                          {item.sentBy && <span>· By {item.sentBy}</span>}
                          {item.scheduledFor && (
                            <span className="font-semibold text-[var(--sv-accent)]">
                              · Scheduled {formatTimestamp(item.scheduledFor)}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.sentCount > 0 && (
                          <Badge tone="success">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            {item.sentCount} sent
                          </Badge>
                        )}
                        {item.scheduledCount > 0 && (
                          <Badge tone="accent">
                            <CalendarClock className="w-3 h-3" aria-hidden="true" />
                            {item.scheduledCount} scheduled
                          </Badge>
                        )}
                        {item.failedCount > 0 && (
                          <Badge tone="danger">{item.failedCount} failed</Badge>
                        )}
                        {item.notConfiguredCount > 0 && (
                          <Badge tone="warning">{item.notConfiguredCount} pending setup</Badge>
                        )}
                        {(canEdit || canDelete) && (
                          <div className="flex items-center gap-1 ml-1">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditBroadcast(item)}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-[9px] text-[var(--sv-text-muted)] hover:text-[var(--sv-accent)] hover:bg-[var(--sv-surface-subtle)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                                aria-label={`Edit ${item.title || "broadcast"}`}
                                title="Edit record"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteBroadcast(item)}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-[9px] text-[var(--sv-text-muted)] hover:text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50"
                                aria-label={`Delete ${item.title || "broadcast"}`}
                                title="Delete record"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="text-[13px] text-[var(--sv-text-secondary)] whitespace-pre-wrap">
                      {item.message}
                    </p>
                    {item.sampleError && (
                      <p className="text-[12px] text-[var(--sv-danger-text)]">{item.sampleError}</p>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : deliveryLogs.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={MessageSquare}
                title="No SMS delivery records yet"
                description="Vote confirmations, broadcasts, and Arkesel webhook updates will appear here."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] text-[11.5px] font-bold uppercase tracking-wide text-[var(--sv-text-muted)]">
                    <th className="py-3 px-4 sm:px-6">Recipient</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Message</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4 sm:px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sv-border)] text-[13px]">
                  {deliveryLogs.map((log) => {
                    const meta = statusBadgeMeta(log.status);
                    return (
                      <tr key={log.id} className="hover:bg-[var(--sv-surface-subtle)]/50">
                        <td className="py-3 px-4 sm:px-6">
                          <p className="font-semibold text-[var(--sv-text)]">
                            {log.recipientName || "—"}
                          </p>
                          <p className="text-[12px] font-mono text-[var(--sv-text-muted)]">
                            {log.phone || "—"}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-[var(--sv-text-secondary)] whitespace-nowrap">
                          {typeLabel(log.type)}
                        </td>
                        <td className="py-3 px-4 max-w-[280px]">
                          <p className="truncate text-[var(--sv-text-secondary)]" title={log.preview}>
                            {log.preview || "—"}
                          </p>
                          {log.error && (
                            <p className="text-[11.5px] text-[var(--sv-danger-text)] truncate" title={log.error}>
                              {log.error}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="py-3 px-4 text-[12px] text-[var(--sv-text-muted)] whitespace-nowrap">
                          {log.scheduledFor
                            ? `Sched. ${formatTimestamp(log.scheduledFor)}`
                            : formatTimestamp(log.createdAt)}
                        </td>
                        <td className="py-3 px-4 sm:px-6 whitespace-nowrap">
                          {(canEdit || canDelete) && (
                            <div className="flex items-center justify-end gap-1">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openEditLog(log)}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-[9px] text-[var(--sv-text-muted)] hover:text-[var(--sv-accent)] hover:bg-[var(--sv-surface-subtle)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                                  aria-label={`Edit SMS record for ${log.recipientName || log.phone}`}
                                  title="Edit record"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLog(log)}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-[9px] text-[var(--sv-text-muted)] hover:text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50"
                                  aria-label={`Delete SMS record for ${log.recipientName || log.phone}`}
                                  title="Delete record"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Edit Broadcast Modal */}
      <Modal
        open={Boolean(editingBroadcast)}
        onClose={() => setEditingBroadcast(null)}
        title="Edit SMS Broadcast"
        description="Updates the saved broadcast record in SecureVote. Already transmitted messages cannot be recalled from carriers."
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setEditingBroadcast(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-sms-broadcast-form"
              loading={savingBroadcast}
              disabled={savingBroadcast}
            >
              Save changes
            </Button>
          </div>
        }
      >
        <form id="edit-sms-broadcast-form" onSubmit={handleSaveBroadcast} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="edit-broadcast-title">Message label</Label>
              <Input
                id="edit-broadcast-title"
                value={broadcastForm.title}
                onChange={(e) => setBroadcastForm((prev) => ({ ...prev, title: e.target.value }))}
                maxLength={100}
                required
              />
            </div>
            <div>
              <Label htmlFor="edit-broadcast-sender">Sender ID</Label>
              <Input
                id="edit-broadcast-sender"
                value={broadcastForm.senderId}
                onChange={(e) => setBroadcastForm((prev) => ({ ...prev, senderId: e.target.value }))}
                maxLength={11}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="edit-broadcast-schedule">Scheduled date &amp; time (optional)</Label>
            <Input
              id="edit-broadcast-schedule"
              type="datetime-local"
              value={broadcastForm.scheduledFor}
              onChange={(e) =>
                setBroadcastForm((prev) => ({ ...prev, scheduledFor: e.target.value }))
              }
            />
          </div>

          <div>
            <Label htmlFor="edit-broadcast-message">Message</Label>
            <Textarea
              id="edit-broadcast-message"
              rows={4}
              value={broadcastForm.message}
              onChange={(e) => setBroadcastForm((prev) => ({ ...prev, message: e.target.value }))}
              maxLength={480}
              required
            />
          </div>
        </form>
      </Modal>

      {/* Edit Delivery Log Modal */}
      <Modal
        open={Boolean(editingLog)}
        onClose={() => setEditingLog(null)}
        title="Edit SMS Record"
        description="Updates this saved delivery log entry in SecureVote."
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setEditingLog(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-sms-log-form"
              loading={savingLog}
              disabled={savingLog}
            >
              Save changes
            </Button>
          </div>
        }
      >
        <form id="edit-sms-log-form" onSubmit={handleSaveLog} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="edit-log-recipient">Recipient name</Label>
              <Input
                id="edit-log-recipient"
                value={logForm.recipientName}
                onChange={(e) =>
                  setLogForm((prev) => ({ ...prev, recipientName: e.target.value }))
                }
                maxLength={120}
              />
            </div>
            <div>
              <Label htmlFor="edit-log-phone">Phone number</Label>
              <Input
                id="edit-log-phone"
                value={logForm.phone}
                onChange={(e) => setLogForm((prev) => ({ ...prev, phone: e.target.value }))}
                maxLength={40}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="edit-log-status">Status</Label>
              <Select
                id="edit-log-status"
                value={logForm.status}
                onChange={(e) => setLogForm((prev) => ({ ...prev, status: e.target.value }))}
              >
                <option value="delivered">Delivered</option>
                <option value="sent">Sent</option>
                <option value="scheduled">Scheduled</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="expired">Expired</option>
                <option value="not_configured">Pending setup</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="edit-log-schedule">Scheduled time (optional)</Label>
              <Input
                id="edit-log-schedule"
                type="datetime-local"
                value={logForm.scheduledFor}
                onChange={(e) =>
                  setLogForm((prev) => ({ ...prev, scheduledFor: e.target.value }))
                }
              />
            </div>
          </div>

          <div>
            <Label htmlFor="edit-log-preview">Message</Label>
            <Textarea
              id="edit-log-preview"
              rows={3}
              value={logForm.preview}
              onChange={(e) => setLogForm((prev) => ({ ...prev, preview: e.target.value }))}
              maxLength={480}
              required
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default SmsManagement;
