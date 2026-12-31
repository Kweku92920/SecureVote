import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { ChevronLeft, ChevronRight, FileText, Search, ShieldCheck, ShieldAlert } from "lucide-react";
import { api } from "../lib/api";
import { Button, Card, EmptyState, Input, Skeleton } from "../components/ui";

const tabs = [
  { id: "login", label: "Login history" },
  { id: "activity", label: "Activity logs" },
  { id: "security", label: "Security & access" },
];
const pageSize = 20;

const AuditLogs = () => {
  const [activeTab, setActiveTab] = useState("login");
  const [searchQuery, setSearchQuery] = useState("");
  const [logs, setLogs] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verifyReport, setVerifyReport] = useState(null);

  const handleVerifyIntegrity = async () => {
    try {
      setVerifying(true);
      const report = await api.get("/audit-logs/verify");
      setVerifyReport(report);
      if (report?.valid) {
        toast.success("Audit trail integrity verified.");
      } else {
        toast.error(report?.reason || "Integrity issue detected in audit trail.");
      }
    } catch (error) {
      toast.error(error.message || "Could not verify audit trail integrity.");
    } finally {
      setVerifying(false);
    }
  };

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
    <div className="space-y-5 text-left">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Audit log category"
          className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs self-start max-w-full"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center justify-center h-8.5 px-3.5 text-[13px] font-semibold rounded-[9px] whitespace-nowrap transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                activeTab === tab.id
                  ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                  : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="relative w-full sm:w-64">
            <Search
              className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter visible events..."
              className="pl-9 h-9.5"
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleVerifyIntegrity}
            loading={verifying}
            className="self-start sm:self-auto shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Verify integrity
          </Button>
        </div>
      </div>

      {verifyReport && (
        <div
          role="status"
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[16px] border-[1.5px] px-4 py-3.5 text-[13px] ${
            verifyReport.valid
              ? "border-[#149368]/75 bg-[#ECFDF5] text-[#0B4F39] dark:border-emerald-400/45 dark:bg-emerald-500/[0.11] dark:text-emerald-200"
              : "border-[#DC3B5E]/75 bg-[#FFF1F3] text-[#831833] dark:border-rose-400/45 dark:bg-rose-500/[0.11] dark:text-rose-200"
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {verifyReport.valid ? (
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">
                {verifyReport.valid
                  ? `Chain intact — ${verifyReport.chainedEntries} verified entr${verifyReport.chainedEntries === 1 ? "y" : "ies"}`
                  : `Integrity alert at entry #${verifyReport.brokenAtSeq ?? "?"}`}
              </p>
              <p className="text-[12px] opacity-85 break-all">
                {verifyReport.valid
                  ? verifyReport.headHash
                    ? `Latest fingerprint: ${verifyReport.headHash.slice(0, 24)}…`
                    : "No hash-chained entries recorded yet."
                  : verifyReport.reason}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setVerifyReport(null)} className="self-start sm:self-center shrink-0">
            Dismiss
          </Button>
        </div>
      )}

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
