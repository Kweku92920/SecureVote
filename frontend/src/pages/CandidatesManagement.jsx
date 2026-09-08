import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { api } from "../lib/api";

const pageSize = 12;

const CandidatesManagement = () => {
  const [elections, setElections] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [selectedElectionId, setSelectedElectionId] = useState("");
  const [form, setForm] = useState({ name: "", position: "", photoUrl: "", party: "Independent" });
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
    const result = await api.get(`/candidates?${query.toString()}`);
    setCandidates(result.items || []);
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

  const addCandidate = async (photoOverride = "") => {
    const payload = {
      electionId: selectedElectionId,
      name: form.name.trim(),
      position: form.position.trim(),
      photoUrl: (photoOverride || form.photoUrl).trim(),
      party: form.party.trim() || "Independent",
    };

    if (!payload.electionId) return toast.error("ElectionID is required.");
    if (!payload.name) return toast.error("Candidate name is required.");
    if (!payload.position) return toast.error("Position is required.");
    if (!payload.photoUrl) return toast.error("Candidate photo is required.");

    try {
      setSaving(true);
      await api.post("/candidates", payload);
      toast.success("Candidate onboarded.");
      setForm({ name: "", position: "", photoUrl: "", party: "Independent" });
      await Promise.all([loadElections(), loadCandidates(selectedElectionId, 1)]);
      setPage(1);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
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

  const onPhotoFile = (event) => {
    const file = event.target.files?.[0];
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
      event.target.value = "";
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
    <div className="space-y-6 text-left animate-in fade-in duration-200">
      <div>
        <h2 className="text-2xl font-bold text-[#0f172a] tracking-tight">Candidates</h2>
        <p className="text-[14px] font-medium text-[#64748b] mt-0.5">
          Onboard candidates independently and associate each record with an existing ElectionID.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            addCandidate();
          }}
          className="xl:col-span-5 bg-white border border-[#e2e8f0] rounded-2xl p-6 shadow-xs space-y-4"
        >
          <h3 className="text-[15px] font-bold text-[#0f172a]">Add candidate</h3>
          <div>
            <label className="block text-[12px] font-bold text-[#64748b] mb-1 uppercase tracking-wide">ElectionID</label>
            <select
              required
              value={selectedElectionId}
              onChange={(event) => setSelectedElectionId(event.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-[#e2e8f0] text-[14px] font-semibold text-[#334155]"
            >
              {elections.map((election) => (
                <option key={election.id} value={election.id}>
                  {election.title} - {election.id}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-bold text-[#64748b] mb-1 uppercase tracking-wide">Name</label>
            <input
              required
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-[#e2e8f0] text-[14px]"
              placeholder="Candidate full name"
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold text-[#64748b] mb-1 uppercase tracking-wide">Position</label>
            <input
              required
              value={form.position}
              onChange={(event) => setForm((current) => ({ ...current, position: event.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-[#e2e8f0] text-[14px]"
              placeholder="e.g. President, Treasurer"
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold text-[#64748b] mb-1 uppercase tracking-wide">Party / label</label>
            <input
              value={form.party}
              onChange={(event) => setForm((current) => ({ ...current, party: event.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-[#e2e8f0] text-[14px]"
              placeholder="Independent"
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold text-[#64748b] mb-1 uppercase tracking-wide">Photo</label>
            <input
              required
              value={form.photoUrl}
              onChange={(event) => setForm((current) => ({ ...current, photoUrl: event.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-[#e2e8f0] text-[14px]"
              placeholder="https://..."
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <label className="inline-flex cursor-pointer justify-center px-4 py-2.5 rounded-xl border border-[#e2e8f0] text-[13px] font-bold text-[#475569] hover:bg-[#f8fafc]">
              <input type="file" accept="image/*" className="hidden" onChange={onPhotoFile} disabled={saving} />
              Upload photo
            </label>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-[#16a34a] hover:bg-[#15803d] disabled:bg-neutral-300 text-white font-bold text-[13px]"
            >
              {saving ? "Saving..." : "Create candidate"}
            </button>
          </div>
        </form>

        <div className="xl:col-span-7 bg-white border border-[#e2e8f0] rounded-2xl p-6 shadow-xs">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h3 className="text-[15px] font-bold text-[#0f172a]">Candidate directory</h3>
            <span className="text-[12px] font-bold text-[#64748b]">Page {page} of {totalPages}</span>
          </div>

          {loading ? (
            <div className="py-10 text-center text-[14px] font-medium text-[#64748b]">Loading candidates...</div>
          ) : candidates.length === 0 ? (
            <div className="py-10 text-center text-[14px] font-medium text-[#64748b]">No candidates found.</div>
          ) : (
            <ul className="divide-y divide-[#f1f5f9] max-h-[560px] overflow-y-auto">
              {candidates.map((candidate) => (
                <li key={candidate.id} className="flex items-center gap-4 py-3 first:pt-0">
                  <img
                    src={candidate.photoUrl}
                    alt=""
                    className="w-14 h-14 rounded-xl object-cover border border-[#e2e8f0] flex-shrink-0 bg-[#f8fafc]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#0f172a] text-[14px] truncate">{candidate.name}</p>
                    <p className="text-[12px] font-semibold text-[#64748b] truncate">
                      {candidate.position} | {candidate.party}
                    </p>
                    <p className="text-[11px] font-medium text-[#94a3b8] truncate">
                      {electionById.get(candidate.electionId)?.title || candidate.electionId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeCandidate(candidate.id)}
                    disabled={saving}
                    className="text-[12px] font-bold text-[#991b1b] hover:underline shrink-0"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-end gap-2 mt-5 pt-4 border-t border-[#e2e8f0]/60">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => goToPage(page - 1)}
              className="px-3 py-2 rounded-xl border border-[#e2e8f0] text-[13px] font-bold text-[#475569] disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => goToPage(page + 1)}
              className="px-3 py-2 rounded-xl border border-[#e2e8f0] text-[13px] font-bold text-[#475569] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CandidatesManagement;
