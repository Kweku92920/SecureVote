import React, { useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Laptop,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useConfirm } from "../context/ConfirmContext";
import { Badge, Button, Card, FieldError, Input, Label } from "./ui";

const STATUS_BADGE = {
  active: { tone: "success", label: "Active" },
  pending: { tone: "warning", label: "Pending" },
  inactive: { tone: "neutral", label: "Inactive" },
  revoked: { tone: "danger", label: "Revoked" },
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const DeviceRestrictionPanel = ({
  enabled = false,
  devices = [],
  activeCount = 0,
  warning = null,
  currentDeviceRegistered = false,
  isSuperAdmin = false,
  saving = false,
  loading = false,
  onToggleEnabled,
  onRegisterCurrent,
  onCreateDevice,
  onUpdateDevice,
  onReissueCode,
  onDeleteDevice,
}) => {
  const confirm = useConfirm();
  const [quickName, setQuickName] = useState("");
  const [quickError, setQuickError] = useState("");

  const [newName, setNewName] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [autoApprove, setAutoApprove] = useState(true);
  const [formError, setFormError] = useState("");

  const [issuedSecret, setIssuedSecret] = useState(null); // { deviceName, code, expiresAt }
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editError, setEditError] = useState("");

  const statusCounts = useMemo(() => {
    const counts = { active: 0, pending: 0, inactive: 0, revoked: 0 };
    for (const d of devices) {
      if (counts[d.status] !== undefined) counts[d.status] += 1;
    }
    return counts;
  }, [devices]);

  const effectiveActiveCount = activeCount ?? statusCounts.active;
  const showEmptyWarning = Boolean(enabled && (effectiveActiveCount === 0 || warning));

  const statusTone = !enabled ? "neutral" : effectiveActiveCount === 0 ? "danger" : "success";
  const statusText = !enabled
    ? "Disabled"
    : effectiveActiveCount === 0
      ? "Enabled · Blocking all voters"
      : `Enabled · ${effectiveActiveCount} active device${effectiveActiveCount === 1 ? "" : "s"}`;

  const copyText = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied to clipboard.`);
    } catch {
      toast.info(`Copy manually: ${value}`);
    }
  };

  const handleQuickRegister = async (e) => {
    e.preventDefault();
    if (!isSuperAdmin || saving) return;
    const clean = quickName.trim();
    if (clean.length < 2) {
      setQuickError("Enter a label of at least 2 characters for this device.");
      return;
    }
    setQuickError("");
    const result = await onRegisterCurrent({ name: clean, activateImmediately: true });
    if (result?.ok) {
      setQuickName("");
    } else if (result?.error) {
      setQuickError(result.error);
    }
  };

  const handleCreateRemote = async (e) => {
    e.preventDefault();
    if (!isSuperAdmin || saving) return;
    const cleanName = newName.trim();
    if (cleanName.length < 2) {
      setFormError("Device name must be at least 2 characters.");
      return;
    }
    setFormError("");
    const result = await onCreateDevice({
      name: cleanName,
      notes: newNotes.trim(),
      autoApproveOnEnroll: autoApprove,
    });
    if (result?.ok && result.enrollmentCode) {
      setIssuedSecret({
        deviceName: result.device?.name || cleanName,
        code: result.enrollmentCode,
        expiresAt: result.enrollmentExpiresAt,
      });
      setNewName("");
      setNewNotes("");
    } else if (result?.error) {
      setFormError(result.error);
    }
  };

  const handleStartEdit = (device) => {
    setEditingId(device.id);
    setEditName(device.name || "");
    setEditNotes(device.notes || "");
    setEditError("");
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditName("");
    setEditNotes("");
    setEditError("");
  };

  const handleSaveEdit = async (device) => {
    const cleanName = editName.trim();
    if (cleanName.length < 2) {
      setEditError("Device name must be at least 2 characters.");
      return;
    }
    setEditError("");
    const result = await onUpdateDevice(
      device.id,
      { name: cleanName, notes: editNotes.trim() },
      "Device details updated."
    );
    if (result?.ok) {
      handleCancelEdit();
    } else if (result?.error) {
      setEditError(result.error);
    }
  };

  const handleStatusChange = async (device, nextStatus, message) => {
    if (!isSuperAdmin || saving) return;
    await onUpdateDevice(device.id, { status: nextStatus }, message);
  };

  const handleRevoke = async (device) => {
    if (!isSuperAdmin || saving) return;
    const confirmed = await confirm({
      title: "Revoke authorized device?",
      message: `Revoke "${device.name}"? Its server-issued identity token will be permanently invalidated immediately. To authorize it again later, you must reissue a new enrollment code.`,
      confirmText: "Revoke device",
      cancelText: "Cancel",
    });
    if (!confirmed) return;
    await onUpdateDevice(device.id, { status: "revoked" }, `"${device.name}" revoked.`);
  };

  const handleReissue = async (device) => {
    if (!isSuperAdmin || saving) return;
    const confirmed = await confirm({
      title: "Reissue enrollment code?",
      message: `Issuing a new enrollment code for "${device.name}" immediately invalidates any previously issued device token and requires re-enrolling the device.`,
      confirmText: "Reissue code",
      cancelText: "Cancel",
    });
    if (!confirmed) return;
    const result = await onReissueCode(device.id);
    if (result?.ok && result.enrollmentCode) {
      setIssuedSecret({
        deviceName: result.device?.name || device.name,
        code: result.enrollmentCode,
        expiresAt: result.enrollmentExpiresAt,
      });
    }
  };

  const handleDelete = async (device) => {
    if (!isSuperAdmin || saving) return;
    const confirmed = await confirm({
      title: "Remove registered device?",
      message: `Permanently remove "${device.name}"? Any voter sessions using this device will be blocked immediately if device restriction is enabled.`,
      confirmText: "Remove",
      cancelText: "Cancel",
    });
    if (!confirmed) return;
    await onDeleteDevice(device.id, `"${device.name}" removed.`);
    if (editingId === device.id) handleCancelEdit();
  };

  const enrollUrl = issuedSecret
    ? `${window.location.origin}/device-enroll?code=${encodeURIComponent(issuedSecret.code)}`
    : "";

  return (
    <Card className="overflow-hidden">
      {/* Header with optional Super Admin enable/disable toggle */}
      <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
              !enabled
                ? "bg-[var(--sv-surface-subtle)] text-[var(--sv-text-muted)]"
                : effectiveActiveCount === 0
                  ? "bg-[var(--sv-danger-soft)] text-[var(--sv-danger-text)]"
                  : "bg-emerald-500/12 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
            }`}
          >
            <Laptop className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold text-[var(--sv-text)]">
                Registered device restriction
              </h2>
              <Badge tone={statusTone}>{statusText}</Badge>
            </div>
            <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5 leading-relaxed">
              {enabled
                ? "Only devices registered and activated by the Super Admin can access the voter portal, from any Wi-Fi or mobile network."
                : "Currently disabled. All eligible voters can access the voting portal from any device. You can still register devices below before turning this on."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-center shrink-0">
          <label
            htmlFor="device-restriction-toggle"
            className="text-[12.5px] font-medium text-[var(--sv-text-secondary)] cursor-pointer select-none whitespace-nowrap"
          >
            {enabled ? "On" : "Off"}
          </label>
          <button
            id="device-restriction-toggle"
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Enable registered device restriction"
            disabled={!isSuperAdmin || saving}
            onClick={() => isSuperAdmin && !saving && onToggleEnabled?.(!enabled)}
            className={`relative w-11 h-6 rounded-full shrink-0 transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed ${
              enabled ? "bg-[var(--sv-success)]" : "bg-[var(--sv-border-strong)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                enabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* Empty fail-safe warning (only when restriction is enabled) */}
        {showEmptyWarning && (
          <div
            role="alert"
            className="p-3.5 rounded-[12px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] flex items-start gap-3"
          >
            <AlertTriangle
              className="w-4.5 h-4.5 text-[var(--sv-danger-text)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5 text-[13px] text-[var(--sv-danger-text)]">
              <p className="font-semibold">No active authorized devices registered</p>
              <p className="leading-relaxed opacity-90">
                {warning ||
                  "Registered device restriction is enabled, but no active authorized voting devices are registered. All voter portal access is currently blocked until the Super Admin registers and activates at least one device or disables the restriction."}
              </p>
            </div>
          </div>
        )}

        {/* Current browser registration status */}
        <div className="px-3.5 py-3 rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <div className="flex items-center gap-2 min-w-0">
              {currentDeviceRegistered ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="font-medium text-[var(--sv-text)]">
                    This browser holds an active authorized device token.
                  </span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4 text-[var(--sv-text-muted)] shrink-0" aria-hidden="true" />
                  <span className="text-[var(--sv-text-secondary)]">
                    This browser is not currently registered as an active voting device.
                  </span>
                </>
              )}
            </div>
          </div>

          {isSuperAdmin && (
            <form onSubmit={handleQuickRegister} className="flex flex-col sm:flex-row gap-2" noValidate>
              <div className="flex-1 min-w-0">
                <Input
                  id="quick-device-name"
                  type="text"
                  maxLength={80}
                  placeholder="Label this device (e.g. Hall A Voting Booth 1)"
                  value={quickName}
                  invalid={Boolean(quickError)}
                  onChange={(e) => {
                    setQuickName(e.target.value);
                    if (quickError) setQuickError("");
                  }}
                />
                {quickError && <FieldError>{quickError}</FieldError>}
              </div>
              <Button type="submit" variant="secondary" size="sm" loading={saving} className="h-10 shrink-0">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Register this device
              </Button>
            </form>
          )}
        </div>

        {/* One-time enrollment code display */}
        {issuedSecret && (
          <div
            role="status"
            className="p-4 rounded-[12px] border border-indigo-300/70 dark:border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-500/10 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <p className="text-[13.5px] font-semibold text-[var(--sv-text)]">
                  One-time enrollment ready for “{issuedSecret.deviceName}”
                </p>
                <p className="text-[12px] text-[var(--sv-text-secondary)] leading-relaxed">
                  Open this link or enter the code on the polling device you want to authorize. This code is shown once and expires{" "}
                  <span className="font-medium">{formatDateTime(issuedSecret.expiresAt)}</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIssuedSecret(null)}
                aria-label="Dismiss enrollment code"
                className="p-1 rounded-[8px] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="px-3 py-2 rounded-[9px] bg-[var(--sv-surface)] border border-[var(--sv-border)] flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[var(--sv-text-muted)]">Enrollment code</p>
                  <p className="font-mono text-[13.5px] font-bold text-[var(--sv-text)] truncate select-all">
                    {issuedSecret.code}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => copyText(issuedSecret.code, "Enrollment code")}
                  className="shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy
                </Button>
              </div>

              <div className="px-3 py-2 rounded-[9px] bg-[var(--sv-surface)] border border-[var(--sv-border)] flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[var(--sv-text-muted)]">Enrollment link</p>
                  <p className="font-mono text-[12px] text-[var(--sv-text-secondary)] truncate select-all">
                    {enrollUrl}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => copyText(enrollUrl, "Enrollment link")}
                  className="shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Register Remote Device Form */}
        {isSuperAdmin ? (
          <form
            onSubmit={handleCreateRemote}
            noValidate
            className="p-4 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-bg)] space-y-3.5"
          >
            <p className="text-[13px] font-semibold text-[var(--sv-text)]">
              Add remote voting device (one-time enrollment code)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <Label htmlFor="device-name-input">Device name</Label>
                <Input
                  id="device-name-input"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Library Tablet #3"
                  value={newName}
                  invalid={Boolean(formError)}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (formError) setFormError("");
                  }}
                />
              </div>
              <div className="sm:col-span-6">
                <Label htmlFor="device-notes-input">Notes / location (optional)</Label>
                <Input
                  id="device-notes-input"
                  type="text"
                  maxLength={240}
                  placeholder="e.g. Main hall desk, issued to officer"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                />
              </div>
            </div>

            {formError && <FieldError className="mt-0">{formError}</FieldError>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
              <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--sv-text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                  className="rounded border-[var(--sv-border-strong)] accent-indigo-600 w-4 h-4"
                />
                Approve automatically when enrolled
              </label>

              <Button type="submit" size="sm" loading={saving}>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Generate enrollment code
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-[12.5px] text-[var(--sv-text-muted)]">
            Only the <span className="font-semibold text-[var(--sv-text)]">Super Admin</span> can register, approve, revoke, or remove authorized voting devices.
          </p>
        )}

        {/* Registered Devices List */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-[var(--sv-text)]">
              Registered devices ({devices.length})
            </h3>
            <span className="text-[12px] text-[var(--sv-text-muted)] tabular-nums">
              {statusCounts.active} active · {statusCounts.pending} pending · {statusCounts.inactive} inactive · {statusCounts.revoked} revoked
            </span>
          </div>

          {loading ? (
            <div className="rounded-[12px] border border-[var(--sv-border)] px-4 py-6 text-center text-[13px] text-[var(--sv-text-muted)]">
              Loading registered devices...
            </div>
          ) : devices.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--sv-border-strong)] px-4 py-7 text-center">
              <p className="text-[13px] font-medium text-[var(--sv-text-secondary)]">
                No voting devices registered yet.
              </p>
              <p className="text-[12px] text-[var(--sv-text-muted)] mt-1">
                Register this browser or generate a one-time 24-hour enrollment code above to authorize voting devices.
              </p>
            </div>
          ) : (
            <div className="rounded-[12px] border border-[var(--sv-border)] divide-y divide-[var(--sv-border)] overflow-hidden bg-[var(--sv-surface)]">
              {devices.map((device) => {
                const badge = STATUS_BADGE[device.status] || STATUS_BADGE.inactive;
                const isEditing = editingId === device.id;
                const enrollmentState = device.isBound
                  ? "Enrolled"
                  : device.status === "revoked"
                    ? "Token revoked"
                    : device.hasPendingEnrollment
                      ? "Awaiting enrollment"
                      : device.enrollmentExpired
                        ? "Code expired"
                        : "Unbound";

                return (
                  <div
                    key={device.id}
                    className={`px-3.5 sm:px-4 py-3.5 space-y-2.5 ${
                      isEditing ? "bg-indigo-50/40 dark:bg-indigo-500/10" : ""
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <Label htmlFor={`edit-device-name-${device.id}`}>Device name</Label>
                            <Input
                              id={`edit-device-name-${device.id}`}
                              type="text"
                              maxLength={80}
                              value={editName}
                              invalid={Boolean(editError)}
                              onChange={(e) => {
                                setEditName(e.target.value);
                                if (editError) setEditError("");
                              }}
                            />
                          </div>
                          <div>
                            <Label htmlFor={`edit-device-notes-${device.id}`}>Notes</Label>
                            <Input
                              id={`edit-device-notes-${device.id}`}
                              type="text"
                              maxLength={240}
                              value={editNotes}
                              onChange={(e) => setEditNotes(e.target.value)}
                            />
                          </div>
                        </div>
                        {editError && <FieldError className="mt-0">{editError}</FieldError>}
                        <div className="flex items-center justify-end gap-2">
                          <Button type="button" variant="secondary" size="sm" onClick={handleCancelEdit} disabled={saving}>
                            Cancel
                          </Button>
                          <Button type="button" size="sm" loading={saving} onClick={() => handleSaveEdit(device)}>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[14px] font-semibold break-words ${
                                device.status === "revoked"
                                  ? "text-[var(--sv-text-muted)] line-through"
                                  : "text-[var(--sv-text)]"
                              }`}
                            >
                              {device.name}
                            </span>
                            <Badge tone={badge.tone}>{badge.label}</Badge>
                            {device.isCurrentDevice && <Badge tone="accent">This device</Badge>}
                            <span className="text-[11.5px] font-medium text-[var(--sv-text-muted)]">
                              {enrollmentState}
                            </span>
                          </div>

                          {device.notes && (
                            <p className="text-[12.5px] text-[var(--sv-text-secondary)]">
                              {device.notes}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--sv-text-muted)]">
                            {device.userAgentHint && <span>{device.userAgentHint}</span>}
                            <span>Registered: {formatDateTime(device.createdAt)}</span>
                            <span>Last active: {formatDateTime(device.lastSeenAt)}</span>
                            {device.lastIp && (
                              <span className="font-mono">Last IP: {device.lastIp}</span>
                            )}
                            {device.enrolledIp && device.enrolledIp !== device.lastIp && (
                              <span className="font-mono">Enrolled IP: {device.enrolledIp}</span>
                            )}
                          </div>
                        </div>

                        {isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1.5 self-start lg:self-center shrink-0">
                            {device.status === "pending" && device.isBound && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={saving}
                                onClick={() =>
                                  handleStatusChange(device, "active", `"${device.name}" approved and active.`)
                                }
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                Approve
                              </Button>
                            )}
                            {device.status === "inactive" && device.isBound && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={saving}
                                onClick={() =>
                                  handleStatusChange(device, "active", `"${device.name}" activated.`)
                                }
                              >
                                <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Activate
                              </Button>
                            )}
                            {device.status === "active" && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={saving}
                                onClick={() =>
                                  handleStatusChange(device, "inactive", `"${device.name}" deactivated.`)
                                }
                              >
                                <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Deactivate
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={saving}
                              onClick={() => handleReissue(device)}
                              title="Reissue enrollment code"
                              aria-label={`Reissue enrollment code for ${device.name}`}
                              className="h-8 w-8"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={saving}
                              onClick={() => handleStartEdit(device)}
                              title="Edit device label and notes"
                              aria-label={`Edit ${device.name}`}
                              className="h-8 w-8"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                            {device.status !== "revoked" && (
                              <Button
                                type="button"
                                variant="dangerGhost"
                                size="icon"
                                disabled={saving}
                                onClick={() => handleRevoke(device)}
                                title="Revoke device token"
                                aria-label={`Revoke ${device.name}`}
                                className="h-8 w-8"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="dangerGhost"
                              size="icon"
                              disabled={saving}
                              onClick={() => handleDelete(device)}
                              title="Remove device"
                              aria-label={`Remove ${device.name}`}
                              className="h-8 w-8"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};

export default DeviceRestrictionPanel;
