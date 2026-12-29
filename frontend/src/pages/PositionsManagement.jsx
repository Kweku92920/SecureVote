import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  Plus,
  Pencil,
  Trash2,
  UserPlus,
  Layers,
  Users,
  Vote,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import StatCard from "../components/StatCard";
import {
  Badge,
  Button,
  CandidateAvatar,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  getCardTone,
  statusToTone,
} from "../components/ui";

const POSITION_TONES = ["purple", "green", "blue", "orange", "violet", "rose"];

const EMPTY_FORM = {
  electionId: "",
  title: "",
  description: "",
  maxCandidates: "",
  order: "",
};

const PositionsManagement = ({ user }) => {
  const canCreate = hasPermission(user, "positions:create");
  const canEdit = hasPermission(user, "positions:edit");
  const canDelete = hasPermission(user, "positions:delete");
  const canAssign = hasPermission(user, "positions:assign");
  const confirm = useConfirm();

  const [elections, setElections] = useState([]);
  const [positions, setPositions] = useState([]);
  const [allCandidates, setAllCandidates] = useState([]);
  const [selectedElectionId, setSelectedElectionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPosition, setEditingPosition] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const [assignTarget, setAssignTarget] = useState(null);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState([]);
  const [assigning, setAssigning] = useState(false);

  const loadData = useCallback(async (electionFilter = selectedElectionId) => {
    try {
      setLoading(true);
      const posQuery = electionFilter ? `?electionId=${encodeURIComponent(electionFilter)}` : "";
      const [electionList, positionList] = await Promise.all([
        api.get("/elections"),
        api.get(`/positions${posQuery}`),
      ]);
      setElections(electionList || []);
      setPositions(positionList || []);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [selectedElectionId]);

  useEffect(() => {
    loadData(selectedElectionId);
  }, [selectedElectionId, loadData]);

  const metrics = useMemo(() => {
    const totalPositions = positions.length;
    const totalAssigned = positions.reduce((sum, p) => sum + (p.candidateCount || 0), 0);
    const cappedCount = positions.filter((p) => typeof p.maxCandidates === "number").length;
    const electionsWithPositions = new Set(positions.map((p) => p.electionId)).size;
    return { totalPositions, totalAssigned, cappedCount, electionsWithPositions };
  }, [positions]);

  const openCreateModal = () => {
    setEditingPosition(null);
    setForm({
      ...EMPTY_FORM,
      electionId: selectedElectionId || elections[0]?.id || "",
      order: String(positions.length),
    });
    setModalOpen(true);
  };

  const openEditModal = (position) => {
    setEditingPosition(position);
    setForm({
      electionId: position.electionId,
      title: position.title || "",
      description: position.description || "",
      maxCandidates:
        typeof position.maxCandidates === "number" ? String(position.maxCandidates) : "",
      order: typeof position.order === "number" ? String(position.order) : "0",
    });
    setModalOpen(true);
  };

  const handleSavePosition = async (event) => {
    event.preventDefault();
    const title = form.title.trim();
    if (!form.electionId) return toast.error("Select an election first.");
    if (!title || title.length < 2) return toast.error("Position title is required.");

    const maxCandidates = form.maxCandidates === "" ? null : Number(form.maxCandidates);
    if (maxCandidates !== null && (!Number.isInteger(maxCandidates) || maxCandidates < 1 || maxCandidates > 500)) {
      return toast.error("Maximum candidates must be a whole number between 1 and 500.");
    }

    const order = form.order === "" ? undefined : Number(form.order);
    if (order !== undefined && (!Number.isInteger(order) || order < 0)) {
      return toast.error("Display order must be 0 or greater.");
    }

    const payload = {
      electionId: form.electionId,
      title,
      description: form.description.trim(),
      maxCandidates,
      ...(order !== undefined ? { order } : {}),
    };

    try {
      setSaving(true);
      if (editingPosition) {
        await api.patch(`/positions/${editingPosition.id}`, payload);
        toast.success("Position updated.");
      } else {
        await api.post("/positions", payload);
        toast.success("Position created.");
      }
      setModalOpen(false);
      setEditingPosition(null);
      setForm(EMPTY_FORM);
      await loadData(selectedElectionId);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePosition = async (position) => {
    const hasVotes = (position.voteCount || 0) > 0;
    if (hasVotes) {
      toast.error(`Cannot delete "${position.title}" because votes have already been cast.`);
      return;
    }

    const hasCandidates = (position.candidateCount || 0) > 0;
    const confirmed = await confirm({
      title: `Delete "${position.title}"?`,
      message: hasCandidates
        ? `This position currently has ${position.candidateCount} assigned candidate${position.candidateCount === 1 ? "" : "s"}. Deleting it will remove those candidate assignments from this election.`
        : "This position will be permanently removed from the election.",
      confirmText: hasCandidates ? "Delete position & candidates" : "Delete position",
      cancelText: "Keep position",
    });
    if (!confirmed) return;

    try {
      await api.delete(`/positions/${position.id}${hasCandidates ? "?force=true" : ""}`);
      toast.success("Position deleted.");
      await loadData(selectedElectionId);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const openAssignModal = async (position) => {
    try {
      setAssignTarget(position);
      const res = await api.get(`/candidates?electionId=${encodeURIComponent(position.electionId)}&limit=100`);
      const items = res?.items || [];
      setAllCandidates(items);
      const currentAssignedIds = items
        .filter((c) => String(c.position || "").trim().toLowerCase() === String(position.title || "").trim().toLowerCase())
        .map((c) => c.id);
      setSelectedCandidateIds(currentAssignedIds);
    } catch (error) {
      toast.error(error.message);
      setAssignTarget(null);
    }
  };

  const toggleCandidateSelection = (candidate) => {
    if (!assignTarget) return;
    const isAlreadyInPosition =
      String(candidate.position || "").trim().toLowerCase() ===
      String(assignTarget.title || "").trim().toLowerCase();
    if (isAlreadyInPosition) return; // Already assigned to this position

    setSelectedCandidateIds((prev) => {
      if (prev.includes(candidate.id)) {
        return prev.filter((id) => id !== candidate.id);
      }
      if (
        typeof assignTarget.maxCandidates === "number" &&
        prev.length >= assignTarget.maxCandidates
      ) {
        toast.warning(
          `Maximum of ${assignTarget.maxCandidates} candidate${assignTarget.maxCandidates === 1 ? "" : "s"} allowed for "${assignTarget.title}".`
        );
        return prev;
      }
      return [...prev, candidate.id];
    });
  };

  const handleAssignSubmit = async (event) => {
    event.preventDefault();
    if (!assignTarget) return;

    const toAssign = allCandidates
      .filter((c) => selectedCandidateIds.includes(c.id))
      .filter(
        (c) =>
          String(c.position || "").trim().toLowerCase() !==
          String(assignTarget.title || "").trim().toLowerCase()
      )
      .map((c) => c.id);

    if (!toAssign.length) {
      setAssignTarget(null);
      return;
    }

    try {
      setAssigning(true);
      await api.post(`/positions/${assignTarget.id}/assign-candidates`, {
        candidateIds: toAssign,
      });
      toast.success(`Assigned ${toAssign.length} candidate${toAssign.length === 1 ? "" : "s"} to ${assignTarget.title}.`);
      setAssignTarget(null);
      await loadData(selectedElectionId);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        title="Positions"
        description="Define multiple positions per election, set candidate limits, and assign nominees."
        actions={
          canCreate && (
            <Button onClick={openCreateModal} disabled={!elections.length}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              New position
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total positions"
          value={metrics.totalPositions}
          tone="indigo"
          icon={Layers}
          hint="Across visible elections"
        />
        <StatCard
          label="Assigned candidates"
          value={metrics.totalAssigned}
          tone="success"
          icon={Users}
          hint="Currently placed on ballot"
        />
        <StatCard
          label="Elections configured"
          value={metrics.electionsWithPositions}
          tone="cyan"
          icon={Vote}
          hint={`of ${elections.length} total elections`}
        />
        <StatCard
          label="Candidate limits set"
          value={metrics.cappedCount}
          tone="orange"
          icon={CheckCircle2}
          hint="Positions with max cap"
        />
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="w-full sm:w-80">
          <Select
            aria-label="Filter positions by election"
            value={selectedElectionId}
            onChange={(e) => setSelectedElectionId(e.target.value)}
            className="h-9.5"
          >
            <option value="">All elections</option>
            {elections.map((election) => (
              <option key={election.id} value={election.id}>
                {election.title}
              </option>
            ))}
          </Select>
        </div>
        <span className="text-[12.5px] font-medium text-[var(--sv-text-muted)] tabular-nums">
          {positions.length} {positions.length === 1 ? "position" : "positions"}
        </span>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      ) : elections.length === 0 ? (
        <EmptyState
          icon={Vote}
          title="No elections created yet"
          description="Create an election first, then configure positions and candidate limits."
        />
      ) : positions.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No positions defined"
          description="Add positions such as President, Secretary, or Treasurer to organize your ballot."
          action={
            canCreate ? (
              <Button onClick={openCreateModal}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                Create first position
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {positions.map((pos, posIdx) => {
            const count = pos.candidateCount || 0;
            const limit = typeof pos.maxCandidates === "number" ? pos.maxCandidates : null;
            const isFull = limit !== null && count >= limit;
            const fillPct = limit ? Math.min((count / limit) * 100, 100) : count > 0 ? 100 : 0;
            const toneKey = POSITION_TONES[posIdx % POSITION_TONES.length];
            const palette = getCardTone(toneKey);

            return (
              <Card
                key={pos.id}
                tone={toneKey}
                interactive
                className="p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-9.5 h-9.5 rounded-[11px] flex items-center justify-center shrink-0 ${palette.iconBox}`}
                      >
                        <Layers className="w-4.5 h-4.5" strokeWidth={2.2} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h2 className={`text-[16.5px] font-bold truncate ${palette.label}`}>
                          {pos.title}
                        </h2>
                        <p className={`text-[12.5px] font-medium truncate mt-0.5 ${palette.hint}`}>
                          {pos.electionTitle || "Election"}
                        </p>
                      </div>
                    </div>
                    <Badge tone={statusToTone(pos.electionStatus)}>
                      {pos.electionStatus === "active"
                        ? "Open"
                        : pos.electionStatus === "ended"
                          ? "Ended"
                          : pos.electionStatus}
                    </Badge>
                  </div>

                  {pos.description ? (
                    <p className={`text-[13px] line-clamp-2 ${palette.hint}`}>
                      {pos.description}
                    </p>
                  ) : null}

                  {/* Candidate Capacity Bar */}
                  <div className={`p-3.5 rounded-[14px] bg-white/65 dark:bg-black/20 border ${palette.borderSoft} space-y-2`}>
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className={`font-semibold ${palette.label}`}>
                        Candidate slots
                      </span>
                      <span
                        className={`font-extrabold tabular-nums ${
                          isFull
                            ? "text-[#C24A06] dark:text-orange-300"
                            : palette.value
                        }`}
                      >
                        {limit !== null ? `${count} / ${limit}` : `${count} assigned · Unlimited`}
                      </span>
                    </div>
                    {limit !== null && (
                      <div className={`h-2 rounded-full overflow-hidden ${palette.track}`}>
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            isFull ? "bg-[#E25E10]" : palette.solidBar
                          }`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    )}
                    <div className={`flex items-center justify-between text-[11.5px] font-medium tabular-nums ${palette.hint}`}>
                      <span>Order #{(pos.order ?? 0) + 1}</span>
                      <span>{pos.voteCount || 0} votes cast</span>
                    </div>
                  </div>

                  {/* Assigned Candidate Avatars */}
                  {pos.candidates?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {pos.candidates.slice(0, 5).map((cand, idx) => (
                        <div
                          key={cand.id}
                          className={`inline-flex items-center gap-1.5 pr-2.5 pl-1 py-1 rounded-[10px] bg-white/75 dark:bg-black/25 border ${palette.borderSoft} text-[12px] font-semibold ${palette.label}`}
                        >
                          <CandidateAvatar
                            src={cand.photoUrl}
                            name={cand.name}
                            size="xs"
                            colorIndex={idx}
                          />
                          <span className="truncate max-w-[120px]">{cand.name}</span>
                        </div>
                      ))}
                      {pos.candidates.length > 5 && (
                        <span className={`text-[12px] font-semibold ${palette.hint}`}>
                          +{pos.candidates.length - 5} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-2 pt-3 border-t ${palette.divider}`}>
                  {canAssign ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isFull}
                      onClick={() => openAssignModal(pos)}
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      {isFull ? "Position full" : "Assign candidates"}
                    </Button>
                  ) : (
                    <span />
                  )}

                  <div className="inline-flex items-center gap-1">
                    {canEdit && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openEditModal(pos)}
                        title="Edit position"
                        aria-label={`Edit ${pos.title}`}
                        className="h-8.5 w-8.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        variant="dangerGhost"
                        size="icon"
                        onClick={() => handleDeletePosition(pos)}
                        title="Delete position"
                        aria-label={`Delete ${pos.title}`}
                        className="h-8.5 w-8.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Position Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingPosition ? "Edit position" : "Create position"}
        description={
          editingPosition
            ? "Update position details or candidate limit. Renaming updates linked candidates and votes."
            : "Add a contest position to an election and optionally cap the number of candidates."
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="position-form" loading={saving}>
              {editingPosition ? "Save changes" : "Create position"}
            </Button>
          </>
        }
      >
        <form id="position-form" onSubmit={handleSavePosition} className="space-y-4">
          <div>
            <Label htmlFor="pos-election">Election</Label>
            <Select
              id="pos-election"
              required
              disabled={Boolean(editingPosition)}
              value={form.electionId}
              onChange={(e) => setForm((prev) => ({ ...prev, electionId: e.target.value }))}
            >
              <option value="">Select an election</option>
              {elections.map((election) => (
                <option key={election.id} value={election.id}>
                  {election.title}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="pos-title">Position title</Label>
            <Input
              id="pos-title"
              required
              value={form.title}
              onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="e.g. President, Secretary, Treasurer"
            />
          </div>

          <div>
            <Label htmlFor="pos-desc">Description (optional)</Label>
            <Textarea
              id="pos-desc"
              rows={2}
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="Brief overview shown to voters on the ballot"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="pos-max">Max candidates per position</Label>
              <Input
                id="pos-max"
                type="number"
                min={editingPosition?.candidateCount || 1}
                max={500}
                step={1}
                value={form.maxCandidates}
                onChange={(e) => setForm((prev) => ({ ...prev, maxCandidates: e.target.value }))}
                placeholder="Unlimited"
              />
              {editingPosition?.candidateCount > 0 && (
                <p className="text-[11.5px] text-[var(--sv-text-muted)] mt-1">
                  Minimum {editingPosition.candidateCount} (currently assigned)
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="pos-order">Ballot order</Label>
              <Input
                id="pos-order"
                type="number"
                min={0}
                step={1}
                value={form.order}
                onChange={(e) => setForm((prev) => ({ ...prev, order: e.target.value }))}
                placeholder="0"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Assign Candidates Modal */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => !assigning && setAssignTarget(null)}
        title={assignTarget ? `Assign candidates — ${assignTarget.title}` : "Assign candidates"}
        description={
          assignTarget
            ? assignTarget.maxCandidates !== null
              ? `Select candidates from ${assignTarget.electionTitle} (${selectedCandidateIds.length} / ${assignTarget.maxCandidates} slots used).`
              : `Select candidates from ${assignTarget.electionTitle} to move into this position.`
            : ""
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" disabled={assigning} onClick={() => setAssignTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="assign-candidates-form" loading={assigning}>
              Save assignments
            </Button>
          </>
        }
      >
        <form id="assign-candidates-form" onSubmit={handleAssignSubmit} className="space-y-3">
          {allCandidates.length === 0 ? (
            <div className="p-4 rounded-[12px] bg-[var(--sv-surface-hover)] border border-[var(--sv-border)] flex items-start gap-2.5 text-[13px] text-[var(--sv-text-secondary)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--sv-text-muted)]" aria-hidden="true" />
              <span>
                No candidates exist in this election yet. Add candidates from the Candidates page first.
              </span>
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {allCandidates.map((cand, idx) => {
                const alreadyHere =
                  assignTarget &&
                  String(cand.position || "").trim().toLowerCase() ===
                    String(assignTarget.title || "").trim().toLowerCase();
                const checked = selectedCandidateIds.includes(cand.id);
                return (
                  <label
                    key={cand.id}
                    className={`flex items-center justify-between gap-3 p-3 rounded-[12px] border transition-colors ${
                      alreadyHere
                        ? "bg-[var(--sv-surface-subtle)] border-[var(--sv-border)] opacity-80"
                        : checked
                          ? "bg-[var(--sv-accent-soft)] border-[var(--sv-accent-border)] cursor-pointer"
                          : "bg-[var(--sv-surface)] border-[var(--sv-border)] hover:bg-[var(--sv-surface-hover)] cursor-pointer"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={alreadyHere}
                        onChange={() => toggleCandidateSelection(cand)}
                        className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-indigo-600 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <CandidateAvatar
                        src={cand.photoUrl}
                        name={cand.name}
                        size="sm"
                        colorIndex={idx}
                      />
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-[var(--sv-text)] truncate">
                          {cand.name}
                        </p>
                        <p className="text-[12px] text-[var(--sv-text-muted)] truncate">
                          {cand.party ? `${cand.party} · ` : ""}Currently: {cand.position || "Unassigned"}
                        </p>
                      </div>
                    </div>
                    {alreadyHere && (
                      <Badge tone="success">Assigned</Badge>
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
};

export default PositionsManagement;
