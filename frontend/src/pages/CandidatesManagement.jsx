import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { Pencil, Plus, Trash2, Upload, Users, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { hasPermission } from "../lib/permissions";
import ImportCandidatesModal from "../components/ImportCandidatesModal";
import {
  Button,
  CandidateAvatar,
  Card,
  Drawer,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Select,
  Skeleton,
} from "../components/ui";

const pageSize = 12;

const CandidatesManagement = ({ user }) => {
  const navigate = useNavigate();
  const canCreate = hasPermission(user, "candidates:create");
  const canEdit = hasPermission(user, "candidates:edit");
  const canImport = hasPermission(user, "candidates:import");
  const canDelete = hasPermission(user, "candidates:delete");
  const [elections, setElections] = useState([]);
  const [positions, setPositions] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [selectedElectionId, setSelectedElectionId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingCandidate, setEditingCandidate] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [form, setForm] = useState({ electionId: "", name: "", position: "", photoUrl: "", party: "Independent" });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const electionById = useMemo(
    () => new Map(elections.map((election) => [election.id, election])),
    [elections]
  );

  const loadElections = useCallback(async () => {
    const list = await api.get("/elections");
    setElections(list);
    setSelectedElectionId((current) => current || list[0]?.id || "");
  }, []);

  const loadCandidates = useCallback(async (electionId, nextPage) => {
    const query = new URLSearchParams({ page: String(nextPage), limit: String(pageSize) });
    if (electionId) query.set("electionId", electionId);
    const [result, posList] = await Promise.all([
      api.get(`/candidates?${query.toString()}`),
      electionId ? api.get(`/positions?electionId=${encodeURIComponent(electionId)}`).catch(() => []) : Promise.resolve([]),
    ]);
    setCandidates(result.items || []);
    setPositions(posList || []);
    setTotalPages(Math.max(result.totalPages || 1, 1));
  }, []);

  useEffect(() => {
    const boot = async () => {
      try {
        setLoading(true);
        await loadElections();
      } catch (error) {
        toast.error(error.message);
      } finally {
        setLoading(false);
      }
    };
    boot();
  }, [loadElections]);

  useEffect(() => {
    if (!selectedElectionId) return;
    const run = async () => {
      try {
        setLoading(true);
        setPage(1);
        await loadCandidates(selectedElectionId, 1);
      } catch (error) {
        toast.error(error.message);
      } finally {
        setLoading(false);
      }
    };
    run();
  }, [selectedElectionId, loadCandidates]);

  const visibleCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.position.toLowerCase().includes(q) ||
        String(c.party || "").toLowerCase().includes(q)
    );
  }, [candidates, searchQuery]);

  const openCreateDrawer = () => {
    setEditingCandidate(null);
    setForm({ electionId: selectedElectionId, name: "", position: "", photoUrl: "", party: "Independent" });
    setDrawerOpen(true);
  };

  const openEditDrawer = (candidate) => {
    setEditingCandidate(candidate);
    setForm({
      electionId: candidate.electionId || selectedElectionId,
      name: candidate.name || "",
      position: candidate.position || "",
      photoUrl: candidate.photoUrl || "",
      party: candidate.party || "Independent",
    });
    setDrawerOpen(true);
  };

  const saveCandidate = async () => {
    const payload = {
      electionId: form.electionId || selectedElectionId,
      name: form.name.trim(),
      position: form.position.trim(),
      photoUrl: form.photoUrl.trim(),
      party: form.party.trim() || "Independent",
    };

    if (!payload.electionId) return toast.error("Select an election first.");
    if (!payload.name) return toast.error("Candidate name is required.");
    if (!payload.position) return toast.error("Position is required.");
    if (!editingCandidate && !payload.photoUrl) {
      return toast.error("Candidate photo URL or upload is required.");
    }

    try {
      setSaving(true);
      if (editingCandidate) {
        await api.patch(`/candidates/${editingCandidate.id}`, payload);
        toast.success("Candidate updated.");
      } else {
        await api.post("/candidates", payload);
        toast.success("Candidate added.");
      }
      setForm({ electionId: selectedElectionId, name: "", position: "", photoUrl: "", party: "Independent" });
      setEditingCandidate(null);
      setDrawerOpen(false);
      const targetPage = editingCandidate ? page : 1;
      await Promise.all([loadElections(), loadCandidates(selectedElectionId, targetPage)]);
      if (!editingCandidate) setPage(1);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const handleImportCandidates = async ({ electionId, candidates: rows, updateExisting }) => {
    const result = await api.post("/candidates/import", {
      electionId,
      candidates: rows,
      updateExisting,
    });
    const parts = [];
    if (result.createdCount) parts.push(`${result.createdCount} added`);
    if (result.updatedCount) parts.push(`${result.updatedCount} updated`);
    if (result.skippedCount) parts.push(`${result.skippedCount} skipped`);
    toast.success(parts.length ? `Candidates imported: ${parts.join(", ")}.` : "Import complete.");
    setSelectedElectionId(electionId);
    setPage(1);
    await Promise.all([loadElections(), loadCandidates(electionId, 1)]);
  };

  const removeCandidate = async (candidateId) => {
    try {
      setSaving(true);
      await api.delete(`/candidates/${candidateId}`);
      toast.success("Candidate removed.");
      await Promise.all([loadElections(), loadCandidates(selectedElectionId, page)]);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const handleFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    if (file.size > 450_000) {
      toast.error("Image too large. Use under 450KB or paste an image URL.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((current) => ({ ...current, photoUrl: String(reader.result || "") }));
    };
    reader.readAsDataURL(file);
  };

  const goToPage = async (nextPage) => {
    const bounded = Math.min(Math.max(nextPage, 1), totalPages);
    setPage(bounded);
    try {
      setLoading(true);
      await loadCandidates(selectedElectionId, bounded);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        title="Candidates"
        description="Manage nominees, positions, and portraits associated with each election."
        actions={
          <>
            {canImport && (
              <Button variant="secondary" onClick={() => setImportOpen(true)} disabled={!elections.length}>
                <Upload className="w-4 h-4" aria-hidden="true" />
                Import CSV
              </Button>
            )}
            {canCreate && (
              <Button onClick={openCreateDrawer} disabled={!elections.length}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add candidate
              </Button>
            )}
          </>
        }
      />

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="w-full sm:w-72">
            <Select
              aria-label="Filter by election"
              value={selectedElectionId}
              onChange={(e) => setSelectedElectionId(e.target.value)}
              className="h-9"
            >
              {elections.map((election) => (
                <option key={election.id} value={election.id}>
                  {election.title}
                </option>
              ))}
            </Select>
          </div>
          <div className="relative w-full sm:flex-1 sm:max-w-xs">
            <Search
              className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search candidates..."
              className="pl-9 h-9"
            />
          </div>
        </div>
        <span className="text-[12.5px] text-[var(--sv-text-muted)] tabular-nums">
          Page {page} of {totalPages}
        </span>
      </div>

      {/* Directory table */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : visibleCandidates.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No candidates found"
          description={
            searchQuery
              ? "No nominees match your search in this election."
              : "Add candidates to populate the ballot for the selected election."
          }
          action={
            canCreate ? (
              <Button onClick={openCreateDrawer} disabled={!elections.length}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add candidate
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-[var(--sv-border)] bg-[var(--sv-surface-hover)] text-[12px] font-medium text-[var(--sv-text-muted)]">
                  <th className="py-2.5 pl-5 pr-4 font-medium">Candidate</th>
                  <th className="py-2.5 px-4 font-medium">Position</th>
                  <th className="py-2.5 px-4 font-medium">Party / affiliation</th>
                  <th className="py-2.5 px-4 font-medium">Election</th>
                  <th className="py-2.5 pl-4 pr-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sv-border)]">
                {visibleCandidates.map((candidate, idx) => (
                  <tr
                    key={candidate.id}
                    className="hover:bg-[var(--sv-surface-hover)] transition-colors"
                  >
                    <td className="py-3.5 pl-5 pr-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <CandidateAvatar
                          src={candidate.photoUrl}
                          name={candidate.name}
                          size="sm"
                          colorIndex={idx}
                        />
                        <span className="text-[14px] font-semibold text-[var(--sv-text)] truncate">
                          {candidate.name}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[13px] text-[var(--sv-text-secondary)]">
                      {candidate.position}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-[var(--sv-text-secondary)]">
                      {candidate.party || "Independent"}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-[var(--sv-text-muted)] truncate max-w-[200px]">
                      {electionById.get(candidate.electionId)?.title || candidate.electionId}
                    </td>
                    <td className="py-3 pl-4 pr-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={saving}
                            onClick={() => openEditDrawer(candidate)}
                            title="Edit candidate"
                            aria-label={`Edit ${candidate.name}`}
                            className="h-8 w-8"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="dangerGhost"
                            size="icon"
                            disabled={saving}
                            onClick={() => removeCandidate(candidate.id)}
                            title="Remove candidate"
                            aria-label={`Remove ${candidate.name}`}
                            className="h-8 w-8"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-[var(--sv-border)] bg-[var(--sv-surface-hover)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--sv-text-muted)] tabular-nums">
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => goToPage(page - 1)}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => goToPage(page + 1)}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Slide-over drawer for adding/editing candidates with image preview */}
      <Drawer
        open={drawerOpen}
        onClose={() => {
          if (saving) return;
          setDrawerOpen(false);
          setEditingCandidate(null);
        }}
        title={editingCandidate ? "Edit candidate" : "Add candidate"}
        description={
          editingCandidate
            ? "Update nominee details, assigned election, or portrait."
            : "Assign a nominee and portrait to an election position."
        }
        footer={
          <>
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => {
                setDrawerOpen(false);
                setEditingCandidate(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="add-candidate-form" loading={saving}>
              {editingCandidate ? "Save changes" : "Create candidate"}
            </Button>
          </>
        }
      >
        <form
          id="add-candidate-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveCandidate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="cand-election">Election</Label>
            <Select
              id="cand-election"
              required
              value={form.electionId || selectedElectionId}
              onChange={(e) => setForm((c) => ({ ...c, electionId: e.target.value }))}
            >
              {elections.map((election) => (
                <option key={election.id} value={election.id}>
                  {election.title}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="cand-name">Full name</Label>
            <Input
              id="cand-name"
              required
              value={form.name}
              onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
              placeholder="Enter full name"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <Label htmlFor="cand-position" className="mb-0">Position</Label>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  navigate("/admin/positions");
                }}
                className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Manage positions
              </button>
            </div>
            {positions.length > 0 && (form.electionId || selectedElectionId) === selectedElectionId ? (
              <Select
                id="cand-position"
                required
                value={form.position}
                onChange={(e) => setForm((c) => ({ ...c, position: e.target.value }))}
              >
                <option value="">Select a position</option>
                {positions.map((pos) => {
                  const isCurrent =
                    editingCandidate &&
                    String(editingCandidate.position || "").trim().toLowerCase() ===
                      String(pos.title || "").trim().toLowerCase();
                  const isFull =
                    typeof pos.maxCandidates === "number" &&
                    (pos.candidateCount || 0) >= pos.maxCandidates &&
                    !isCurrent;
                  return (
                    <option key={pos.id} value={pos.title} disabled={isFull}>
                      {pos.title}
                      {typeof pos.maxCandidates === "number"
                        ? ` (${pos.candidateCount || 0}/${pos.maxCandidates}${isFull ? " — Full" : ""})`
                        : ` (${pos.candidateCount || 0})`}
                    </option>
                  );
                })}
              </Select>
            ) : (
              <Input
                id="cand-position"
                required
                value={form.position}
                onChange={(e) => setForm((c) => ({ ...c, position: e.target.value }))}
                placeholder="e.g. President, Treasurer"
              />
            )}
          </div>

          <div>
            <Label htmlFor="cand-party">Party or affiliation</Label>
            <Input
              id="cand-party"
              value={form.party}
              onChange={(e) => setForm((c) => ({ ...c, party: e.target.value }))}
              placeholder="Independent"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="cand-photo-url">Candidate portrait</Label>
            <div
              onDragEnter={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFile(e.dataTransfer.files?.[0]);
              }}
              className={`border border-dashed rounded-[var(--sv-radius-lg)] p-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 transition-colors ${
                dragActive
                  ? "border-[var(--sv-accent)] bg-[var(--sv-accent-soft)]"
                  : "border-[var(--sv-border-strong)] bg-[var(--sv-surface-hover)]"
              }`}
            >
              <CandidateAvatar src={form.photoUrl} name={form.name || "C"} size="lg" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[12.5px] text-[var(--sv-text-secondary)]">
                  Drop an image under 450KB or upload a file.
                </p>
                <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[var(--sv-radius-md)] border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[12.5px] font-medium text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Upload photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                    disabled={saving}
                  />
                </label>
              </div>
            </div>
            <Input
              id="cand-photo-url"
              required={!editingCandidate}
              value={form.photoUrl}
              onChange={(e) => setForm((c) => ({ ...c, photoUrl: e.target.value }))}
              placeholder="Or paste an image URL (https://...)"
            />
          </div>
        </form>
      </Drawer>

      <ImportCandidatesModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        elections={elections}
        defaultElectionId={selectedElectionId}
        onImport={handleImportCandidates}
      />
    </div>
  );
};

export default CandidatesManagement;
