import React, { useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import VoterRow from "../components/VoterRow";
import AddVoterModal from "../components/AddVoterModal";
import ImportCsvModal from "../components/ImportCsvModal";
import StatCard from "../components/StatCard";
import { api } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import { useLanguage } from "../context/LanguageContext";
import { Button, Card, EmptyState, Input, Label, Modal, PageHeader, Select, Skeleton } from "../components/ui";

const PAGE_SIZE_OPTIONS = [15, 25, 50, 100, 150];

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
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState("asc");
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
  const [activeImportJob, setActiveImportJob] = useState(null);
  const [voters, setVoters] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedVoters, setSelectedVoters] = useState([]);
  const [smsConfigured, setSmsConfigured] = useState(true);
  const [sendingSmsIds, setSendingSmsIds] = useState([]);
  const [revokingSessionIds, setRevokingSessionIds] = useState([]);
  const [bulkSendingSms, setBulkSendingSms] = useState(false);
  const confirm = useConfirm();

  const loadVoters = async () => {
    try {
      setIsLoading(true);
      const [list, participation] = await Promise.all([
        api.get("/voters"),
        api.get("/voters/participation").catch(() => null),
      ]);
      setVoters(list);
      if (participation && typeof participation.smsConfigured === "boolean") {
        setSmsConfigured(participation.smsConfigured);
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVoters();
    if (canImport) {
      api
        .get("/voters/import/jobs")
        .then((jobs) => {
          const running = Array.isArray(jobs)
            ? jobs.find((j) => ["queued", "processing", "recovering"].includes(j.status))
            : null;
          if (running) setActiveImportJob(running);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll active background import while modal is closed so the banner stays live
  useEffect(() => {
    if (
      !activeImportJob?.id ||
      isImportCsvOpen ||
      !["queued", "processing", "recovering"].includes(activeImportJob.status)
    ) {
      return undefined;
    }
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await api.get(`/voters/import/jobs/${activeImportJob.id}`);
        if (cancelled) return;
        setActiveImportJob(fresh);
        if (fresh.status === "completed") {
          toast.success(
            `Import complete: ${fresh.successfulRows.toLocaleString()} added${
              fresh.duplicateRows ? `, ${fresh.duplicateRows.toLocaleString()} duplicates` : ""
            }${fresh.failedRows ? `, ${fresh.failedRows.toLocaleString()} failed` : ""}.`
          );
          loadVoters();
        }
      } catch {
        // transient poll error ignored
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeImportJob?.id, activeImportJob?.status, isImportCsvOpen]);

  const handleAddVoter = async (newVoter) => {
    try {
      const voter = await api.post("/voters", newVoter);
      setVoters((prev) => [voter, ...prev]);
      toast.success("Voter created with a one-time access code.");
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
    } catch (error) {
      toast.error(error.message);
      throw error;
    }
  };

  const handleImportComplete = async (completedJob) => {
    setActiveImportJob(completedJob);
    toast.success(
      `Import complete: ${Number(completedJob.successfulRows ?? 0).toLocaleString()} added${
        completedJob.updatedRows ? `, ${Number(completedJob.updatedRows).toLocaleString()} updated` : ""
      }${completedJob.duplicateRows ? `, ${Number(completedJob.duplicateRows).toLocaleString()} duplicates` : ""}${
        completedJob.failedRows ? `, ${Number(completedJob.failedRows).toLocaleString()} failed` : ""
      }.`
    );
    await loadVoters();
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
      setVoters((prev) => prev.filter((voter) => voter.id !== voterId));
      setSelectedVoters((prev) => prev.filter((id) => id !== voterId));
      toast.success("Voter deleted.");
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

  const processedVoters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = voters.filter((voter) => {
      const matchesSearch =
        !q ||
        voter.name.toLowerCase().includes(q) ||
        String(voter.phone || "").includes(q) ||
        String(voter.secretCode || "").toLowerCase().includes(q) ||
        String(voter.smsVerificationCode || "").toLowerCase().includes(q);
      const matchesTab =
        filterType === "all" ||
        (filterType === "voted" && Boolean(voter.hasVoted)) ||
        (filterType === "not_voted" && !voter.hasVoted) ||
        (filterType === "verified" && voter.status === "Verified") ||
        (filterType === "pending" && voter.status === "Pending");
      return matchesSearch && matchesTab;
    });
    return [...filtered].sort((a, b) => {
      const av = String(a[sortBy] || "").toLowerCase();
      const bv = String(b[sortBy] || "").toLowerCase();
      return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [voters, searchQuery, filterType, sortBy, sortDir]);

  const totalPages = Math.max(Math.ceil(processedVoters.length / pageSize), 1);
  const safePage = Math.min(page, totalPages);
  const paginatedVoters = processedVoters.slice((safePage - 1) * pageSize, safePage * pageSize);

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
    setSelectedVoters(processedVoters.map((voter) => voter.id));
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
      const deleteSet = new Set(toDelete);
      setVoters((prev) => prev.filter((voter) => !deleteSet.has(voter.id)));
      setSelectedVoters([]);
      toast.success(`${result.deleted} voter record${result.deleted === 1 ? "" : "s"} deleted.`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleDeleteAllVoters = async () => {
    const total = voters.length;
    if (!total) return;
    const shouldDelete = await confirm({
      title: "Delete all voters?",
      message: `This will permanently delete all ${total} voter record${total === 1 ? "" : "s"}, their access codes, and associated ballots. This action cannot be undone.`,
      confirmText: "Delete all voters",
      cancelText: "Keep voters",
    });
    if (!shouldDelete) return;

    try {
      setIsDeletingAll(true);
      const result = await api.post("/voters/delete-all", { confirm: true });
      setVoters([]);
      setSelectedVoters([]);
      setPage(1);
      toast.success(`All ${result.deleted} voter record${result.deleted === 1 ? "" : "s"} deleted.`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsDeletingAll(false);
    }
  };

  const metrics = useMemo(() => {
    const total = voters.length;
    const voted = voters.filter((v) => v.hasVoted).length;
    const notVoted = Math.max(total - voted, 0);
    const turnoutPct = total ? Number(((voted / total) * 100).toFixed(1)) : 0;
    const verified = voters.filter((v) => v.status === "Verified").length;
    const pending = voters.filter((v) => v.status === "Pending").length;
    return { total, voted, notVoted, turnoutPct, verified, pending };
  }, [voters]);

  const filterTabs = [
    { key: "all", label: `All (${metrics.total})` },
    { key: "voted", label: `Voted (${metrics.voted})` },
    { key: "not_voted", label: `Not voted (${metrics.notVoted})` },
    { key: "verified", label: `Verified (${metrics.verified})` },
    { key: "pending", label: `Pending (${metrics.pending})` },
  ];

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        title={t("voterManagement")}
        description={t("manageVoterCredentials")}
        actions={
          <>
            {canBroadcastSms && (
              <Button variant="secondary" onClick={() => navigate("/admin/sms")}>
                <Megaphone className="w-4 h-4" aria-hidden="true" />
                Broadcast SMS
              </Button>
            )}
            {canVerifySms && (
              <Button
                variant="secondary"
                loading={bulkSendingSms}
                disabled={bulkSendingSms || metrics.voted === 0}
                onClick={() => handleBulkSendSms("all_voted_signed_off")}
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                Send SMS to voted
              </Button>
            )}
            {canImport && (
              <Button variant="secondary" onClick={() => setIsImportCsvOpen(true)}>
                <Upload className="w-4 h-4" aria-hidden="true" />
                {t("importCsv")}
              </Button>
            )}
            {canCreate && (
              <Button onClick={() => setIsAddVoterOpen(true)}>
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {t("addVoter")}
              </Button>
            )}
          </>
        }
      />

      {!smsConfigured && (
        <div className="px-4 py-3 rounded-[12px] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-border)] text-[13px] text-[var(--sv-warning-text)]">
          Live SMS delivery is not configured yet. Verification codes are still generated after voters vote and sign off; add <span className="font-mono font-semibold">ARKESEL_API_KEY</span> in server Secrets to send real SMS messages.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total registered voters" value={metrics.total.toLocaleString()} tone="indigo" icon={Users} />
        <StatCard label="Voters who voted" value={metrics.voted.toLocaleString()} tone="success" icon={Vote} />
        <StatCard
          label="Not voted yet"
          value={metrics.notVoted.toLocaleString()}
          tone={metrics.notVoted > 0 ? "warning" : "neutral"}
          icon={Clock}
        />
        <StatCard label="Voter turnout" value={`${metrics.turnoutPct}%`} tone="cyan" icon={TrendingUp} />
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:flex-1 sm:max-w-xs">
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
            className="pl-9 h-9"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filter voters by participation or status"
          className="inline-flex flex-wrap items-center gap-1.5 self-start sm:self-auto max-w-full"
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
              className={`px-3 py-1.5 text-[12.5px] font-semibold rounded-[10px] transition-all border tabular-nums ${
                filterType === tab.key
                  ? "bg-indigo-600 text-white border-transparent shadow-sm"
                  : "bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] border-[var(--sv-border)] hover:border-indigo-300"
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
            {processedVoters.length > selectedVoters.length && (
              <button
                type="button"
                onClick={selectAllMatching}
                className="font-semibold text-[var(--sv-accent)] hover:underline cursor-pointer tabular-nums"
              >
                Select all {processedVoters.length}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedVoters([])}
              className="font-medium text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] cursor-pointer"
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
                  Delete all voters ({voters.length})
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
      ) : processedVoters.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No voters found"
          description={
            searchQuery || filterType !== "all"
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
                      className="inline-flex items-center gap-1 hover:text-[var(--sv-text)] transition-colors"
                    >
                      {t("name")}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("phone")}
                      className="inline-flex items-center gap-1 hover:text-[var(--sv-text)] transition-colors"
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
                      className="inline-flex items-center gap-1 hover:text-[var(--sv-text)] transition-colors"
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
                Showing {processedVoters.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, processedVoters.length)} of {processedVoters.length} · Page {safePage} of {totalPages}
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
      {activeImportJob &&
        ["queued", "processing", "recovering"].includes(activeImportJob.status) &&
        !isImportCsvOpen && (
          <div className="fixed bottom-4 right-4 z-40 max-w-sm w-[calc(100vw-2rem)] rounded-[14px] border border-[var(--sv-accent-border)] bg-[var(--sv-surface)] shadow-lg p-3.5 space-y-2 text-left">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-bold text-[var(--sv-text)] truncate">
                Importing {activeImportJob.fileName}
              </p>
              <Button variant="secondary" size="sm" onClick={() => setIsImportCsvOpen(true)}>
                View progress
              </Button>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[var(--sv-border)] overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Number(activeImportJob.progressPct) || 0)}%` }}
              />
            </div>
            <p className="text-[11.5px] text-[var(--sv-text-muted)] tabular-nums">
              {Number(activeImportJob.processedRows ?? 0).toLocaleString()} /{" "}
              {Number(activeImportJob.totalRows ?? 0).toLocaleString()} ·{" "}
              {Number(activeImportJob.rowsPerSec ?? 0).toLocaleString()} rows/sec
            </p>
          </div>
        )}

      <ImportCsvModal
        isOpen={isImportCsvOpen}
        onClose={() => setIsImportCsvOpen(false)}
        initialJob={
          activeImportJob &&
          ["queued", "processing", "recovering"].includes(activeImportJob.status)
            ? activeImportJob
            : null
        }
        onJobChange={setActiveImportJob}
        onImportComplete={handleImportComplete}
      />
    </div>
  );
};

export default VoterManagement;
