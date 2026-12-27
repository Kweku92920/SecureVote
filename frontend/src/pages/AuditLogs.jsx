import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { ChevronLeft, ChevronRight, FileText, Search } from "lucide-react";
import { api } from "../lib/api";
import { Button, Card, EmptyState, Input, PageHeader, Skeleton } from "../components/ui";

const tabs = [
  { id: "login", label: "Login history" },
  { id: "activity", label: "Activity logs" },
  { id: "security", label: "Security & IP blocks" },
];
const pageSize = 20;

const AuditLogs = () => {
  const [activeTab, setActiveTab] = useState("login");
  const [searchQuery, setSearchQuery] = useState("");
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

  const visibleLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        String(log.event || "").toLowerCase().includes(q) ||
        String(log.details || "").toLowerCase().includes(q)
    );
  }, [logs, searchQuery]);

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
    <div className="space-y-6 text-left">
      <PageHeader
        title="Audit logs"
        description="Inspect authentication records and administrative changes across the platform."
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Audit log category"
          className="inline-flex flex-wrap items-center gap-1.5 self-start max-w-full"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-1.5 text-[12.5px] font-bold rounded-full transition-all border ${
                activeTab === tab.id
                  ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-transparent shadow-sm"
                  : "bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] border-[var(--sv-border)] hover:border-indigo-300"
              }`}
            >
              {tab.label}
            </button>
          ))}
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
            placeholder="Filter visible events..."
            className="pl-9 h-9"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : visibleLogs.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No audit events found"
          description="Authentication and administrative actions will be recorded here automatically."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] text-[12px] font-medium text-[var(--sv-text-muted)]">
                  <th className="py-2.5 pl-5 pr-4 font-medium w-[200px]">Event</th>
                  <th className="py-2.5 px-4 font-medium">Details</th>
                  <th className="py-2.5 pl-4 pr-5 font-medium text-right w-[190px]">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sv-border)]">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--sv-surface-hover)] transition-colors">
                    <td className="py-3 pl-5 pr-4 text-[13.5px] font-medium text-[var(--sv-text)] whitespace-nowrap">
                      {log.event}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-[var(--sv-text-secondary)] break-words">
                      {log.details}
                    </td>
                    <td className="py-3 pl-4 pr-5 text-right text-[12.5px] font-mono text-[var(--sv-text-muted)] tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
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
    </div>
  );
};

export default AuditLogs;
