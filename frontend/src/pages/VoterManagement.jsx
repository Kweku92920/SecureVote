import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  UserPlus,
  Upload,
  Search,
  Pencil,
  Trash2,
  ArrowUpDown,
  Users,
  ChevronLeft,
  ChevronRight,
  Clock,
  Vote,
  TrendingUp,
  MessageSquare,
  Megaphone,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RotateCcw,
  PauseCircle,
  Play,
  Ban,
  X,
} from "lucide-react";
import VoterRow from "../components/VoterRow";
import AddVoterModal from "../components/AddVoterModal";
import ImportCsvModal from "../components/ImportCsvModal";
import StatCard from "../components/StatCard";
import { api } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import { useLanguage } from "../context/LanguageContext";
import { Badge, Button, Card, EmptyState, Input, Label, Modal, Select, Skeleton } from "../components/ui";

const PAGE_SIZE_OPTIONS = [15, 25, 50, 100];
const DEFAULT_STATS = { total: 0, voted: 0, notVoted: 0, turnoutPct: 0, verified: 0, pending: 0 };
const DISMISSED_JOB_KEY = "sv_dismissed_import_job_id";

const isJobActive = (job) =>
  Boolean(
    job &&
      (job.status === "uploading" ||
        job.status === "queued" ||
        job.status === "processing" ||
        job.isStopping ||
        job.isCancelling)
  );

const isJobDone = (job) =>
  Boolean(
    job &&
      (job.status === "completed" ||
        job.status === "completed_with_errors" ||
        job.status === "failed" ||
        job.status === "cancelled") &&
      !job.isCancelling
  );

const VoterManagement = ({ user }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const canCreate = hasPermission(user, "voters:create");
  const canEdit = hasPermission(user, "voters:edit");
  const canApprove = hasPermission(user, "voters:approve");
  const canImport = hasPermission(user, "voters:import");
  const canRegenerate = hasPermission(user, "voters:regenerate");
  const canVerifySms = hasPermission(user, "voters:verify_sms");
  const canDelete = hasPermission(user, "voters:delete");
  const canBroadcastSms = hasPermission(user, "sms:broadcast");
  const [filterType, setFilterType] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [isAddVoterOpen, setIsAddVoterOpen] = useState(false);
  const [editingVoter, setEditingVoter] = useState(null);
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [bulkStatus, setBulkStatus] = useState("Verified");
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [isImportCsvOpen, setIsImportCsvOpen] = useState(false);
  const [importModalJob, setImportModalJob] = useState(null);
  const [activeJob, setActiveJob] = useState(null);
  const [retryingJob, setRetryingJob] = useState(false);
  const [stoppingJob, setStoppingJob] = useState(false);
  const [resumingJob, setResumingJob] = useState(false);
  const [cancellingJob, setCancellingJob] = useState(false);
  const [voters, setVoters] = useState([]);
  const [totalMatching, setTotalMatching] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [metrics, setMetrics] = useState(DEFAULT_STATS);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedVoters, setSelectedVoters] = useState([]);
  const [smsConfigured, setSmsConfigured] = useState(true);
  const [sendingSmsIds, setSendingSmsIds] = useState([]);
  const [revokingSessionIds, setRevokingSessionIds] = useState([]);
  const [bulkSendingSms, setBulkSendingSms] = useState(false);
  const requestIdRef = useRef(0);
  const stalledPollsRef = useRef(0);
  const lastJobProgressRef = useRef({ processedBatches: -1, processedCount: -1 });
  const confirm = useConfirm();

  // Debounce search input so typing never floods the database
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadVoters = useCallback(
    async ({ silent = false } = {}) => {
      const reqId = ++requestIdRef.current;
      try {
        if (!silent) setIsLoading(true);
        const params = new URLSearchParams({
          paginated: "1",
          page: String(page),
          pageSize: String(pageSize),
          filter: filterType,
          sortBy,
          sortDir,
        });
        if (debouncedSearch) params.set("search", debouncedSearch);

        const data = await api.get(`/voters?${params.toString()}`);
        if (reqId !== requestIdRef.current) return;

        if (Array.isArray(data)) {
          setVoters(data);
          setTotalMatching(data.length);
          setTotalPages(Math.max(Math.ceil(data.length / pageSize), 1));
        } else {
          setVoters(Array.isArray(data.items) ? data.items : []);
          setTotalMatching(Number(data.total) || 0);
          setTotalPages(Math.max(Number(data.totalPages) || 1, 1));
          if (data.stats) setMetrics(data.stats);
          if (typeof data.page === "number" && data.page !== page) {
            setPage(data.page);
          }
        }
      } catch (error) {
        if (reqId === requestIdRef.current) {
          toast.error(error.message);
        }
      } finally {
        if (reqId === requestIdRef.current && !silent) {
          setIsLoading(false);
        }
      }
    },
    [page, pageSize, filterType, debouncedSearch, sortBy, sortDir]
  );

  useEffect(() => {
    loadVoters();
  }, [loadVoters]);

  // Fetch SMS configuration and latest import job status once on mount
  useEffect(() => {
    let cancelled = false;
    api
      .get("/voters/sms-status")
      .then((status) => {
        if (!cancelled && status && typeof status.smsConfigured === "boolean") {
          setSmsConfigured(status.smsConfigured);
        }
      })
      .catch(() => null);

    api
      .get("/voters/import/jobs")
      .then((jobs) => {
        if (cancelled || !Array.isArray(jobs) || !jobs.length) return;
        const dismissedId = (() => {
          try {
            return sessionStorage.getItem(DISMISSED_JOB_KEY) || "";
          } catch {
            return "";
          }
        })();
        const runningOrStopped = jobs.find(
          (j) => isJobActive(j) || (j.status === "stopped" && j.id !== dismissedId)
        );
        if (runningOrStopped) {
          setActiveJob(runningOrStopped);
          return;
        }
        const newest = jobs[0];
        const ageMs = newest?.updatedAt ? Date.now() - new Date(newest.updatedAt).getTime() : Infinity;
        if (newest && newest.id !== dismissedId && ageMs < 15 * 60 * 1000) {
          setActiveJob(newest);
        }
      })
      .catch(() => null);

    return () => {
      cancelled = true;
    };
  }, []);

  const activeJobId = activeJob?.id || "";
  const activeJobRunning = isJobActive(activeJob);

  // Poll active background import job when modal is closed
  useEffect(() => {
    if (!activeJobId || !activeJobRunning || isImportCsvOpen) return undefined;

    let cancelled = false;
    let timer = null;

    const poll = async () => {
      try {
        let nextJob = await api.get(`/voters/import/jobs/${activeJobId}`);
        if (cancelled) return;

        const prev = lastJobProgressRef.current;
        const progressed =
          nextJob.processedBatches !== prev.processedBatches ||
          nextJob.processedCount !== prev.processedCount;

        if (progressed) {
          stalledPollsRef.current = 0;
          lastJobProgressRef.current = {
            processedBatches: nextJob.processedBatches,
            processedCount: nextJob.processedCount,
          };
        } else if (
          (nextJob.status === "queued" || nextJob.status === "processing") &&
          !nextJob.stopRequested &&
          !nextJob.cancelRequested
        ) {
          stalledPollsRef.current += 1;
          if (stalledPollsRef.current >= 2 && canImport) {
            stalledPollsRef.current = 0;
            nextJob = await api
              .post(`/voters/import/jobs/${activeJobId}/tick`, {})
              .catch(() => nextJob);
          }
        }

        if (cancelled) return;
        setActiveJob(nextJob);
        if (isJobDone(nextJob)) {
          await loadVoters({ silent: true });
          if (nextJob.status === "completed") {
            toast.success(
              `Import complete: ${nextJob.insertedCount.toLocaleString()} added, ${nextJob.updatedCount.toLocaleString()} updated.`
            );
          } else if (nextJob.status === "completed_with_errors") {
            toast.warning(
              `Import finished with issues: ${nextJob.insertedCount.toLocaleString()} added, ${nextJob.errorCount.toLocaleString()} errors.`
            );
          } else if (nextJob.status === "cancelled") {
            toast.info(
              `Import cancelled. ${Number(nextJob.insertedCount || 0).toLocaleString()} added voter records were preserved.`
            );
          } else {
            toast.error("Background voter import failed. Click Retry to resume.");
          }
          return;
        }
        if (nextJob.status === "stopped" && !nextJob.isStopping) {
          await loadVoters({ silent: true });
          return;
        }
      } catch {
        // Keep polling gently on transient network errors
      }
      if (!cancelled) {
        timer = setTimeout(poll, 1500);
      }
    };

    timer = setTimeout(poll, 900);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeJobId, activeJobRunning, isImportCsvOpen, canImport, loadVoters]);

  const handleJobStarted = useCallback((job) => {
    try {
      sessionStorage.removeItem(DISMISSED_JOB_KEY);
    } catch {
      // ignore storage failures
    }
    stalledPollsRef.current = 0;
    lastJobProgressRef.current = { processedBatches: -1, processedCount: -1 };
    setActiveJob(job);
  }, []);

  const handleJobUpdated = useCallback((job) => {
    setActiveJob(job);
  }, []);

  const handleJobComplete = useCallback(
    async (job) => {
      setActiveJob(job);
      await loadVoters({ silent: true });
      if (job.status === "completed") {
        toast.success(
          `Import complete: ${job.insertedCount.toLocaleString()} added, ${job.updatedCount.toLocaleString()} updated.`
        );
      } else if (job.status === "completed_with_errors") {
        toast.warning(
          `Import finished with issues: ${job.insertedCount.toLocaleString()} added, ${job.errorCount.toLocaleString()} errors.`
        );
      } else if (job.status === "cancelled") {
        toast.info(
          `Import cancelled. ${Number(job.insertedCount || 0).toLocaleString()} added voter records were preserved.`
        );
      } else if (job.status === "failed") {
        toast.error("Voter import failed. You can retry failed batches.");
      }
    },
    [loadVoters]
  );

  const handleStopBannerJob = async () => {
    if (!activeJob?.id || stoppingJob || cancellingJob) return;
    try {
      setStoppingJob(true);
      const updated = await api.post(`/voters/import/jobs/${activeJob.id}/stop`, {});
      setActiveJob(updated);
      await loadVoters({ silent: true });
      toast.info(
        updated.isStopping
          ? "Stopping import safely after the current batch finishes."
          : "Voter import stopped. Imported records are preserved."
      );
    } catch (error) {
      toast.error(error.message);
    } finally {
      setStoppingJob(false);
    }
  };

  const handleResumeBannerJob = async () => {
    if (!activeJob?.id || resumingJob || cancellingJob) return;
    try {
      setResumingJob(true);
      const updated = await api.post(`/voters/import/jobs/${activeJob.id}/resume`, {});
      stalledPollsRef.current = 0;
      setActiveJob(updated);
      toast.info("Resuming voter import.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setResumingJob(false);
    }
  };

  const handleCancelBannerJob = async () => {
    if (!activeJob?.id || cancellingJob) return;
    const confirmed = await confirm({
      title: "Cancel voter import?",
      message:
        "This will permanently stop the import and cancel all remaining batches. Voters that have already been imported will be kept safely and will not be deleted. Cancelled imports cannot be resumed.",
      confirmText: "Cancel import",
      cancelText: "Keep running",
      danger: true,
    });
    if (!confirmed) return;
    try {
      setCancellingJob(true);
      const updated = await api.post(`/voters/import/jobs/${activeJob.id}/cancel`, {});
      setActiveJob(updated);
      await loadVoters({ silent: true });
      toast.info(
        `Import cancelled. ${Number(updated.insertedCount || 0).toLocaleString()} added voter records were preserved.`
      );
    } catch (error) {
      toast.error(error.message);
    } finally {
      setCancellingJob(false);
    }
  };

  const handleRetryBannerJob = async () => {
    if (!activeJob?.id || retryingJob) return;
    try {
      setRetryingJob(true);
      const updated = await api.post(`/voters/import/jobs/${activeJob.id}/retry`, {});
      stalledPollsRef.current = 0;
      setActiveJob(updated);
      toast.info("Retrying failed import batches.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setRetryingJob(false);
    }
  };

  const handleDismissBanner = () => {
    if (activeJob?.id) {
      try {
        sessionStorage.setItem(DISMISSED_JOB_KEY, activeJob.id);
      } catch {
        // ignore storage failures
      }
    }
    setActiveJob(null);
  };

  const handleAddVoter = async (newVoter) => {
    try {
      await api.post("/voters", newVoter);
      toast.success("Voter created with a one-time access code.");
      await loadVoters({ silent: true });
    } catch (error) {
      toast.error(error.message);
      throw error;
    }
  };

  const handleUpdateVoter = async (voterId, updatedData) => {
    try {
      const updated = await api.patch(`/voters/${voterId}`, updatedData);
      setVoters((prev) => prev.map((voter) => (voter.id === updated.id ? updated : voter)));
      toast.success("Voter updated.");
      await loadVoters({ silent: true });
    } catch (error) {
      toast.error(error.message);
      throw error;
    }
  };

  const handleRegenerate = async (voterId) => {
    try {
      const updated = await api.patch(`/voters/${voterId}/regenerate`, {});
      setVoters((prev) => prev.map((voter) => (voter.id === updated.id ? updated : voter)));
      toast.success("Access code regenerated.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleRevokeSession = async (voter) => {
    const confirmed = await confirm({
      title: "End active voter session?",
      message: `This will immediately sign out ${voter.name} from their current device so their voting code can be used again.`,
      confirmText: "End session",
      cancelText: "Keep active",
    });
    if (!confirmed) return;
    try {
      setRevokingSessionIds((prev) => [...prev, voter.id]);
      await api.post(`/voters/${voter.id}/revoke-session`, {});
      setVoters((prev) =>
        prev.map((row) =>
          row.id === voter.id
            ? { ...row, hasActiveSession: false, activeSessionExpiresAt: null }
            : row
        )
      );
      toast.success(`Ended active session for ${voter.name}.`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setRevokingSessionIds((prev) => prev.filter((id) => id !== voter.id));
    }
  };

  const handleDelete = async (voterId) => {
    const shouldDelete = await confirm({
      title: "Delete voter?",
      message: "This will permanently delete the voter record and their access code.",
      confirmText: "Delete voter",
      cancelText: "Keep voter",
    });
    if (!shouldDelete) return;
    try {
      await api.delete(`/voters/${voterId}`);
      setSelectedVoters((prev) => prev.filter((id) => id !== voterId));
      toast.success("Voter deleted.");
      await loadVoters({ silent: true });
    } catch (error) {
      toast.error(error.message);
    }
  };

  const toggleSort = (field) => {
    if (sortBy === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(field);
      setSortDir("asc");
    }
  };

  const handleSendSmsToVoter = async (voter) => {
    try {
      setSendingSmsIds((prev) => [...prev, voter.id]);
      const result = await api.post("/voters/send-verification-sms", {
        voterIds: [voter.id],
        force: voter.smsStatus === "sent" || voter.smsStatus === "failed" || voter.smsStatus === "not_configured",
      });
      setSmsConfigured(Boolean(result.smsConfigured));
      const outcome = result.results?.[0];
      if (outcome) {
        setVoters((prev) =>
          prev.map((row) =>
            row.id === voter.id
              ? {
                  ...row,
                  smsStatus: outcome.status,
                  smsVerificationCode: outcome.code,
                  smsSentAt: outcome.sentAt,
                  smsError: outcome.error,
                }
              : row
          )
        );
      }
      if (result.sent > 0) {
        toast.success(`SMS verification sent to ${voter.name}.`);
      } else if (result.notConfigured > 0) {
        toast.warning("Receipt code generated. Set SMS provider environment variables to deliver live SMS.");
      } else {
        toast.error(outcome?.error || "Unable to send SMS verification.");
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSendingSmsIds((prev) => prev.filter((id) => id !== voter.id));
    }
  };

  const handleBulkSendSms = async (mode = "all_voted") => {
    const payload = mode === "selected" ? { mode: "selected", voterIds: selectedVoters } : { mode };
    try {
      setBulkSendingSms(true);
      const result = await api.post("/voters/send-verification-sms", payload);
      setSmsConfigured(Boolean(result.smsConfigured));
      await loadVoters();
      const parts = [];
      if (result.sent) parts.push(`${result.sent} sent`);
      if (result.skipped) parts.push(`${result.skipped} already sent`);
      if (result.notConfigured) parts.push(`${result.notConfigured} pending SMS setup`);
      if (result.failed) parts.push(`${result.failed} failed`);
      if (result.sent > 0) toast.success(`SMS verification: ${parts.join(", ")}.`);
      else if (result.notConfigured > 0) toast.warning(`SMS verification: ${parts.join(", ")}.`);
      else toast.info(parts.length ? `SMS verification: ${parts.join(", ")}.` : "No SMS messages dispatched.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBulkSendingSms(false);
    }
  };

  const safePage = Math.min(page, totalPages);
  const paginatedVoters = voters;

  const toggleVoterSelection = (voterId) => {
    setSelectedVoters((current) =>
      current.includes(voterId) ? current.filter((id) => id !== voterId) : [...current, voterId]
    );
  };

  const toggleAllProcessed = () => {
    const pageIds = paginatedVoters.map((voter) => voter.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedVoters.includes(id));
    setSelectedVoters((current) => {
      if (allSelected) return current.filter((id) => !pageIds.includes(id));
      return Array.from(new Set([...current, ...pageIds]));
    });
  };

  const selectAllMatching = () => {
    const pageIds = paginatedVoters.map((voter) => voter.id);
    setSelectedVoters((current) => Array.from(new Set([...current, ...pageIds])));
  };

  const handleBulkEditOpen = () => {
    if (selectedVoters.length === 1) {
      const target = voters.find((v) => v.id === selectedVoters[0]);
      if (target) {
        setEditingVoter(target);
        return;
      }
    }
    setBulkStatus("Verified");
    setIsBulkEditOpen(true);
  };

  const handleBulkUpdate = async (e) => {
    e.preventDefault();
    if (!selectedVoters.length) return;
    try {
      setIsBulkUpdating(true);
      const result = await api.post("/voters/bulk-update", {
        ids: selectedVoters,
        status: bulkStatus,
      });
      setVoters((prev) =>
        prev.map((voter) =>
          selectedVoters.includes(voter.id) ? { ...voter, status: bulkStatus } : voter
        )
      );
      setIsBulkEditOpen(false);
      setSelectedVoters([]);
      toast.success(`${result.updated} voter records updated to ${bulkStatus}.`);
      await loadVoters({ silent: true });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkDelete = async () => {
    const toDelete = [...selectedVoters];
    const count = toDelete.length;
    if (!count) return;
    const shouldDelete = await confirm({
      title: "Delete selected voters?",
      message: `This will permanently delete ${count} selected voter record${count === 1 ? "" : "s"} and their access codes.`,
      confirmText: "Delete selected",
      cancelText: "Keep voters",
    });
    if (!shouldDelete) return;

    try {
      setIsBulkDeleting(true);
      const result = await api.post("/voters/bulk-delete", { ids: toDelete });
      setSelectedVoters([]);
      toast.success(`${result.deleted} voter record${result.deleted === 1 ? "" : "s"} deleted.`);
      await loadVoters({ silent: true });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleDeleteAllVoters = async () => {
    const total = metrics.total;
    if (!total) return;
    const shouldDelete = await confirm({
      title: "Delete all voters?",
      message: `This will permanently delete all ${total.toLocaleString()} voter record${total === 1 ? "" : "s"}, their access codes, and associated ballots. This action cannot be undone.`,
      confirmText: "Delete all voters",
      cancelText: "Keep voters",
    });
    if (!shouldDelete) return;

    try {
      setIsDeletingAll(true);
      const result = await api.post("/voters/delete-all", { confirm: true });
      setVoters([]);
      setTotalMatching(0);
      setTotalPages(1);
      setMetrics(DEFAULT_STATS);
      setSelectedVoters([]);
      setPage(1);
      toast.success(`All ${result.deleted.toLocaleString()} voter record${result.deleted === 1 ? "" : "s"} deleted.`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsDeletingAll(false);
    }
  };

  const filterTabs = [
    { key: "all", label: `All (${metrics.total.toLocaleString()})` },
    { key: "voted", label: `Voted (${metrics.voted.toLocaleString()})` },
    { key: "not_voted", label: `Not voted (${metrics.notVoted.toLocaleString()})` },
    { key: "verified", label: `Verified (${metrics.verified.toLocaleString()})` },
    { key: "pending", label: `Pending (${metrics.pending.toLocaleString()})` },
  ];

  return (
    <div className="space-y-5 text-left">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total registered voters" value={metrics.total.toLocaleString()} tone="indigo" icon={Users} />
        <StatCard label="Voters who voted" value={metrics.voted.toLocaleString()} tone="success" icon={Vote} />
        <StatCard
          label="Not voted yet"
          value={metrics.notVoted.toLocaleString()}
          tone={metrics.notVoted > 0 ? "orange" : "neutral"}
          icon={Clock}
        />
        <StatCard label="Voter turnout" value={`${metrics.turnoutPct}%`} tone="cyan" icon={TrendingUp} />
      </div>

      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="relative w-full xl:max-w-xs">
          <Search
            className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder={t("searchVoters")}
            className="pl-9 h-9.5"
          />
        </div>
        {(canBroadcastSms || canVerifySms || canImport || canCreate) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canBroadcastSms && (
              <Button variant="secondary" size="sm" onClick={() => navigate("/admin/sms")}>
                <Megaphone className="w-4 h-4" aria-hidden="true" />
                Broadcast SMS
              </Button>
            )}
            {canVerifySms && (
              <Button
                variant="secondary"
                size="sm"
                loading={bulkSendingSms}
                disabled={bulkSendingSms || metrics.voted === 0}
                onClick={() => handleBulkSendSms("all_voted_signed_off")}
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                Send SMS to voted
              </Button>
            )}
            {canImport && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setImportModalJob(null);
                  setIsImportCsvOpen(true);
                }}
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                {t("importCsv")}
              </Button>
            )}
            {canCreate && (
              <Button size="sm" onClick={() => setIsAddVoterOpen(true)}>
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {t("addVoter")}
              </Button>
            )}
          </div>
        )}
      </div>

      {activeJob && (
        <div
          className={`rounded-[16px] border-[1.5px] p-4 space-y-2.5 ${
            activeJob.status === "completed"
              ? "border-[#149368]/75 dark:border-emerald-400/45 bg-[#ECFDF5] dark:bg-emerald-500/[0.11]"
              : activeJob.status === "completed_with_errors" || activeJob.status === "stopped"
                ? "border-[#D95D14]/75 dark:border-orange-400/45 bg-[#FFF5EB] dark:bg-orange-500/[0.11]"
                : activeJob.status === "failed" || activeJob.status === "cancelled"
                  ? "border-[#DC3B5E]/75 dark:border-rose-400/45 bg-[#FFF1F3] dark:bg-rose-500/[0.11]"
                  : "border-[#7C63E6]/75 dark:border-violet-400/45 bg-[#F3F0FF] dark:bg-violet-500/[0.11]"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {activeJob.status === "completed" ? (
                <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              ) : activeJob.status === "stopped" ? (
                <PauseCircle className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              ) : activeJob.status === "cancelled" ? (
                <Ban className="w-4.5 h-4.5 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
              ) : activeJob.status === "completed_with_errors" ? (
                <AlertTriangle className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              ) : activeJob.status === "failed" ? (
                <XCircle className="w-4.5 h-4.5 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
              ) : (
                <Loader2 className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-[var(--sv-text)] truncate">
                    CSV import: {activeJob.fileName}
                  </span>
                  <Badge
                    tone={
                      activeJob.status === "completed"
                        ? "success"
                        : activeJob.status === "completed_with_errors" || activeJob.status === "stopped"
                          ? "warning"
                          : activeJob.status === "failed" || activeJob.status === "cancelled"
                            ? "danger"
                            : "indigo"
                    }
                  >
                    {activeJob.status === "completed"
                      ? "Completed"
                      : activeJob.status === "completed_with_errors"
                        ? "Completed with issues"
                        : activeJob.status === "stopped"
                          ? activeJob.isStopping
                            ? "Stopping…"
                            : "Stopped"
                          : activeJob.status === "cancelled"
                            ? activeJob.isCancelling
                              ? "Cancelling…"
                              : "Cancelled"
                            : activeJob.status === "failed"
                              ? "Failed"
                              : `${activeJob.progressPct || 0}%`}
                  </Badge>
                </div>
                <p className="text-[12px] text-[var(--sv-text-muted)] tabular-nums">
                  {Number(activeJob.insertedCount || 0).toLocaleString()} added ·{" "}
                  {Number(activeJob.updatedCount || 0).toLocaleString()} updated ·{" "}
                  {Number(activeJob.duplicateCount || 0).toLocaleString()} duplicates
                  {activeJob.errorCount > 0
                    ? ` · ${Number(activeJob.errorCount).toLocaleString()} errors`
                    : ""}
                  {activeJob.cancelledBatches > 0
                    ? ` · ${Number(activeJob.cancelledBatches).toLocaleString()} batches cancelled`
                    : ""}
                  {isJobActive(activeJob) || activeJob.status === "stopped"
                    ? ` · Batch ${Number(activeJob.processedBatches || 0)}/${Number(
                        activeJob.totalBatches || activeJob.receivedBatches || 0
                      )}`
                    : ""}
                  {activeJob.status === "stopped" && activeJob.stoppedBy
                    ? ` · Stopped by ${activeJob.stoppedBy}`
                    : ""}
                  {activeJob.status === "cancelled" && activeJob.cancelledBy
                    ? ` · Cancelled by ${activeJob.cancelledBy}`
                    : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canImport && activeJob.canStop && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={stoppingJob}
                  disabled={cancellingJob}
                  onClick={handleStopBannerJob}
                >
                  <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  Stop Import
                </Button>
              )}
              {canImport && activeJob.canResume && (
                <Button
                  variant="primary"
                  size="sm"
                  loading={resumingJob}
                  disabled={cancellingJob}
                  onClick={handleResumeBannerJob}
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Resume
                </Button>
              )}
              {canImport && activeJob.canCancel && (
                <Button
                  variant="danger"
                  size="sm"
                  loading={cancellingJob}
                  disabled={stoppingJob || resumingJob}
                  onClick={handleCancelBannerJob}
                >
                  <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                  Cancel Import
                </Button>
              )}
              {canImport && activeJob.canRetry && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={retryingJob}
                  onClick={handleRetryBannerJob}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setImportModalJob(activeJob);
                  setIsImportCsvOpen(true);
                }}
              >
                View details
              </Button>
              {(isJobDone(activeJob) || (activeJob.status === "stopped" && !activeJob.isStopping)) && (
                <button
                  type="button"
                  onClick={handleDismissBanner}
                  aria-label="Dismiss import status"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-[9px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {(isJobActive(activeJob) || activeJob.status === "stopped") && (
            <progress
              max={100}
              value={Number(activeJob.progressPct || 0)}
              aria-label="Voter import job progress"
              className={`w-full h-2 overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--sv-surface)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition-all [&::-moz-progress-bar]:rounded-full ${
                activeJob.status === "stopped"
                  ? "[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500"
                  : activeJob.status === "cancelled"
                    ? "[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500"
                    : "[&::-webkit-progress-value]:bg-indigo-600 [&::-moz-progress-bar]:bg-indigo-600"
              }`}
            />
          )}
        </div>
      )}

      {!smsConfigured && (
        <div className="px-4 py-3.5 rounded-[16px] bg-[#FFF5EB] dark:bg-orange-500/[0.11] border-[1.5px] border-[#D95D14]/70 dark:border-orange-400/45 text-[13px] text-[#7A3006] dark:text-orange-200">
          Live SMS delivery is not configured yet. Verification codes are still generated after voters vote and sign off; add <span className="font-mono font-semibold">ARKESEL_API_KEY</span> in server Secrets to send real SMS messages.
        </div>
      )}

      {/* Status & participation filter tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter voters by participation or status"
          className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs max-w-full"
        >
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filterType === tab.key}
              onClick={() => {
                setFilterType(tab.key);
                setPage(1);
              }}
              className={`inline-flex items-center justify-center h-8.5 px-3.5 text-[13px] font-semibold rounded-[9px] transition-all duration-150 whitespace-nowrap tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                filterType === tab.key
                  ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                  : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {selectedVoters.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-2.5 bg-[var(--sv-accent-soft)] border border-[var(--sv-accent-border)] rounded-[var(--sv-radius-md)]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <p className="font-medium text-[var(--sv-text)] tabular-nums">
              {selectedVoters.length} {t("selectedVoters")}
            </p>
            {paginatedVoters.some((v) => !selectedVoters.includes(v.id)) && (
              <button
                type="button"
                onClick={selectAllMatching}
                className="font-semibold text-[var(--sv-accent)] hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] tabular-nums"
              >
                Select all {paginatedVoters.length} on page
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedVoters([])}
              className="font-medium text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canVerifySms && (
              <Button
                variant="secondary"
                size="sm"
                loading={bulkSendingSms}
                disabled={isBulkDeleting || isDeletingAll}
                onClick={() => handleBulkSendSms("selected")}
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                Send SMS verification
              </Button>
            )}
            {canApprove && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBulkDeleting || isDeletingAll}
                onClick={handleBulkEditOpen}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                Edit selected
              </Button>
            )}
            {canDelete && (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  loading={isBulkDeleting}
                  disabled={isDeletingAll}
                  onClick={handleBulkDelete}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {t("deleteSelected")}
                </Button>
                <Button
                  variant="dangerGhost"
                  size="sm"
                  className="border border-[var(--sv-danger-border)]"
                  loading={isDeletingAll}
                  disabled={isBulkDeleting}
                  onClick={handleDeleteAllVoters}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Delete all voters ({metrics.total.toLocaleString()})
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : paginatedVoters.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No voters found"
          description={
            debouncedSearch || filterType !== "all"
              ? "Try adjusting your search or status filter."
              : "Add voters manually or import a CSV roster to issue voting codes."
          }
          action={
            canCreate ? (
              <Button onClick={() => setIsAddVoterOpen(true)}>
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {t("addVoter")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] text-left text-[12px] font-medium text-[var(--sv-text-muted)]">
                  <th className="py-2.5 pl-5 w-11">
                    <input
                      type="checkbox"
                      aria-label="Select all voters on this page"
                      checked={
                        paginatedVoters.length > 0 &&
                        paginatedVoters.every((voter) => selectedVoters.includes(voter.id))
                      }
                      onChange={toggleAllProcessed}
                      className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)] cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("name")}
                      className="inline-flex items-center gap-1 hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                    >
                      {t("name")}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("phone")}
                      className="inline-flex items-center gap-1 hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                    >
                      {t("phone")}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium">{t("secretCode")}</th>
                  <th className="py-2.5 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("status")}
                      className="inline-flex items-center gap-1 hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                    >
                      {t("status")}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium">Voting</th>
                  <th className="py-2.5 px-4 font-medium">SMS verification</th>
                  <th className="py-2.5 px-4 pr-5 font-medium text-right">{t("actions")}</th>
                </tr>
              </thead>
              <tbody>
                {paginatedVoters.map((voter, idx) => (
                  <VoterRow
                    key={voter.id}
                    {...voter}
                    rowIndex={idx}
                    selected={selectedVoters.includes(voter.id)}
                    sendingSms={sendingSmsIds.includes(voter.id)}
                    revokingSession={revokingSessionIds.includes(voter.id)}
                    onSelect={() => toggleVoterSelection(voter.id)}
                    onSendSms={canVerifySms ? () => handleSendSmsToVoter(voter) : undefined}
                    onEdit={canEdit || canApprove ? () => setEditingVoter(voter) : undefined}
                    onRevokeSession={canApprove || canRegenerate ? () => handleRevokeSession(voter) : undefined}
                    onRegenerate={canRegenerate ? () => handleRegenerate(voter.id) : undefined}
                    onDelete={canDelete ? () => handleDelete(voter.id) : undefined}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-[var(--sv-border)] bg-[var(--sv-surface-hover)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-[12.5px] text-[var(--sv-text-muted)] tabular-nums">
                Showing {totalMatching === 0 ? 0 : ((safePage - 1) * pageSize + 1).toLocaleString()}–
                {Math.min(safePage * pageSize, totalMatching).toLocaleString()} of {totalMatching.toLocaleString()} · Page {safePage.toLocaleString()} of {totalPages.toLocaleString()}
              </span>
              <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--sv-text-muted)] whitespace-nowrap">
                <span>Rows per page</span>
                <Select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    const nextSize = Number(e.target.value);
                    if (PAGE_SIZE_OPTIONS.includes(nextSize)) {
                      setPageSize(nextSize);
                      setPage(1);
                    }
                  }}
                  className="h-8 w-[84px] text-[12.5px] tabular-nums"
                >
                  {PAGE_SIZE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      <AddVoterModal
        isOpen={isAddVoterOpen || Boolean(editingVoter)}
        initialVoter={editingVoter}
        onClose={() => {
          setIsAddVoterOpen(false);
          setEditingVoter(null);
        }}
        onAdd={handleAddVoter}
        onUpdate={handleUpdateVoter}
      />
      <Modal
        open={isBulkEditOpen}
        onClose={() => !isBulkUpdating && setIsBulkEditOpen(false)}
        title="Edit selected voters"
        description={`Update verification status for ${selectedVoters.length} selected voter${selectedVoters.length === 1 ? "" : "s"}.`}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setIsBulkEditOpen(false)}
              disabled={isBulkUpdating}
            >
              Cancel
            </Button>
            <Button type="submit" form="bulk-edit-voters-form" loading={isBulkUpdating}>
              Save changes
            </Button>
          </>
        }
      >
        <form id="bulk-edit-voters-form" onSubmit={handleBulkUpdate} className="space-y-4">
          <div>
            <Label htmlFor="bulk-voter-status">Status</Label>
            <Select
              id="bulk-voter-status"
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
            >
              <option value="Verified">Verified</option>
              <option value="Pending">Pending</option>
            </Select>
          </div>
        </form>
      </Modal>
      <ImportCsvModal
        isOpen={isImportCsvOpen}
        initialJob={importModalJob}
        onClose={() => {
          setIsImportCsvOpen(false);
          setImportModalJob(null);
        }}
        onJobStarted={handleJobStarted}
        onJobUpdated={handleJobUpdated}
        onJobComplete={handleJobComplete}
      />
    </div>
  );
};

export default VoterManagement;
