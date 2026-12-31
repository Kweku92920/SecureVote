import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { Pencil, Plus, Search, LayoutGrid, List, Vote, Trash2, Pause, Play, Square, RotateCcw, FileCheck2 } from "lucide-react";
import ElectionCard from "../components/ElectionCard";
import CreateElectionModal from "../components/CreateElectionModal";
import ReconciliationReportModal from "../components/ReconciliationReportModal";
import { api, formatDateRange } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  statusToTone,
} from "../components/ui";

const nextStatus = {
  active: "paused",
  paused: "ended",
  ended: "active",
  draft: "active",
};

const statusLabels = {
  all: "All",
  active: "Open",
  paused: "Paused",
  ended: "Closed",
  draft: "Draft",
};

const actionLabels = {
  active: { label: "Pause", icon: Pause },
  paused: { label: "End", icon: Square },
  ended: { label: "Restart", icon: RotateCcw },
  draft: { label: "Start", icon: Play },
};

const isPastElectionEndTime = (endTime, clockOffsetMs = 0) => {
  if (!endTime) return false;
  const endMs = new Date(endTime).getTime();
  return !Number.isNaN(endMs) && Date.now() + clockOffsetMs >= endMs;
};

const ElectionsManagement = ({ user }) => {
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.roleType === "Super Admin");
  const canCreate = hasPermission(user, "elections:create");
  const canEdit = hasPermission(user, "elections:edit");
  const canManageStatus = hasPermission(user, "elections:manage");
  const canDelete = hasPermission(user, "elections:delete");
  const [currentFilter, setCurrentFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState("table");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingElection, setEditingElection] = useState(null);
  const [detailElection, setDetailElection] = useState(null);
  const [reportElection, setReportElection] = useState(null);
  const [electionsDataset, setElectionsDataset] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const confirm = useConfirm();

  const clockOffsetRef = useRef(0);
  const expiredSyncRef = useRef(new Set());

  const applyServerClock = useCallback((rows) => {
    const sample = Array.isArray(rows) ? rows.find((r) => r?.serverTime) : null;
    if (!sample?.serverTime) return;
    const serverMs = new Date(sample.serverTime).getTime();
    if (!Number.isNaN(serverMs)) {
      clockOffsetRef.current = serverMs - Date.now();
    }
  }, []);

  const loadElections = useCallback(
    async ({ silent = false } = {}) => {
      try {
        if (!silent) setIsLoading(true);
        const rows = await api.get("/elections");
        applyServerClock(rows);
        setElectionsDataset(rows);
        setDetailElection((current) =>
          current ? rows.find((item) => item.id === current.id) || null : null
        );
      } catch (error) {
        if (!silent) toast.error(error.message);
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [applyServerClock]
  );

  useEffect(() => {
    loadElections();
  }, [loadElections]);

  // Periodically refresh silently so automatic closures and Super Admin extensions appear without reloading.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadElections({ silent: true });
      }
    }, 10000);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        loadElections({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadElections]);

  // Trigger an immediate silent sync the second any active/paused election reaches its scheduled endTime.
  useEffect(() => {
    const activeWithEnd = electionsDataset.filter(
      (item) => (item.status === "active" || item.status === "paused") && item.endTime
    );
    if (!activeWithEnd.length) return undefined;

    const timerId = window.setInterval(() => {
      const serverNow = Date.now() + clockOffsetRef.current;
      let shouldSync = false;
      for (const item of activeWithEnd) {
        const endMs = new Date(item.endTime).getTime();
        if (Number.isNaN(endMs)) continue;
        const key = `${item.id}:${endMs}`;
        if (serverNow >= endMs && !expiredSyncRef.current.has(key)) {
          expiredSyncRef.current.add(key);
          shouldSync = true;
        }
      }
      if (shouldSync) {
        loadElections({ silent: true });
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [electionsDataset, loadElections]);

  const filterTabs = ["all", "active", "paused", "ended", "draft"];

  const filteredDataList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return electionsDataset.filter((item) => {
      const matchesFilter = currentFilter === "all" || item.status === currentFilter;
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        String(item.description || "").toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [currentFilter, searchQuery, electionsDataset]);

  const handleCreateElection = async (newElection) => {
    try {
      const created = await api.post("/elections", newElection);
      setElectionsDataset((current) => [created, ...current]);
      toast.success("Election created.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleUpdateElection = async (electionId, updatedData) => {
    try {
      const updated = await api.patch(`/elections/${electionId}`, updatedData);
      if (updated?.serverTime) {
        const serverMs = new Date(updated.serverTime).getTime();
        if (!Number.isNaN(serverMs)) {
          clockOffsetRef.current = serverMs - Date.now();
        }
      }
      setElectionsDataset((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      );
      if (detailElection?.id === updated.id) setDetailElection(updated);
      if (updated?.reopened) {
        toast.success("Election extended and reopened. Voting can now resume.");
      } else if (updated?.extended) {
        toast.success("Election end date and time extended.");
      } else if (updated?.autoClosed) {
        toast.success("Election closed based on the updated end date and time.");
      } else {
        toast.success("Election updated.");
      }
    } catch (error) {
      toast.error(error.message);
      throw error;
    }
  };

  const handleStatusChange = async (election) => {
    const isPastEnd = isPastElectionEndTime(election?.endTime, clockOffsetRef.current);

    if (nextStatus[election.status] === "active" && isPastEnd) {
      if (isSuperAdmin) {
        toast.info("Extend the election's end date and time to reopen voting.");
        setDetailElection(null);
        setEditingElection(election);
      } else {
        toast.error("Only the Super Admin can extend an ended election's end date and time.");
      }
      return;
    }

    try {
      const updated = await api.patch(`/elections/${election.id}/status`, {
        status: nextStatus[election.status],
      });
      setElectionsDataset((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      );
      if (detailElection?.id === updated.id) setDetailElection(updated);
      if (updated.status === "ended") {
        toast.success("Election ended. Formal reconciliation report generated.");
        if (isSuperAdmin) {
          setDetailElection(null);
          setReportElection(updated);
        }
      } else {
        toast.success(`Election marked ${statusLabels[updated.status] || updated.status}.`);
      }
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDelete = async (electionId) => {
    const shouldDelete = await confirm({
      title: "Delete election?",
      message: "This will permanently delete the election and all votes connected to it.",
      confirmText: "Delete election",
      cancelText: "Keep election",
    });
    if (!shouldDelete) return;
    try {
      await api.delete(`/elections/${electionId}`);
      setElectionsDataset((current) => current.filter((item) => item.id !== electionId));
      if (detailElection?.id === electionId) setDetailElection(null);
      toast.success("Election deleted.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <div className="space-y-5 text-left">
      {/* Filter, search & actions toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative w-full sm:flex-1 sm:max-w-xs">
            <Search
              className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search elections..."
              className="pl-9 h-9"
              aria-label="Search elections"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter elections by status"
            className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs max-w-full"
          >
            {filterTabs.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={currentFilter === tab}
                onClick={() => setCurrentFilter(tab)}
                className={`inline-flex items-center justify-center h-8.5 px-3.5 text-[13px] font-semibold rounded-[9px] whitespace-nowrap transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                  currentFilter === tab
                    ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                    : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                }`}
              >
                {statusLabels[tab]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[12px] shadow-sm">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-label="Table view"
              aria-pressed={viewMode === "table"}
              className={`h-8 w-8 inline-flex items-center justify-center rounded-[8px] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                viewMode === "table"
                  ? "bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300"
                  : "text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
              }`}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              aria-pressed={viewMode === "grid"}
              className={`h-8 w-8 inline-flex items-center justify-center rounded-[8px] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                viewMode === "grid"
                  ? "bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300"
                  : "text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
          {canCreate && (
            <Button size="sm" onClick={() => setIsModalOpen(true)}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              New election
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-18 w-full" />
          ))}
        </div>
      ) : filteredDataList.length === 0 ? (
        <EmptyState
          icon={Vote}
          title="No elections found"
          description={
            searchQuery || currentFilter !== "all"
              ? "Try clearing your search query or switching status filters."
              : "Create your first election to begin onboarding candidates and voters."
          }
          action={
            canCreate ? (
              <Button onClick={() => setIsModalOpen(true)}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                New election
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredDataList.map((election, idx) => (
            <ElectionCard
              key={election.id}
              title={election.title}
              dateRange={formatDateRange(election.startTime, election.endTime)}
              description={election.description}
              candidates={election.candidatesCount}
              votes={election.votes}
              status={election.status}
              colorIndex={idx}
              onDetails={() => setDetailElection(election)}
              onStatusChange={
                canManageStatus && (election.status !== "ended" || isSuperAdmin)
                  ? () => handleStatusChange(election)
                  : undefined
              }
              onEdit={canEdit ? () => setEditingElection(election) : undefined}
              onDelete={canDelete ? () => handleDelete(election.id) : undefined}
              onViewReport={
                isSuperAdmin && election.status === "ended"
                  ? () => setReportElection(election)
                  : undefined
              }
            />
          ))}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="border-b border-[var(--sv-border)] bg-[var(--sv-surface-hover)] text-[12px] font-medium text-[var(--sv-text-muted)]">
                  <th className="py-2.5 pl-5 pr-4 font-medium">Election</th>
                  <th className="py-2.5 px-4 font-medium">Schedule</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Candidates</th>
                  <th className="py-2.5 px-4 font-medium text-right">Votes</th>
                  <th className="py-2.5 pl-4 pr-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sv-border)]">
                {filteredDataList.map((election) => {
                  const action = actionLabels[election.status] || actionLabels.draft;
                  const ActionIcon = action.icon;
                  return (
                    <tr
                      key={election.id}
                      className="hover:bg-[var(--sv-surface-hover)] transition-colors"
                    >
                      <td className="py-3.5 pl-5 pr-4 max-w-[300px]">
                        <button
                          type="button"
                          onClick={() => setDetailElection(election)}
                          className="text-left group cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
                        >
                          <p className="text-[14px] font-medium text-[var(--sv-text)] group-hover:text-[var(--sv-accent)] transition-colors">
                            {election.title}
                          </p>
                          <p className="text-[12.5px] text-[var(--sv-text-muted)] truncate max-w-[280px]">
                            {election.description}
                          </p>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-[13px] text-[var(--sv-text-secondary)] tabular-nums whitespace-nowrap">
                        {formatDateRange(election.startTime, election.endTime)}
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge tone={statusToTone(election.status)}>
                          {statusLabels[election.status] || election.status}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 text-right text-[13px] text-[var(--sv-text-secondary)] tabular-nums">
                        {election.candidatesCount ?? 0}
                      </td>
                      <td className="py-3.5 px-4 text-right text-[13.5px] font-medium text-[var(--sv-text)] tabular-nums">
                        {(election.votes ?? 0).toLocaleString()}
                      </td>
                      <td className="py-3.5 pl-4 pr-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {isSuperAdmin && election.status === "ended" && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setReportElection(election)}
                            >
                              <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Report
                            </Button>
                          )}
                          {canManageStatus && (election.status !== "ended" || isSuperAdmin) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStatusChange(election)}
                            >
                              <ActionIcon className="w-3.5 h-3.5" aria-hidden="true" />
                              {action.label}
                            </Button>
                          )}
                          {canEdit && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setEditingElection(election)}
                              title="Edit election"
                              aria-label={`Edit ${election.title}`}
                              className="h-8 w-8"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              variant="dangerGhost"
                              size="icon"
                              onClick={() => handleDelete(election.id)}
                              title="Delete election"
                              aria-label={`Delete ${election.title}`}
                              className="h-8 w-8"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <CreateElectionModal
        isOpen={isModalOpen || Boolean(editingElection)}
        initialElection={editingElection}
        isSuperAdmin={isSuperAdmin}
        onClose={() => {
          setIsModalOpen(false);
          setEditingElection(null);
        }}
        onCreate={handleCreateElection}
        onUpdate={handleUpdateElection}
      />

      {/* Election Details Modal */}
      <Modal
        open={Boolean(detailElection)}
        onClose={() => setDetailElection(null)}
        title={detailElection?.title}
        size="md"
        footer={
          detailElection && (
            <>
              {canDelete && (
                <Button variant="dangerGhost" onClick={() => handleDelete(detailElection.id)}>
                  Delete election
                </Button>
              )}
              {canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const target = detailElection;
                    setDetailElection(null);
                    setEditingElection(target);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit
                </Button>
              )}
              {isSuperAdmin && detailElection.status === "ended" && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const target = detailElection;
                    setDetailElection(null);
                    setReportElection(target);
                  }}
                >
                  <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Report
                </Button>
              )}
              {canManageStatus && (detailElection.status !== "ended" || isSuperAdmin) && (
                <Button variant="secondary" onClick={() => handleStatusChange(detailElection)}>
                  {(actionLabels[detailElection.status] || actionLabels.draft).label}
                </Button>
              )}
              <Button onClick={() => setDetailElection(null)}>Close</Button>
            </>
          )
        }
      >
        {detailElection && (
          <div className="space-y-4 text-left">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge tone={statusToTone(detailElection.status)}>
                {statusLabels[detailElection.status] || detailElection.status}
              </Badge>
              <span className="text-[12.5px] font-mono text-[var(--sv-text-muted)] tabular-nums break-all">
                {detailElection.id}
              </span>
            </div>
            <p className="text-[14px] text-[var(--sv-text-secondary)] leading-relaxed">
              {detailElection.description}
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[var(--sv-border)] text-[13px]">
              <div>
                <dt className="text-[var(--sv-text-muted)]">Schedule</dt>
                <dd className="font-medium text-[var(--sv-text)] mt-0.5 tabular-nums">
                  {formatDateRange(detailElection.startTime, detailElection.endTime)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sv-text-muted)]">Votes cast</dt>
                <dd className="font-medium text-[var(--sv-text)] mt-0.5 tabular-nums">
                  {(detailElection.votes ?? 0).toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sv-text-muted)]">Candidates</dt>
                <dd className="font-medium text-[var(--sv-text)] mt-0.5 tabular-nums">
                  {detailElection.candidatesCount ?? 0}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sv-text-muted)]">Max votes per voter</dt>
                <dd className="font-medium text-[var(--sv-text)] mt-0.5 tabular-nums">
                  {detailElection.maxVotes ?? 1}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Modal>

      <ReconciliationReportModal
        election={reportElection}
        onClose={() => setReportElection(null)}
      />
    </div>
  );
};

export default ElectionsManagement;
