import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { api } from "../lib/api";

const tabs = [
  { id: "login", label: "Login History" },
  { id: "activity", label: "Activity Logs" },
];
const pageSize = 20;

const AuditLogs = () => {
  const [activeTab, setActiveTab] = useState("login");
  const [logs, setLogs] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async (type, nextPage) => {
    const query = new URLSearchParams({ type, page: String(nextPage), limit: String(pageSize) });
    const result = await api.get(`/audit-logs?${query.toString()}`);
    setLogs(result.items || []);
    setTotalPages(Math.max(result.totalPages || 1, 1));
  }, []);

  useEffect(() => {
    const run = async () => {
      try {
        setLoading(true);
        setPage(1);
        await loadLogs(activeTab, 1);
      } catch (error) {
        toast.error(error.message);
      } finally {
        setLoading(false);
      }
    };
    run();
  }, [activeTab, loadLogs]);

  const goToPage = async (nextPage) => {
    const bounded = Math.min(Math.max(nextPage, 1), totalPages);
    setPage(bounded);
    try {
      setLoading(true);
      await loadLogs(activeTab, bounded);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-left animate-in fade-in duration-200">
      <div>
        <h2 className="text-2xl font-bold text-[#0f172a] tracking-tight">Audit Logs</h2>
        <p className="text-[14px] font-medium text-[#64748b] mt-0.5">
          Review authentication events and administrative activity without loading the full audit archive.
        </p>
      </div>

      <div className="flex items-center gap-1.5 border-b border-[#e2e8f0]/40 pb-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-[13px] font-bold transition-all ${
              activeTab === tab.id
                ? "bg-white text-[#0f172a] shadow-xs border border-[#e2e8f0]"
                : "text-[#64748b] hover:text-[#334155]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-[#e2e8f0] rounded-2xl shadow-xs overflow-hidden">
        <div className="grid grid-cols-[minmax(140px,0.8fr)_minmax(180px,1.4fr)_minmax(130px,0.8fr)] gap-4 px-5 py-3 bg-[#f8fafc] border-b border-[#e2e8f0] text-[11px] font-black uppercase tracking-wide text-[#64748b]">
          <span>Event</span>
          <span>Details</span>
          <span>Time</span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-[14px] font-medium text-[#64748b]">Loading logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-[14px] font-medium text-[#64748b]">No records found.</div>
        ) : (
          <div className="max-h-[620px] overflow-y-auto divide-y divide-[#f1f5f9]">
            {logs.map((log) => (
              <div
                key={log.id}
                className="grid grid-cols-1 md:grid-cols-[minmax(140px,0.8fr)_minmax(180px,1.4fr)_minmax(130px,0.8fr)] gap-2 md:gap-4 px-5 py-4 text-[13px]"
              >
                <span className="font-bold text-[#0f172a]">{log.event}</span>
                <span className="font-medium text-[#64748b] break-words">{log.details}</span>
                <span className="font-semibold text-[#94a3b8]">{new Date(log.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-5 py-4 border-t border-[#e2e8f0] bg-[#f8fafc]">
          <span className="text-[12px] font-bold text-[#64748b]">Page {page} of {totalPages}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => goToPage(page - 1)}
              className="px-3 py-2 rounded-xl border border-[#e2e8f0] bg-white text-[13px] font-bold text-[#475569] disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => goToPage(page + 1)}
              className="px-3 py-2 rounded-xl border border-[#e2e8f0] bg-white text-[13px] font-bold text-[#475569] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuditLogs;
