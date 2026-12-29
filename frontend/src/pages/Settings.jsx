import React, { useState, useEffect, useCallback } from "react";
import { toast } from "react-toastify";
import { ArrowRight, Pencil, Plus, ShieldCheck, Trash2, Tv } from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { getRoleHomePath, getRoleTone, hasAnyPermission, hasPermission } from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import { useTheme } from "../context/ThemeContext";
import AddAdminModal from "../components/AddAdminModal";
import DeviceRestrictionPanel from "../components/DeviceRestrictionPanel";
import { Badge, Button, Card, PageHeader, Skeleton, getAccentPalette } from "../components/ui";

const ToggleRow = ({ id, label, description, checked, onToggle }) => (
  <div className="py-4 flex items-center justify-between gap-4 sm:gap-6">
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

const SettingsContent = ({ user, onRefreshUser }) => {
  const navigate = useNavigate();
  const [admins, setAdmins] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [preferences, setPreferences] = useState({
    darkMode: false,
    language: "English",
    auditLogging: true,
    voteConfirmation: true,
  });
  const [deviceMeta, setDeviceMeta] = useState({
    deviceRestrictionEnabled: false,
    activeDeviceCount: 0,
    deviceAccessWarning: null,
  });
  const [devices, setDevices] = useState([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [savingDeviceSettings, setSavingDeviceSettings] = useState(false);
  const [broadcastVisibilityMode, setBroadcastVisibilityMode] = useState("live_results");
  const confirm = useConfirm();
  const { setTheme } = useTheme();

  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.role === "Super Admin");
  const canViewAdmins = hasAnyPermission(user, ["admins:view", "roles:view", "roles:manage", "roles:grant"]);
  const canCreateAdmin = hasPermission(user, "admins:create");
  const canEditAdmin = hasPermission(user, "admins:edit");
  const canDeleteAdmin = hasPermission(user, "admins:delete");
  const canViewRoles = hasAnyPermission(user, ["roles:view", "roles:manage", "roles:grant"]);
  const canViewSettings = hasAnyPermission(user, ["settings:view", "settings:manage"]);
  const canManageSettings = hasPermission(user, "settings:manage");
  const canResetElections = hasPermission(user, "danger:reset");
  const canPurgeLogs = hasAnyPermission(user, ["danger:purge", "audit:purge"]);

  const fetchAdmins = useCallback(async () => {
    if (!canViewAdmins) {
      setLoadingAdmins(false);
      return;
    }
    setLoadingAdmins(true);
    try {
      setAdmins(await api.get("/admins"));
    } catch {
      // Quiet fallback if unavailable
    } finally {
      setLoadingAdmins(false);
    }
  }, [canViewAdmins]);

  useEffect(() => {
    fetchAdmins();
  }, [fetchAdmins]);

  const applyServerSettings = useCallback(
    (settings) => {
      if (!settings) return;
      setTheme(settings.darkMode ? "dark" : "light");
      setPreferences({
        darkMode: Boolean(settings.darkMode),
        language: settings.language || "English",
        auditLogging: settings.auditLogging !== false,
        voteConfirmation: settings.voteConfirmation !== false,
      });
      setDeviceMeta({
        deviceRestrictionEnabled: Boolean(settings.deviceRestrictionEnabled),
        activeDeviceCount: Number(settings.activeDeviceCount || 0),
        deviceAccessWarning: settings.deviceAccessWarning || null,
      });
      setBroadcastVisibilityMode(
        settings.broadcastVisibilityMode === "confidential" ? "confidential" : "live_results"
      );
    },
    [setTheme]
  );

  const fetchDevices = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoadingDevices(true);
    try {
      const data = await api.get("/devices");
      setDevices(Array.isArray(data?.items) ? data.items : []);
      setDeviceMeta((prev) => ({
        ...prev,
        deviceRestrictionEnabled:
          typeof data?.deviceRestrictionEnabled === "boolean"
            ? data.deviceRestrictionEnabled
            : prev.deviceRestrictionEnabled,
        activeDeviceCount: Number(data?.activeCount || 0),
      }));
    } catch {
      // Quiet fallback if unavailable
    } finally {
      setLoadingDevices(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!canViewSettings) return;
    api
      .get("/settings")
      .then((settings) => applyServerSettings(settings))
      .catch((error) => toast.error(error.message));
    fetchDevices();
  }, [applyServerSettings, canViewSettings, fetchDevices]);

  const savePreferences = async (nextPreferences, successMessage = "Settings saved.") => {
    const previous = preferences;
    setPreferences(nextPreferences);
    setTheme(nextPreferences.darkMode ? "dark" : "light");
    try {
      const saved = await api.put("/settings", {
        darkMode: nextPreferences.darkMode,
        language: nextPreferences.language,
        auditLogging: nextPreferences.auditLogging,
        voteConfirmation: nextPreferences.voteConfirmation,
      });
      applyServerSettings(saved);
      toast.success(successMessage);
    } catch (error) {
      setPreferences(previous);
      setTheme(previous.darkMode ? "dark" : "light");
      toast.error(error.message);
    }
  };

  const handleToggle = (key) => {
    savePreferences({ ...preferences, [key]: !preferences[key] });
  };

  const refreshSettingsOnly = async () => {
    try {
      const settings = await api.get("/settings");
      applyServerSettings(settings);
    } catch {
      // Ignore quiet refresh errors
    }
  };

  const handleToggleDeviceRestriction = async (nextEnabled) => {
    if (!isSuperAdmin || savingDeviceSettings) return;
    if (nextEnabled && deviceMeta.activeDeviceCount === 0) {
      const confirmed = await confirm({
        title: "Enable without active devices?",
        message:
          "No active authorized voting devices are currently registered. Enabling this now will block all voters from signing in until you register and activate at least one device.",
        confirmText: "Enable anyway",
        cancelText: "Cancel",
      });
      if (!confirmed) return;
    }
    setSavingDeviceSettings(true);
    try {
      const saved = await api.put("/settings", { deviceRestrictionEnabled: Boolean(nextEnabled) });
      applyServerSettings(saved);
      toast.success(
        saved.deviceRestrictionEnabled
          ? "Registered device restriction enabled."
          : "Registered device restriction disabled."
      );
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSavingDeviceSettings(false);
    }
  };

  const handleCreateDevice = async (payload) => {
    if (!isSuperAdmin || savingDeviceSettings) return { ok: false };
    setSavingDeviceSettings(true);
    try {
      const res = await api.post("/devices", payload);
      toast.success(`Enrollment code generated for "${res.device?.name || payload.name}".`);
      await Promise.all([fetchDevices(), refreshSettingsOnly()]);
      return { ok: true, ...res };
    } catch (error) {
      toast.error(error.message);
      return { ok: false, error: error.message };
    } finally {
      setSavingDeviceSettings(false);
    }
  };

  const handleUpdateDevice = async (id, payload, successMessage = "Device updated.") => {
    if (!isSuperAdmin || savingDeviceSettings) return { ok: false };
    setSavingDeviceSettings(true);
    try {
      await api.patch(`/devices/${id}`, payload);
      toast.success(successMessage);
      await Promise.all([fetchDevices(), refreshSettingsOnly()]);
      return { ok: true };
    } catch (error) {
      toast.error(error.message);
      return { ok: false, error: error.message };
    } finally {
      setSavingDeviceSettings(false);
    }
  };

  const handleReissueDeviceCode = async (id) => {
    if (!isSuperAdmin || savingDeviceSettings) return { ok: false };
    setSavingDeviceSettings(true);
    try {
      const res = await api.post(`/devices/${id}/reissue-code`, {});
      toast.success("New enrollment code issued and previous token revoked.");
      await Promise.all([fetchDevices(), refreshSettingsOnly()]);
      return { ok: true, ...res };
    } catch (error) {
      toast.error(error.message);
      return { ok: false, error: error.message };
    } finally {
      setSavingDeviceSettings(false);
    }
  };

  const handleDeleteDevice = async (id, successMessage = "Device removed.") => {
    if (!isSuperAdmin || savingDeviceSettings) return { ok: false };
    setSavingDeviceSettings(true);
    try {
      await api.delete(`/devices/${id}`);
      toast.success(successMessage);
      await Promise.all([fetchDevices(), refreshSettingsOnly()]);
      return { ok: true };
    } catch (error) {
      toast.error(error.message);
      return { ok: false, error: error.message };
    } finally {
      setSavingDeviceSettings(false);
    }
  };

  const handleAdminCreated = (admin) => {
    setAdmins((prev) => [admin, ...prev]);
    setShowAddModal(false);
  };

  const handleAdminUpdated = (updated) => {
    setAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setEditingAdmin(null);
    if (user?.id && user.id === updated.id) {
      onRefreshUser?.();
    }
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
        description="Manage administrator access, roles, console preferences, security rules, and data retention."
      />

      {/* Roles & Permissions entry */}
      {canViewRoles && (
        <Card tone="purple" interactive className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <span className="w-10 h-10 rounded-[11px] bg-[#6552F0] dark:bg-violet-500 text-white shadow-[0_6px_14px_-6px_rgba(101,82,240,0.5)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-bold text-[#3B268F] dark:text-violet-200">Roles & Permissions</h2>
              <p className="text-[13px] text-[#5E528A] dark:text-violet-300/80 mt-0.5">
                Create custom roles, control module-level permissions across the system, and grant or revoke individual user access.
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => navigate("/admin/roles")} className="self-start sm:self-center shrink-0">
            Open matrix
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </Card>
      )}

      {/* Administrators */}
      {canViewAdmins && (
      <Card className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--sv-text)]">Administrators</h2>
            <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5">
              Accounts permitted to access the management console.
            </p>
          </div>
          {canCreateAdmin && (
            <Button size="sm" onClick={() => setShowAddModal(true)}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add admin
            </Button>
          )}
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
              <div key={admin.id} className="p-4 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className={`w-9 h-9 rounded-[11px] bg-gradient-to-br ${palette.avatar} text-white flex items-center justify-center text-[12.5px] font-bold shrink-0 shadow-sm`}>
                    {(admin.name || "?").charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                        {admin.name}
                      </span>
                      <Badge tone={getRoleTone(admin.role, admin.roleColor)}>
                        {admin.role}
                      </Badge>
                    </div>
                    <p className="text-[12.5px] font-mono text-[var(--sv-text-muted)] truncate">
                      @{admin.username}
                    </p>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 shrink-0">
                  {canEditAdmin && (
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
                  )}
                  {canDeleteAdmin && !(user?.id && user.id === admin.id) && (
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
      )}

      {/* Preferences */}
      {canViewSettings && (
      <Card className={`px-4 sm:px-5 py-2 divide-y divide-[var(--sv-border)] ${!canManageSettings ? "opacity-75 pointer-events-none" : ""}`}>
        <ToggleRow
          id="pref-dark-mode"
          label="Dark mode"
          description="Switch the interface between light and dark color schemes."
          checked={preferences.darkMode}
          onToggle={() => canManageSettings && handleToggle("darkMode")}
        />
        <ToggleRow
          id="pref-audit-logging"
          label="Audit logging"
          description="Record optional administrative edits, voter activity, and login events. Critical security and RBAC audit logs are always retained."
          checked={preferences.auditLogging}
          onToggle={() => canManageSettings && handleToggle("auditLogging")}
        />
        <ToggleRow
          id="pref-vote-confirmation"
          label="Vote confirmation step"
          description="Require voters to review and confirm choices before final submission."
          checked={preferences.voteConfirmation}
          onToggle={() => canManageSettings && handleToggle("voteConfirmation")}
        />
      </Card>
      )}

      {/* Broadcast Visibility Mode (managed inside Broadcast Mode only) */}
      {canViewSettings && (
        <Card
          tone={broadcastVisibilityMode === "confidential" ? "purple" : "blue"}
          className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <span
              className={`w-10 h-10 rounded-[11px] text-white flex items-center justify-center shrink-0 ${
                broadcastVisibilityMode === "confidential"
                  ? "bg-[#6552F0] dark:bg-violet-500 shadow-[0_6px_14px_-6px_rgba(101,82,240,0.5)]"
                  : "bg-[#0E83C9] dark:bg-sky-500 shadow-[0_6px_14px_-6px_rgba(14,131,201,0.5)]"
              }`}
            >
              <Tv className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className={`text-[15.5px] font-bold ${
                    broadcastVisibilityMode === "confidential"
                      ? "text-[#3B268F] dark:text-violet-200"
                      : "text-[#0B4A73] dark:text-sky-200"
                  }`}
                >
                  Broadcast Visibility Mode
                </h2>
                <Badge tone={broadcastVisibilityMode === "confidential" ? "accent" : "success"}>
                  {broadcastVisibilityMode === "confidential" ? "Confidential" : "Live Results"}
                </Badge>
              </div>
              <p
                className={`text-[13px] mt-1 leading-relaxed ${
                  broadcastVisibilityMode === "confidential"
                    ? "text-[#5E528A] dark:text-violet-300/80"
                    : "text-[#3F6885] dark:text-sky-300/80"
                }`}
              >
                Switching between Confidential and Live Results can only be done inside Broadcast Mode by the Super Admin.
              </p>
            </div>
          </div>
          {isSuperAdmin && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate("/admin/results/live")}
              className="self-start sm:self-center shrink-0"
            >
              <Tv className="w-3.5 h-3.5" aria-hidden="true" />
              Open broadcast mode
            </Button>
          )}
        </Card>
      )}

      {/* Registered Device Restriction (Optional, Super Admin only) */}
      {canViewSettings && (
        isSuperAdmin ? (
          <DeviceRestrictionPanel
            enabled={deviceMeta.deviceRestrictionEnabled}
            devices={devices}
            activeCount={deviceMeta.activeDeviceCount}
            warning={deviceMeta.deviceAccessWarning}
            isSuperAdmin={isSuperAdmin}
            saving={savingDeviceSettings}
            loading={loadingDevices}
            onToggleEnabled={handleToggleDeviceRestriction}
            onCreateDevice={handleCreateDevice}
            onUpdateDevice={handleUpdateDevice}
            onReissueCode={handleReissueDeviceCode}
            onDeleteDevice={handleDeleteDevice}
          />
        ) : (
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold text-[var(--sv-text)]">
                Registered device restriction
              </h2>
              <Badge tone={deviceMeta.deviceRestrictionEnabled ? "success" : "neutral"}>
                {deviceMeta.deviceRestrictionEnabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
            <p className="text-[13px] text-[var(--sv-text-muted)] mt-1 leading-relaxed">
              {deviceMeta.deviceRestrictionEnabled
                ? "Voter portal access is currently restricted to registered, active devices."
                : "Currently disabled. Eligible voters can access the voting portal from any device."}{" "}
              Only the Super Admin can enable, disable, or manage authorized voting devices.
            </p>
          </Card>
        )
      )}

      {/* Danger Zone */}
      {(canResetElections || canPurgeLogs) && (
      <Card tone="rose" className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#DC3B5E]/20 dark:border-rose-400/20">
          <h2 className="text-[15.5px] font-bold text-[#831833] dark:text-rose-200">Danger zone</h2>
          <p className="text-[12.5px] text-[#874B5A] dark:text-rose-300/80 mt-0.5">
            Irreversible actions affecting live election data and historical logs.
          </p>
        </div>

        <div className="divide-y divide-[var(--sv-border)]">
          {canResetElections && (
          <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-[var(--sv-text)]">Reset all elections</p>
              <p className="text-[13px] text-[var(--sv-text-muted)]">
                Delete every election, candidate, and cast vote while keeping voter accounts.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={handleResetElections} className="self-start sm:self-auto shrink-0">
              Reset elections
            </Button>
          </div>
          )}
          {canPurgeLogs && (
          <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-[var(--sv-text)]">Purge old audit logs</p>
              <p className="text-[13px] text-[var(--sv-text-muted)]">
                Remove audit entries older than 90 days.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={handlePurgeLogs} className="self-start sm:self-auto shrink-0">
              Purge logs
            </Button>
          </div>
          )}
        </div>
      </Card>
      )}

      {showAddModal && (
        <AddAdminModal
          currentUser={user}
          onClose={() => setShowAddModal(false)}
          onCreated={handleAdminCreated}
        />
      )}
      {editingAdmin && (
        <AddAdminModal
          key={editingAdmin.id}
          currentUser={user}
          initialAdmin={editingAdmin}
          onClose={() => setEditingAdmin(null)}
          onUpdated={handleAdminUpdated}
        />
      )}
    </div>
  );
};

const Settings = ({ user, onRefreshUser }) => {
  const allowed = hasAnyPermission(user, [
    "settings:view",
    "settings:manage",
    "admins:view",
    "danger:reset",
    "danger:purge",
    "roles:view",
    "roles:manage",
    "roles:grant",
  ]);
  if (!allowed) {
    return <Navigate to={getRoleHomePath(user)} replace />;
  }
  return <SettingsContent user={user} onRefreshUser={onRefreshUser} />;
};

export default Settings;
