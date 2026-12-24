import React, { useState, useEffect, useCallback } from "react";
import { toast } from "react-toastify";
import { Check, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { PERMISSION_MATRIX, getRoleTone } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import { useTheme } from "../context/ThemeContext";
import AddAdminModal from "../components/AddAdminModal";
import { Badge, Button, Card, PageHeader, Skeleton, getAccentPalette } from "../components/ui";

const ToggleRow = ({ id, label, description, checked, onToggle }) => (
  <div className="py-4 flex items-center justify-between gap-6">
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[14px] font-medium text-[var(--sv-text)] cursor-pointer">
        {label}
      </label>
      <p className="text-[13px] text-[var(--sv-text-muted)] mt-0.5">{description}</p>
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`relative w-10 h-5.5 rounded-full shrink-0 transition-colors duration-150 ${
        checked ? "bg-[var(--sv-success)]" : "bg-[var(--sv-border-strong)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white transition-transform duration-150 ${
          checked ? "translate-x-[18px]" : "translate-x-0"
        }`}
      />
    </button>
  </div>
);

const Settings = ({ user }) => {
  const [admins, setAdmins] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [preferences, setPreferences] = useState({
    darkMode: false,
    language: "English",
    auditLogging: true,
    ipRestriction: false,
    voteConfirmation: true,
  });
  const confirm = useConfirm();
  const { setTheme } = useTheme();

  const fetchAdmins = useCallback(async () => {
    setLoadingAdmins(true);
    try {
      setAdmins(await api.get("/admins"));
    } catch {
      // Quiet fallback if unavailable
    } finally {
      setLoadingAdmins(false);
    }
  }, []);

  useEffect(() => {
    fetchAdmins();
  }, [fetchAdmins]);

  useEffect(() => {
    api
      .get("/settings")
      .then((settings) => {
        setTheme(settings.darkMode ? "dark" : "light");
        setPreferences({
          darkMode: settings.darkMode,
          language: settings.language,
          auditLogging: settings.auditLogging,
          ipRestriction: settings.ipRestriction,
          voteConfirmation: settings.voteConfirmation,
        });
      })
      .catch((error) => toast.error(error.message));
  }, [setTheme]);

  const savePreferences = async (nextPreferences) => {
    setPreferences(nextPreferences);
    setTheme(nextPreferences.darkMode ? "dark" : "light");
    try {
      await api.put("/settings", nextPreferences);
      toast.success("Settings saved.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleToggle = (key) => {
    savePreferences({ ...preferences, [key]: !preferences[key] });
  };

  const handleAdminCreated = (admin) => {
    setAdmins((prev) => [admin, ...prev]);
    setShowAddModal(false);
  };

  const handleAdminUpdated = (updated) => {
    setAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setEditingAdmin(null);
  };

  const handleDeleteAdmin = async (admin) => {
    const confirmed = await confirm({
      title: "Remove administrator?",
      message: `Remove ${admin.name} (${admin.username}) from the console?`,
      confirmText: "Remove",
      cancelText: "Cancel",
    });
    if (!confirmed) return;
    try {
      await api.delete(`/admins/${admin.id}`);
      setAdmins((prev) => prev.filter((a) => a.id !== admin.id));
      toast.success(`${admin.name} removed.`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleResetElections = async () => {
    const confirmReset = await confirm({
      title: "Reset all elections?",
      message: "This permanently removes all elections, candidates, and votes from the system.",
      confirmText: "Reset elections",
      cancelText: "Cancel",
    });
    if (!confirmReset) return;
    try {
      await api.post("/settings/reset-elections", {});
      toast.success("All election data was reset.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handlePurgeLogs = async () => {
    const confirmPurge = await confirm({
      title: "Purge audit logs?",
      message: "This deletes all audit history older than 90 days.",
      confirmText: "Purge logs",
      cancelText: "Cancel",
    });
    if (!confirmPurge) return;
    try {
      const result = await api.post("/settings/purge-logs", {});
      toast.success(`${result.deleted} audit logs purged.`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <div className="space-y-6 text-left max-w-4xl">
      <PageHeader
        title="Settings"
        description="Manage administrator access, console preferences, security rules, and data retention."
      />

      {/* Administrators */}
      <Card className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--sv-text)]">Administrators</h2>
            <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5">
              Accounts permitted to access the management console.
            </p>
          </div>
          <Button size="sm" onClick={() => setShowAddModal(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add admin
          </Button>
        </div>

        <div className="divide-y divide-[var(--sv-border)]">
          {loadingAdmins ? (
            <div className="p-5 space-y-2.5">
              {[0, 1].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : admins.length === 0 ? (
            <p className="p-6 text-[13.5px] text-[var(--sv-text-muted)] text-center">
              No administrators configured yet.
            </p>
          ) : (
            admins.map((admin, idx) => {
              const palette = getAccentPalette(idx);
              return (
              <div key={admin.id} className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`w-9 h-9 rounded-[11px] bg-gradient-to-br ${palette.avatar} text-white flex items-center justify-center text-[12.5px] font-bold shrink-0 shadow-sm`}>
                    {(admin.name || "?").charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                        {admin.name}
                      </span>
                      <Badge tone={getRoleTone(admin.role)}>
                        {admin.role}
                      </Badge>
                    </div>
                    <p className="text-[12.5px] font-mono text-[var(--sv-text-muted)] truncate">
                      @{admin.username}
                    </p>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setEditingAdmin(admin)}
                    title="Edit administrator"
                    aria-label={`Edit ${admin.name}`}
                    className="h-8 w-8"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                  {!(user?.id && user.id === admin.id) && (
                    <Button
                      variant="dangerGhost"
                      size="icon"
                      onClick={() => handleDeleteAdmin(admin)}
                      title="Remove administrator"
                      aria-label={`Remove ${admin.name}`}
                      className="h-8 w-8"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
              );
            })
          )}
        </div>
      </Card>

      {/* Role Permissions Matrix */}
      <Card className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)]">
          <h2 className="text-[15px] font-semibold text-[var(--sv-text)]">Role permissions</h2>
          <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5">
            Server-enforced access boundaries separating Super Admin, Admin, and Viewer accounts.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[520px]">
            <thead>
              <tr className="bg-[var(--sv-surface-hover)] border-b border-[var(--sv-border)] text-[12px] font-medium text-[var(--sv-text-muted)]">
                <th className="py-2.5 pl-5 pr-4 font-medium">Capability</th>
                <th className="py-2.5 px-4 font-medium text-center">Super Admin</th>
                <th className="py-2.5 px-4 font-medium text-center">Admin</th>
                <th className="py-2.5 pl-4 pr-5 font-medium text-center">Viewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--sv-border)]">
              {PERMISSION_MATRIX.map((row) => (
                <tr key={row.label} className="hover:bg-[var(--sv-surface-hover)] transition-colors">
                  <td className="py-2.5 pl-5 pr-4 text-[13px] text-[var(--sv-text)] font-medium">
                    {row.label}
                  </td>
                  {[row.superAdmin, row.admin, row.viewer].map((allowed, idx) => (
                    <td key={idx} className="py-2.5 px-4 text-center">
                      {allowed ? (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                          <Check className="w-3.5 h-3.5" aria-label="Allowed" />
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--sv-surface-subtle)] text-[var(--sv-text-muted)]">
                          <Minus className="w-3.5 h-3.5" aria-label="Denied" />
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Preferences */}
      <Card className="px-5 py-2 divide-y divide-[var(--sv-border)]">
        <ToggleRow
          id="pref-dark-mode"
          label="Dark mode"
          description="Switch the interface between light and dark color schemes."
          checked={preferences.darkMode}
          onToggle={() => handleToggle("darkMode")}
        />
        <ToggleRow
          id="pref-audit-logging"
          label="Audit logging"
          description="Record administrative edits and login events for compliance review."
          checked={preferences.auditLogging}
          onToggle={() => handleToggle("auditLogging")}
        />
        <ToggleRow
          id="pref-ip-restriction"
          label="IP restriction"
          description="Restrict ballot access to authorized network ranges."
          checked={preferences.ipRestriction}
          onToggle={() => handleToggle("ipRestriction")}
        />
        <ToggleRow
          id="pref-vote-confirmation"
          label="Vote confirmation step"
          description="Require voters to review and confirm choices before final submission."
          checked={preferences.voteConfirmation}
          onToggle={() => handleToggle("voteConfirmation")}
        />
      </Card>

      {/* Danger Zone */}
      <Card className="overflow-hidden border-[var(--sv-danger-border)]">
        <div className="px-5 py-4 border-b border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)]">
          <h2 className="text-[15px] font-semibold text-[var(--sv-danger-text)]">Danger zone</h2>
          <p className="text-[12.5px] text-[var(--sv-danger-text)]/80 mt-0.5">
            Irreversible actions affecting live election data and historical logs.
          </p>
        </div>

        <div className="divide-y divide-[var(--sv-border)]">
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[14px] font-medium text-[var(--sv-text)]">Reset all elections</p>
              <p className="text-[13px] text-[var(--sv-text-muted)]">
                Delete every election, candidate, and cast vote while keeping voter accounts.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={handleResetElections}>
              Reset elections
            </Button>
          </div>
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[14px] font-medium text-[var(--sv-text)]">Purge old audit logs</p>
              <p className="text-[13px] text-[var(--sv-text-muted)]">
                Remove audit entries older than 90 days.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={handlePurgeLogs}>
              Purge logs
            </Button>
          </div>
        </div>
      </Card>

      {showAddModal && (
        <AddAdminModal onClose={() => setShowAddModal(false)} onCreated={handleAdminCreated} />
      )}
      {editingAdmin && (
        <AddAdminModal
          key={editingAdmin.id}
          initialAdmin={editingAdmin}
          onClose={() => setEditingAdmin(null)}
          onUpdated={handleAdminUpdated}
        />
      )}
    </div>
  );
};

export default Settings;
