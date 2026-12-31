import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
} from "lucide-react";
import { api } from "../lib/api";
import {
  ALL_PERMISSION_KEYS as FALLBACK_KEYS,
  PERMISSION_MODULES as FALLBACK_MODULES,
  ROLES,
  ROLE_COLORS,
  getRoleTone,
  hasPermission,
  isSuperAdminOnlyPermission,
} from "../lib/permissions";
import { useConfirm } from "../context/ConfirmContext";
import StatCard from "../components/StatCard";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FieldError,
  Input,
  Label,
  Modal,
  Select,
  Skeleton,
  Textarea,
  getAccentPalette,
} from "../components/ui";

const COLOR_DOT_CLASSES = {
  indigo: "bg-indigo-500",
  cyan: "bg-cyan-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  violet: "bg-violet-500",
  rose: "bg-rose-500",
};

const COLOR_RING_CLASSES = {
  indigo: "ring-indigo-500/40 border-indigo-500",
  cyan: "ring-cyan-500/40 border-cyan-500",
  emerald: "ring-emerald-500/40 border-emerald-500",
  amber: "ring-amber-500/40 border-amber-500",
  violet: "ring-violet-500/40 border-violet-500",
  rose: "ring-rose-500/40 border-rose-500",
};

const COLOR_LABELS = {
  indigo: "Indigo",
  cyan: "Cyan",
  emerald: "Emerald",
  amber: "Amber",
  violet: "Violet",
  rose: "Rose",
};

const sameStringSet = (a = [], b = []) => {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  return b.every((item) => setA.has(item));
};

const ToggleSwitch = ({ id, checked, disabled, onChange, label }) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onChange}
    className={`relative w-9.5 h-5 rounded-full shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 ${
      disabled ? "opacity-55 cursor-not-allowed" : "cursor-pointer"
    } ${checked ? "bg-indigo-600" : "bg-[var(--sv-border-strong)]"}`}
  >
    <span
      aria-hidden="true"
      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
        checked ? "translate-x-[18px]" : "translate-x-0"
      }`}
    />
  </button>
);

const RoleFormModal = ({
  open,
  mode = "create",
  initialRole = null,
  modules = [],
  allPermissionKeys = [],
  currentUser = null,
  onClose,
  onSaved,
}) => {
  const isEditing = mode === "edit" && Boolean(initialRole);
  const isSystem = Boolean(initialRole?.isSystem);
  const isAllocating = !isEditing;
  const actorIsSuper = Boolean(currentUser?.isSuperAdmin || currentUser?.roleType === ROLES.SUPER_ADMIN);
  const actorPermSet = useMemo(() => new Set(currentUser?.permissions || []), [currentUser]);

  const [name, setName] = useState(initialRole?.name || "");
  const [description, setDescription] = useState(initialRole?.description || "");
  const [color, setColor] = useState(initialRole?.color || "indigo");
  const [selectedPermissions, setSelectedPermissions] = useState(() =>
    mode === "duplicate" && initialRole
      ? (initialRole.permissions || []).filter((key) => !isSuperAdminOnlyPermission(key))
      : []
  );
  const [permSearch, setPermSearch] = useState("");
  const [permFilter, setPermFilter] = useState("all");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedPermissions), [selectedPermissions]);

  const isReservedKey = useCallback(
    (key) => {
      if (isSuperAdminOnlyPermission(key)) return true;
      for (const mod of modules) {
        const match = mod.permissions.find((p) => p.key === key);
        if (match) return Boolean(match.superAdminOnly);
      }
      return false;
    },
    [modules]
  );

  const canToggleKey = useCallback(
    (key) => {
      if (isReservedKey(key)) return false;
      if (actorIsSuper) return true;
      return actorPermSet.has(key);
    },
    [actorIsSuper, actorPermSet, isReservedKey]
  );

  const handleTogglePermission = (key) => {
    if (!canToggleKey(key)) return;
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return Array.from(next);
    });
  };

  const handleModuleBulk = (mod, enable) => {
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      for (const perm of mod.permissions) {
        if (!canToggleKey(perm.key)) continue;
        if (enable) next.add(perm.key);
        else next.delete(perm.key);
      }
      return Array.from(next);
    });
  };

  const handleGlobalBulk = (enable) => {
    if (enable) {
      setSelectedPermissions(allPermissionKeys.filter((key) => canToggleKey(key)));
    } else {
      setSelectedPermissions([]);
    }
  };

  const permQuery = permSearch.trim().toLowerCase();
  const visibleModules = useMemo(() => {
    if (!isAllocating) return [];
    return modules
      .map((mod) => ({
        ...mod,
        permissions: mod.permissions.filter((perm) => {
          const matchesQuery =
            !permQuery ||
            mod.label.toLowerCase().includes(permQuery) ||
            mod.description.toLowerCase().includes(permQuery) ||
            perm.label.toLowerCase().includes(permQuery) ||
            perm.action.toLowerCase().includes(permQuery) ||
            perm.key.toLowerCase().includes(permQuery);
          if (!matchesQuery) return false;
          const active = selectedSet.has(perm.key);
          if (permFilter === "selected") return active;
          if (permFilter === "unselected") return !active;
          return true;
        }),
      }))
      .filter((mod) => mod.permissions.length > 0);
  }, [isAllocating, modules, permQuery, permFilter, selectedSet]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length < 2) {
      setError("Enter a role name with at least 2 characters.");
      return;
    }
    if (trimmedName.length > 48) {
      setError("Role name must be 48 characters or fewer.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      if (isEditing) {
        const updated = await api.patch(`/roles/${initialRole.id}`, {
          name: isSystem ? initialRole.name : trimmedName,
          description: description.trim(),
          color,
        });
        toast.success(`Role "${updated.name}" updated.`);
        onSaved(updated, "edit");
      } else {
        const safePermissions = selectedPermissions.filter((key) => canToggleKey(key));
        const created = await api.post("/roles", {
          name: trimmedName,
          description: description.trim(),
          color,
          permissions: safePermissions,
        });
        toast.success(`Role "${created.name}" created with ${safePermissions.length} permission${safePermissions.length === 1 ? "" : "s"}.`);
        onSaved(created, "create");
      }
    } catch (err) {
      setError(err.message || "Could not save role.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={isAllocating ? "lg" : "sm"}
      title={
        isEditing
          ? "Edit role"
          : mode === "duplicate"
          ? "Duplicate role"
          : "Create custom role"
      }
      description={
        isEditing
          ? isSystem
            ? "The Super Admin system role keeps its name; you can update its description and color."
            : "Update this custom role's display name, summary, and accent color."
          : "Define the role details and allocate exact module permissions right away."
      }
      footer={
        <>
          {isAllocating && (
            <div className="mr-auto text-[12.5px] font-semibold text-[var(--sv-text-muted)] hidden sm:block tabular-nums">
              {selectedPermissions.length} of {allPermissionKeys.length} permissions selected
            </div>
          )}
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="role-form" loading={saving}>
            {isEditing ? "Save role" : "Create role"}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className={isAllocating ? "grid grid-cols-1 md:grid-cols-2 gap-4" : "space-y-4"}>
          <div>
            <Label htmlFor="role-name">Role name</Label>
            <Input
              id="role-name"
              type="text"
              value={name}
              disabled={isSystem}
              invalid={Boolean(error)}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Election Auditor, SMS Officer"
              maxLength={48}
            />
            {isSystem && (
              <p className="text-[12px] text-[var(--sv-text-muted)] mt-1">
                The Super Admin system role name is locked to preserve full system access.
              </p>
            )}
            <FieldError>{error}</FieldError>
          </div>

          <div>
            <Label htmlFor="role-description">Description</Label>
            <Textarea
              id="role-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe what this role is responsible for."
              rows={isAllocating ? 2 : 3}
              maxLength={280}
            />
          </div>
        </div>

        <div>
          <Label>Color indicator</Label>
          <div className="flex flex-wrap gap-2 mt-1.5">
            {ROLE_COLORS.map((key) => {
              const selected = color === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[10px] border text-[12.5px] font-semibold transition-all cursor-pointer ${
                    selected
                      ? `bg-[var(--sv-surface-subtle)] text-[var(--sv-text)] ring-2 ${COLOR_RING_CLASSES[key]}`
                      : "border-[var(--sv-border)] text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]"
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${COLOR_DOT_CLASSES[key]}`} />
                  {COLOR_LABELS[key] || key}
                </button>
              );
            })}
          </div>
        </div>

        {isAllocating && (
          <div className="space-y-3 pt-4 border-t border-[var(--sv-border)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[var(--sv-text)]">Allocate permissions</h3>
                <p className="text-[12px] text-[var(--sv-text-muted)]">
                  Starts with zero permissions enabled. Toggle only the actions this role should have.
                </p>
              </div>
              <span className="text-[12.5px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums sm:hidden">
                {selectedPermissions.length} / {allPermissionKeys.length} selected
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="search"
                  value={permSearch}
                  onChange={(e) => setPermSearch(e.target.value)}
                  placeholder="Filter permissions by module or action..."
                  className="pl-9"
                />
              </div>
              <div className="inline-flex rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-0.5 shrink-0">
                {[
                  { id: "all", label: "All" },
                  { id: "selected", label: `Selected (${selectedPermissions.length})` },
                  { id: "unselected", label: "Off" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPermFilter(opt.id)}
                    className={`px-2.5 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      permFilter === opt.id
                        ? "bg-[var(--sv-surface)] text-[var(--sv-text)] shadow-xs"
                        : "text-[var(--sv-text-muted)] hover:text-[var(--sv-text)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleGlobalBulk(true)}
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Grant all
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleGlobalBulk(false)}
                >
                  Clear
                </Button>
              </div>
            </div>

            <div className="max-h-[40vh] overflow-y-auto pr-1 space-y-3">
              {visibleModules.length === 0 ? (
                <p className="py-8 text-center text-[13.5px] text-[var(--sv-text-muted)]">
                  No permissions match your current filter.
                </p>
              ) : (
                visibleModules.map((mod) => {
                  const enabledCount = mod.permissions.filter((p) => selectedSet.has(p.key)).length;
                  const allEnabled = enabledCount === mod.permissions.length;
                  return (
                    <div
                      key={mod.id}
                      className="border border-[var(--sv-border)] rounded-[12px] overflow-hidden"
                    >
                      <div className="px-3.5 py-2.5 bg-[var(--sv-surface-subtle)] border-b border-[var(--sv-border)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[13px] font-bold text-[var(--sv-text)]">
                            {mod.label}
                          </span>
                          <span className="ml-2 text-[11.5px] text-[var(--sv-text-muted)] tabular-nums">
                            {enabledCount}/{mod.permissions.length} active
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleModuleBulk(mod, !allEnabled)}
                          className="text-[11.5px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                        >
                          {allEnabled ? "Clear" : "Select all"}
                        </button>
                      </div>
                      <div className="divide-y divide-[var(--sv-border)]">
                        {mod.permissions.map((perm) => {
                          const checked = selectedSet.has(perm.key);
                          const toggleAllowed = canToggleKey(perm.key);
                          const inputId = `create-role-perm-${perm.key}`;
                          return (
                            <div
                              key={perm.key}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                            >
                              <label
                                htmlFor={inputId}
                                className={`min-w-0 flex-1 ${toggleAllowed ? "cursor-pointer" : "cursor-default"}`}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[13.5px] font-semibold text-[var(--sv-text)]">
                                    {perm.label}
                                  </span>
                                  <span className="text-[11px] font-medium text-[var(--sv-text-muted)]">
                                    {perm.action}
                                  </span>
                                  {(perm.superAdminOnly || isSuperAdminOnlyPermission(perm.key)) && (
                                    <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15 border border-violet-200 dark:border-violet-500/30 px-1.5 py-0.5 rounded-md">
                                      <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                      Super Admin only
                                    </span>
                                  )}
                                </div>
                                <p className="text-[12px] text-[var(--sv-text-muted)] mt-0.5">
                                  {perm.description}
                                </p>
                              </label>
                              <ToggleSwitch
                                id={inputId}
                                checked={checked}
                                disabled={!toggleAllowed}
                                label={perm.label}
                                onChange={() => handleTogglePermission(perm.key)}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
};

const UserPermissionsModal = ({
  targetUser,
  roles,
  modules,
  allPermissionKeys,
  currentUser,
  canAssignRole,
  canGrantOverrides,
  onClose,
  onSaved,
}) => {
  const isSuperTarget = targetUser.role === ROLES.SUPER_ADMIN;
  const actorIsSuper = Boolean(currentUser?.isSuperAdmin || currentUser?.roleType === ROLES.SUPER_ADMIN);
  const actorPermSet = useMemo(() => new Set(currentUser?.permissions || []), [currentUser]);

  const [role, setRole] = useState(targetUser.role || ROLES.VIEWER);
  const [customSet, setCustomSet] = useState(() => new Set(targetUser.customPermissions || []));
  const [revokedSet, setRevokedSet] = useState(() => new Set(targetUser.revokedPermissions || []));
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [saving, setSaving] = useState(false);

  const selectedRoleRecord = useMemo(
    () => roles.find((r) => r.name === role) || null,
    [roles, role]
  );
  const rolePermSet = useMemo(
    () => new Set(selectedRoleRecord?.permissions || []),
    [selectedRoleRecord]
  );
  const targetLocked = role === ROLES.SUPER_ADMIN;

  const canModifyPermission = (permKey) => {
    if (!canGrantOverrides || targetLocked) return false;
    const isReserved =
      isSuperAdminOnlyPermission(permKey) ||
      modules.some((m) => m.permissions.some((p) => p.key === permKey && p.superAdminOnly));
    if (isReserved) return false;
    if (actorIsSuper) return true;
    return actorPermSet.has(permKey);
  };

  const getOverrideState = useCallback(
    (permKey) => {
      if (customSet.has(permKey)) return "allow";
      if (revokedSet.has(permKey)) return "deny";
      return "inherit";
    },
    [customSet, revokedSet]
  );

  const setOverrideState = (permKey, nextState) => {
    if (!canModifyPermission(permKey)) return;
    setCustomSet((prev) => {
      const next = new Set(prev);
      if (nextState === "allow") next.add(permKey);
      else next.delete(permKey);
      return next;
    });
    setRevokedSet((prev) => {
      const next = new Set(prev);
      if (nextState === "deny") next.add(permKey);
      else next.delete(permKey);
      return next;
    });
  };

  const effectiveSet = useMemo(() => {
    if (targetLocked) return new Set(allPermissionKeys);
    const out = new Set(rolePermSet);
    for (const p of customSet) out.add(p);
    for (const p of revokedSet) out.delete(p);
    return out;
  }, [targetLocked, allPermissionKeys, rolePermSet, customSet, revokedSet]);

  const query = search.trim().toLowerCase();
  const filteredModules = useMemo(() => {
    return modules
      .map((mod) => {
        const perms = mod.permissions.filter((perm) => {
          const matchesQuery =
            !query ||
            perm.label.toLowerCase().includes(query) ||
            perm.key.toLowerCase().includes(query) ||
            perm.action.toLowerCase().includes(query) ||
            mod.label.toLowerCase().includes(query);
          if (!matchesQuery) return false;

          const state = getOverrideState(perm.key);
          const isEffective = effectiveSet.has(perm.key);
          if (filterMode === "granted") return isEffective;
          if (filterMode === "revoked") return !isEffective;
          if (filterMode === "overrides") return state !== "inherit";
          return true;
        });
        return { ...mod, permissions: perms };
      })
      .filter((mod) => mod.permissions.length > 0);
  }, [modules, query, filterMode, effectiveSet, getOverrideState]);

  const assignableRoles = useMemo(() => {
    return roles.filter((r) => {
      if (r.name === ROLES.SUPER_ADMIN && !actorIsSuper) return false;
      if (actorIsSuper) return true;
      return (r.permissions || []).every((p) => actorPermSet.has(p));
    });
  }, [roles, actorIsSuper, actorPermSet]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = { role };
      if (!targetLocked) {
        payload.customPermissions = Array.from(customSet);
        payload.revokedPermissions = Array.from(revokedSet);
      } else {
        payload.customPermissions = [];
        payload.revokedPermissions = [];
      }
      const updated = await api.patch(`/admins/${targetUser.id}/permissions`, payload);
      toast.success(`Permissions updated for ${updated.name}.`);
      onSaved(updated);
    } catch (err) {
      toast.error(err.message || "Could not update user permissions.");
    } finally {
      setSaving(false);
    }
  };

  const handleResetOverrides = () => {
    setCustomSet(new Set());
    setRevokedSet(new Set());
  };

  const overrideCount = customSet.size + revokedSet.size;
  const cannotEditTarget = isSuperTarget && !actorIsSuper;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Manage access: ${targetUser.name}`}
      description={`@${targetUser.username} · ${effectiveSet.size} of ${allPermissionKeys.length} permissions active`}
      footer={
        <>
          <div className="mr-auto text-[12.5px] text-[var(--sv-text-muted)] hidden sm:block tabular-nums">
            {targetLocked
              ? "Full unrestricted access"
              : `${customSet.size} granted · ${revokedSet.size} revoked overrides`}
          </div>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          {!cannotEditTarget && (canGrantOverrides || canAssignRole) && (
            <Button onClick={handleSave} loading={saving}>
              Save access
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Role selector + quick reset */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[var(--sv-border)]">
          <div className="flex-1 min-w-0">
            <Label htmlFor="user-modal-role">Assigned role</Label>
            <Select
              id="user-modal-role"
              value={role}
              disabled={!canAssignRole || cannotEditTarget}
              onChange={(e) => setRole(e.target.value)}
            >
              {!assignableRoles.some((r) => r.name === role) && (
                <option value={role}>{role}</option>
              )}
              {assignableRoles.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name} ({r.isLocked ? "All" : (r.permissions || []).length} permissions)
                </option>
              ))}
            </Select>
          </div>
          {!targetLocked && canGrantOverrides && overrideCount > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleResetOverrides}
              className="shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset overrides
            </Button>
          )}
        </div>

        {targetLocked ? (
          <div className="p-4 rounded-[12px] bg-[var(--sv-surface-subtle)] border border-[var(--sv-border)] flex items-start gap-3">
            <Lock className="w-4.5 h-4.5 text-[var(--sv-accent-text)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-[13.5px]">
              <p className="font-semibold text-[var(--sv-text)]">Super Admin has full system access</p>
              <p className="text-[var(--sv-text-muted)] mt-0.5">
                Every permission across all modules is permanently enabled for this role. Change the assigned role above to customize individual permissions.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Search & filter row */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter permissions by module or action..."
                  className="pl-9"
                />
              </div>
              <div className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs shrink-0">
                {[
                  { id: "all", label: "All" },
                  { id: "granted", label: "Active" },
                  { id: "revoked", label: "Denied" },
                  { id: "overrides", label: `Custom (${overrideCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFilterMode(opt.id)}
                    className={`inline-flex items-center justify-center h-8 px-3 rounded-[9px] text-[12.5px] font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
                      filterMode === opt.id
                        ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                        : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Module permissions list */}
            <div className="max-h-[46vh] overflow-y-auto pr-1 space-y-3">
              {filteredModules.length === 0 ? (
                <p className="py-8 text-center text-[13.5px] text-[var(--sv-text-muted)]">
                  No permissions match your current filter.
                </p>
              ) : (
                filteredModules.map((mod) => (
                  <div
                    key={mod.id}
                    className="border border-[var(--sv-border)] rounded-[12px] overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 bg-[var(--sv-surface-subtle)] border-b border-[var(--sv-border)] flex items-center justify-between">
                      <span className="text-[13px] font-bold text-[var(--sv-text)]">{mod.label}</span>
                      <span className="text-[11.5px] text-[var(--sv-text-muted)] tabular-nums">
                        {mod.permissions.filter((p) => effectiveSet.has(p.key)).length}/{mod.permissions.length} active
                      </span>
                    </div>
                    <div className="divide-y divide-[var(--sv-border)]">
                      {mod.permissions.map((perm) => {
                        const state = getOverrideState(perm.key);
                        const inherited = rolePermSet.has(perm.key);
                        const editable = canModifyPermission(perm.key);
                        return (
                          <div
                            key={perm.key}
                            className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[13.5px] font-semibold text-[var(--sv-text)]">
                                  {perm.label}
                                </span>
                                <span className="text-[11px] font-medium text-[var(--sv-text-muted)]">
                                  {perm.action}
                                </span>
                                {(perm.superAdminOnly || isSuperAdminOnlyPermission(perm.key)) && (
                                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15 border border-violet-200 dark:border-violet-500/30 px-1.5 py-0.5 rounded-md">
                                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                    Super Admin only
                                  </span>
                                )}
                                {state === "allow" && (
                                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                    + Granted
                                  </span>
                                )}
                                {state === "deny" && (
                                  <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                    - Revoked
                                  </span>
                                )}
                              </div>
                              <p className="text-[12px] text-[var(--sv-text-muted)] mt-0.5">
                                {perm.description}
                              </p>
                            </div>

                            <div
                              className="inline-flex rounded-[9px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-0.5 shrink-0 self-start sm:self-center"
                              role="group"
                              aria-label={`${perm.label} override`}
                            >
                              {[
                                { id: "deny", label: "Deny", activeClass: "bg-rose-600 text-white" },
                                {
                                  id: "inherit",
                                  label: inherited ? "Role: On" : "Role: Off",
                                  activeClass: "bg-[var(--sv-surface)] text-[var(--sv-text)] shadow-xs",
                                },
                                { id: "allow", label: "Allow", activeClass: "bg-emerald-600 text-white" },
                              ].map((opt) => {
                                const isActive = state === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    disabled={!editable}
                                    onClick={() => setOverrideState(perm.key, opt.id)}
                                    className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                                      !editable ? "opacity-55 cursor-not-allowed" : "cursor-pointer"
                                    } ${
                                      isActive
                                        ? opt.activeClass
                                        : "text-[var(--sv-text-muted)] hover:text-[var(--sv-text)]"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

const RoleAccessModal = ({
  role,
  modules,
  allPermissionKeys,
  currentUser,
  canManageRoles,
  onClose,
  onSaved,
}) => {
  const actorIsSuper = Boolean(currentUser?.isSuperAdmin || currentUser?.roleType === ROLES.SUPER_ADMIN);
  const actorPermSet = useMemo(() => new Set(currentUser?.permissions || []), [currentUser]);
  const isLocked = Boolean(role.isLocked);
  const canEdit = Boolean(canManageRoles && !isLocked);

  const [draftPermissions, setDraftPermissions] = useState(() => role.permissions || []);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [saving, setSaving] = useState(false);

  const draftSet = useMemo(() => new Set(draftPermissions), [draftPermissions]);
  const isDirty = useMemo(() => {
    if (isLocked) return false;
    return !sameStringSet(draftPermissions, role.permissions || []);
  }, [isLocked, draftPermissions, role.permissions]);

  const canTogglePermissionKey = (key) => {
    if (!canEdit) return false;
    const isReserved =
      isSuperAdminOnlyPermission(key) ||
      modules.some((m) => m.permissions.some((p) => p.key === key && p.superAdminOnly));
    if (isReserved) return false;
    if (actorIsSuper) return true;
    const originallyGranted = (role.permissions || []).includes(key);
    return originallyGranted || actorPermSet.has(key);
  };

  const handleTogglePermission = (key) => {
    if (!canTogglePermissionKey(key)) return;
    setDraftPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return Array.from(next);
    });
  };

  const handleModuleBulk = (mod, enable) => {
    if (!canEdit) return;
    setDraftPermissions((prev) => {
      const next = new Set(prev);
      for (const perm of mod.permissions) {
        if (!canTogglePermissionKey(perm.key)) continue;
        if (enable) next.add(perm.key);
        else next.delete(perm.key);
      }
      return Array.from(next);
    });
  };

  const handleGlobalBulk = (enable) => {
    if (!canEdit) return;
    if (enable) {
      const next = new Set(draftPermissions);
      for (const key of allPermissionKeys) {
        if (canTogglePermissionKey(key)) next.add(key);
      }
      setDraftPermissions(Array.from(next));
    } else {
      setDraftPermissions((prev) => prev.filter((k) => !canTogglePermissionKey(k)));
    }
  };

  const handleSave = async () => {
    if (!canEdit || !isDirty) return;
    setSaving(true);
    try {
      const updated = await api.patch(`/roles/${role.id}`, {
        permissions: draftPermissions,
      });
      toast.success(`Saved permissions for "${updated.name}".`);
      onSaved(updated);
    } catch (err) {
      toast.error(err.message || "Could not save permissions.");
    } finally {
      setSaving(false);
    }
  };

  const query = search.trim().toLowerCase();
  const visibleModules = useMemo(() => {
    return modules
      .map((mod) => ({
        ...mod,
        permissions: mod.permissions.filter((perm) => {
          const matchesQuery =
            !query ||
            mod.label.toLowerCase().includes(query) ||
            mod.description.toLowerCase().includes(query) ||
            perm.label.toLowerCase().includes(query) ||
            perm.action.toLowerCase().includes(query) ||
            perm.key.toLowerCase().includes(query);
          if (!matchesQuery) return false;
          const active = isLocked || draftSet.has(perm.key);
          if (filterMode === "active") return active;
          if (filterMode === "inactive") return !active;
          return true;
        }),
      }))
      .filter((mod) => mod.permissions.length > 0);
  }, [modules, query, filterMode, isLocked, draftSet]);

  const activeCount = isLocked ? allPermissionKeys.length : draftSet.size;
  const dotClass = COLOR_DOT_CLASSES[role.color] || COLOR_DOT_CLASSES.indigo;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2.5">
          <span className={`w-3 h-3 rounded-full shrink-0 ${dotClass}`} />
          <span>Manage access: {role.name}</span>
        </span>
      }
      description={`${activeCount} of ${allPermissionKeys.length} permissions active · Assigned to ${role.userCount || 0} ${role.userCount === 1 ? "user" : "users"}`}
      footer={
        <>
          <div className="mr-auto text-[12.5px] text-[var(--sv-text-muted)] hidden sm:block tabular-nums">
            {isLocked
              ? "Full unrestricted access"
              : isDirty
              ? "Unsaved permission changes"
              : `${role.isSystem ? "System role" : "Custom role"}`}
          </div>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {isLocked || !canEdit ? "Close" : "Cancel"}
          </Button>
          {canEdit && (
            <Button onClick={handleSave} loading={saving} disabled={!isDirty}>
              Save access
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {role.description && (
          <p className="text-[13px] text-[var(--sv-text-muted)] -mt-1">{role.description}</p>
        )}

        {isLocked && (
          <div className="p-3.5 rounded-[12px] bg-[var(--sv-surface-subtle)] border border-[var(--sv-border)] flex items-start gap-3">
            <Lock className="w-4.5 h-4.5 text-[var(--sv-accent-text)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-[13px]">
              <p className="font-semibold text-[var(--sv-text)]">Super Admin is locked</p>
              <p className="text-[var(--sv-text-muted)] mt-0.5">
                Every permission across all modules stays permanently enabled for this role to prevent accidental lockout.
              </p>
            </div>
          </div>
        )}

        {/* Search, filter & bulk actions */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pb-1">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter permissions by module or action..."
              className="pl-9"
            />
          </div>
          <div className="inline-flex rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] p-0.5 shrink-0">
            {[
              { id: "all", label: "All" },
              { id: "active", label: "Active" },
              { id: "inactive", label: "Off" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`px-2.5 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  filterMode === opt.id
                    ? "bg-[var(--sv-surface)] text-[var(--sv-text)] shadow-xs"
                    : "text-[var(--sv-text-muted)] hover:text-[var(--sv-text)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {canEdit && (
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="secondary" size="sm" onClick={() => handleGlobalBulk(true)}>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                Grant all
              </Button>
              <Button variant="ghost" size="sm" onClick={() => handleGlobalBulk(false)}>
                Clear
              </Button>
            </div>
          )}
        </div>

        {/* Module list */}
        <div className="max-h-[48vh] overflow-y-auto pr-1 space-y-3">
          {visibleModules.length === 0 ? (
            <p className="py-8 text-center text-[13.5px] text-[var(--sv-text-muted)]">
              No permissions match your current filter.
            </p>
          ) : (
            visibleModules.map((mod) => {
              const enabledCount = isLocked
                ? mod.permissions.length
                : mod.permissions.filter((p) => draftSet.has(p.key)).length;
              const allEnabled = enabledCount === mod.permissions.length;
              return (
                <div
                  key={mod.id}
                  className="border border-[var(--sv-border)] rounded-[12px] overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 bg-[var(--sv-surface-subtle)] border-b border-[var(--sv-border)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[13px] font-bold text-[var(--sv-text)]">{mod.label}</span>
                      <span className="ml-2 text-[11.5px] text-[var(--sv-text-muted)] tabular-nums">
                        {enabledCount}/{mod.permissions.length} active
                      </span>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleModuleBulk(mod, !allEnabled)}
                        className="text-[11.5px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                      >
                        {allEnabled ? "Clear" : "Select all"}
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--sv-border)]">
                    {mod.permissions.map((perm) => {
                      const checked = isLocked || draftSet.has(perm.key);
                      const toggleAllowed = canTogglePermissionKey(perm.key);
                      const inputId = `role-modal-perm-${role.id}-${perm.key}`;
                      return (
                        <div
                          key={perm.key}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <label
                            htmlFor={inputId}
                            className={`min-w-0 flex-1 ${toggleAllowed ? "cursor-pointer" : "cursor-default"}`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13.5px] font-semibold text-[var(--sv-text)]">
                                {perm.label}
                              </span>
                              <span className="text-[11px] font-medium text-[var(--sv-text-muted)]">
                                {perm.action}
                              </span>
                              {(perm.superAdminOnly || isSuperAdminOnlyPermission(perm.key)) && (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15 border border-violet-200 dark:border-violet-500/30 px-1.5 py-0.5 rounded-md">
                                  <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                  Super Admin only
                                </span>
                              )}
                            </div>
                            <p className="text-[12px] text-[var(--sv-text-muted)] mt-0.5">
                              {perm.description}
                            </p>
                          </label>
                          <ToggleSwitch
                            id={inputId}
                            checked={checked}
                            disabled={!toggleAllowed}
                            label={perm.label}
                            onChange={() => handleTogglePermission(perm.key)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
};

const RolesPermissions = ({ user, onRefreshUser }) => {
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState("roles");
  const [loading, setLoading] = useState(true);
  const [modules, setModules] = useState(FALLBACK_MODULES);
  const [allPermissionKeys, setAllPermissionKeys] = useState(FALLBACK_KEYS);
  const [roles, setRoles] = useState([]);
  const [admins, setAdmins] = useState([]);

  const [roleSearch, setRoleSearch] = useState("");
  const [roleTypeFilter, setRoleTypeFilter] = useState("all");
  const [managingRole, setManagingRole] = useState(null);

  const [roleModal, setRoleModal] = useState(null); // { mode: 'create'|'edit'|'duplicate', role }
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [editingUser, setEditingUser] = useState(null);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState(null);

  const canManageRoles = hasPermission(user, "roles:manage");
  const canGrantOverrides = hasPermission(user, "roles:grant");
  const canAssignRole = hasPermission(user, "admins:assign_role");
  const actorIsSuper = Boolean(user?.isSuperAdmin || user?.roleType === ROLES.SUPER_ADMIN);
  const actorPermSet = useMemo(() => new Set(user?.permissions || []), [user]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [catalogRes, rolesRes, adminsRes] = await Promise.all([
        api.get("/roles/catalog"),
        api.get("/roles"),
        api.get("/admins"),
      ]);
      if (Array.isArray(catalogRes?.modules) && catalogRes.modules.length > 0) {
        setModules(catalogRes.modules);
      }
      if (Array.isArray(catalogRes?.allPermissions) && catalogRes.allPermissions.length > 0) {
        setAllPermissionKeys(catalogRes.allPermissions);
      }
      setRoles(Array.isArray(rolesRes) ? rolesRes : []);
      setAdmins(Array.isArray(adminsRes) ? adminsRes : []);
    } catch (err) {
      toast.error(err.message || "Failed to load roles and permissions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRolePermissionsSaved = async (updated) => {
    setManagingRole(null);
    setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    const freshAdmins = await api.get("/admins");
    setAdmins(Array.isArray(freshAdmins) ? freshAdmins : []);
    if (user?.roleType === updated.name) {
      onRefreshUser?.();
    }
  };

  const handleRoleSaved = async (savedRole, mode) => {
    setRoleModal(null);
    if (mode === "edit") {
      setRoles((prev) => prev.map((r) => (r.id === savedRole.id ? savedRole : r)));
      const freshAdmins = await api.get("/admins");
      setAdmins(Array.isArray(freshAdmins) ? freshAdmins : []);
    } else {
      setRoles((prev) => [...prev, savedRole]);
    }
    onRefreshUser?.();
  };

  const handleDeleteRole = async (role) => {
    if (!role || role.isSystem || role.isLocked) return;
    const ok = await confirm({
      title: `Delete "${role.name}"?`,
      message: "This custom role will be permanently removed.",
      confirmText: "Delete role",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      await api.delete(`/roles/${role.id}`);
      setRoles((prev) => prev.filter((r) => r.id !== role.id));
      if (managingRole?.id === role.id) setManagingRole(null);
      toast.success(`Role "${role.name}" deleted.`);
    } catch (err) {
      toast.error(err.message || "Could not delete role.");
    }
  };

  const handleInlineRoleChange = async (targetAdmin, nextRole) => {
    if (!nextRole || nextRole === targetAdmin.role) return;
    setUpdatingRoleUserId(targetAdmin.id);
    try {
      const updated = await api.patch(`/admins/${targetAdmin.id}/permissions`, {
        role: nextRole,
      });
      setAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      const freshRoles = await api.get("/roles");
      setRoles(Array.isArray(freshRoles) ? freshRoles : []);
      if (user?.id && user.id === updated.id) {
        onRefreshUser?.();
      }
      toast.success(`${updated.name} reassigned to ${updated.role}.`);
    } catch (err) {
      toast.error(err.message || "Could not change user role.");
    } finally {
      setUpdatingRoleUserId(null);
    }
  };

  const handleUserOverridesSaved = async (updatedAdmin) => {
    setEditingUser(null);
    setAdmins((prev) => prev.map((a) => (a.id === updatedAdmin.id ? updatedAdmin : a)));
    const freshRoles = await api.get("/roles");
    setRoles(Array.isArray(freshRoles) ? freshRoles : []);
    if (user?.id && user.id === updatedAdmin.id) {
      onRefreshUser?.();
    }
  };

  const roleQuery = roleSearch.trim().toLowerCase();
  const filteredRoles = useMemo(() => {
    return roles.filter((r) => {
      const matchesType =
        roleTypeFilter === "all" ||
        (roleTypeFilter === "system" ? r.isSystem : !r.isSystem);
      const matchesText =
        !roleQuery ||
        (r.name || "").toLowerCase().includes(roleQuery) ||
        (r.description || "").toLowerCase().includes(roleQuery);
      return matchesType && matchesText;
    });
  }, [roles, roleTypeFilter, roleQuery]);

  const userQuery = userSearch.trim().toLowerCase();
  const filteredAdmins = useMemo(() => {
    return admins.filter((a) => {
      const matchesRole = userRoleFilter === "all" || a.role === userRoleFilter;
      const matchesText =
        !userQuery ||
        (a.name || "").toLowerCase().includes(userQuery) ||
        (a.username || "").toLowerCase().includes(userQuery) ||
        (a.role || "").toLowerCase().includes(userQuery);
      return matchesRole && matchesText;
    });
  }, [admins, userRoleFilter, userQuery]);

  const customRolesCount = useMemo(() => roles.filter((r) => !r.isSystem).length, [roles]);

  const assignableRoleNames = useMemo(() => {
    return roles
      .filter((r) => {
        if (r.name === ROLES.SUPER_ADMIN && !actorIsSuper) return false;
        if (actorIsSuper) return true;
        return (r.permissions || []).every((p) => actorPermSet.has(p));
      })
      .map((r) => r.name);
  }, [roles, actorIsSuper, actorPermSet]);

  return (
    <div className="space-y-5 text-left">
      {/* Executive KPI summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total roles"
          value={loading ? "—" : roles.length}
          tone="indigo"
          icon={ShieldCheck}
          hint="System & custom roles"
        />
        <StatCard
          label="Custom roles"
          value={loading ? "—" : customRolesCount}
          tone="orange"
          icon={Shield}
          hint="Tailored access profiles"
        />
        <StatCard
          label="Console users"
          value={loading ? "—" : admins.length}
          tone="cyan"
          icon={Users}
          hint="Assigned administrators"
        />
        <StatCard
          label="Permissions"
          value={loading ? "—" : allPermissionKeys.length}
          tone="success"
          icon={KeyRound}
          hint="Granular access controls"
        />
      </div>

      {/* Unified tabs & primary action toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab("roles")}
            className={`inline-flex items-center gap-2 h-8.5 px-4 rounded-[9px] text-[13px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
              activeTab === "roles"
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
            }`}
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            Roles
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`inline-flex items-center gap-2 h-8.5 px-4 rounded-[9px] text-[13px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
              activeTab === "users"
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]"
            }`}
          >
            <UserCog className="w-4 h-4" aria-hidden="true" />
            Users
          </button>
        </div>

        {canManageRoles && (
          <Button size="sm" onClick={() => setRoleModal({ mode: "create", role: null })}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            New role
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-[320px] w-full rounded-[16px]" />
      ) : activeTab === "roles" ? (
        /* Tab 1: Roles table (click a role or Manage access to inspect/edit permissions) */
        <Card className="overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                placeholder="Search roles by name or description..."
                className="pl-9"
              />
            </div>
            <Select
              value={roleTypeFilter}
              onChange={(e) => setRoleTypeFilter(e.target.value)}
              className="sm:w-48"
              aria-label="Filter by role type"
            >
              <option value="all">All types ({roles.length})</option>
              <option value="system">System ({roles.filter((r) => r.isSystem).length})</option>
              <option value="custom">Custom ({customRolesCount})</option>
            </Select>
          </div>

          {filteredRoles.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={ShieldCheck}
                title="No matching roles"
                description="Try adjusting your search or create a new custom role."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--sv-border)] bg-[var(--sv-surface-subtle)]/70 text-[12px] font-bold text-[var(--sv-text-muted)]">
                    <th className="py-3 px-4 sm:px-5">Role</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Active access</th>
                    <th className="py-3 px-4">Users</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sv-border)]">
                  {filteredRoles.map((role) => {
                    const dotClass = COLOR_DOT_CLASSES[role.color] || COLOR_DOT_CLASSES.indigo;
                    const permCount = role.isLocked
                      ? allPermissionKeys.length
                      : (role.permissions || []).length;
                    return (
                      <tr
                        key={role.id}
                        onClick={() => setManagingRole(role)}
                        className="hover:bg-[var(--sv-surface-subtle)]/50 transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-4 sm:px-5 max-w-[360px]">
                          <div className="flex items-start gap-3 min-w-0">
                            <span
                              className={`w-3 h-3 rounded-full shrink-0 mt-1.5 ${dotClass}`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                                  {role.name}
                                </span>
                                {role.isLocked && (
                                  <Lock
                                    className="w-3.5 h-3.5 text-[var(--sv-text-muted)] shrink-0"
                                    aria-label="Locked full access"
                                  />
                                )}
                              </div>
                              <p className="text-[12.5px] text-[var(--sv-text-muted)] truncate mt-0.5">
                                {role.description || "Custom role tailored to specific election responsibilities."}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <Badge tone={getRoleTone(role.name, role.color)}>
                            {role.isSystem ? "System" : "Custom"}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 text-[13.5px] font-semibold text-[var(--sv-text)] tabular-nums whitespace-nowrap">
                          {permCount} / {allPermissionKeys.length}
                        </td>
                        <td className="py-3.5 px-4 text-[13.5px] text-[var(--sv-text-secondary)] tabular-nums whitespace-nowrap">
                          {role.userCount || 0} {role.userCount === 1 ? "user" : "users"}
                        </td>
                        <td
                          className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setManagingRole(role)}
                            >
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                              Manage access
                            </Button>
                            {canManageRoles && (
                              <>
                                {!role.isLocked && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Edit role details"
                                    aria-label={`Edit ${role.name}`}
                                    onClick={() => setRoleModal({ mode: "edit", role })}
                                  >
                                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Duplicate role"
                                  aria-label={`Duplicate ${role.name}`}
                                  onClick={() =>
                                    setRoleModal({
                                      mode: "duplicate",
                                      role: {
                                        ...role,
                                        name: `${role.name} Copy`,
                                      },
                                    })
                                  }
                                >
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                </Button>
                                {!role.isSystem && !role.isLocked && (
                                  <Button
                                    variant="dangerGhost"
                                    size="icon"
                                    className="h-8 w-8"
                                    disabled={(role.userCount || 0) > 0}
                                    title={
                                      (role.userCount || 0) > 0
                                        ? "Reassign all users before deleting this role"
                                        : "Delete role"
                                    }
                                    aria-label={`Delete ${role.name}`}
                                    onClick={() => handleDeleteRole(role)}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        /* Tab 2: Users & Overrides */
        <Card className="overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[var(--sv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by name or username..."
                className="pl-9"
              />
            </div>
            <Select
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
              className="sm:w-52"
              aria-label="Filter by role"
            >
              <option value="all">All roles ({admins.length})</option>
              {roles.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name} ({r.userCount || 0})
                </option>
              ))}
            </Select>
          </div>

          {filteredAdmins.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={Users}
                title="No matching users"
                description="Try adjusting your search or role filter."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--sv-border)] bg-[var(--sv-surface-subtle)]/70 text-[12px] font-bold text-[var(--sv-text-muted)]">
                    <th className="py-3 px-4 sm:px-5">User</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Active access</th>
                    <th className="py-3 px-4">Overrides</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sv-border)]">
                  {filteredAdmins.map((admin, idx) => {
                    const palette = getAccentPalette(idx);
                    const grants = admin.customPermissions?.length || 0;
                    const revokes = admin.revokedPermissions?.length || 0;
                    const isSuperRow = admin.role === ROLES.SUPER_ADMIN;
                    const effectiveCount = isSuperRow
                      ? allPermissionKeys.length
                      : admin.permissions?.length || 0;
                    const rowRoleDisabled =
                      !canAssignRole ||
                      (isSuperRow && !actorIsSuper) ||
                      updatingRoleUserId === admin.id;
                    return (
                      <tr
                        key={admin.id}
                        className="hover:bg-[var(--sv-surface-subtle)]/40 transition-colors"
                      >
                        <td className="py-3.5 px-4 sm:px-5">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-9 h-9 rounded-[11px] bg-gradient-to-br ${palette.avatar} text-white flex items-center justify-center text-[12.5px] font-bold shrink-0`}
                            >
                              {(admin.name || "?").charAt(0).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="text-[14px] font-bold text-[var(--sv-text)] truncate">
                                {admin.name}
                              </p>
                              <p className="text-[12px] font-mono text-[var(--sv-text-muted)] truncate">
                                @{admin.username}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {rowRoleDisabled ? (
                            <Badge tone={getRoleTone(admin.role, admin.roleColor)}>
                              {admin.role}
                            </Badge>
                          ) : (
                            <Select
                              value={admin.role}
                              onChange={(e) => handleInlineRoleChange(admin, e.target.value)}
                              className="h-9 min-w-[155px] text-[13px]"
                              aria-label={`Role for ${admin.name}`}
                            >
                              {!assignableRoleNames.includes(admin.role) && (
                                <option value={admin.role}>{admin.role}</option>
                              )}
                              {assignableRoleNames.map((roleName) => (
                                <option key={roleName} value={roleName}>
                                  {roleName}
                                </option>
                              ))}
                            </Select>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-[13.5px] font-semibold text-[var(--sv-text)] tabular-nums whitespace-nowrap">
                          {effectiveCount} / {allPermissionKeys.length}
                        </td>
                        <td className="py-3.5 px-4 text-[12.5px] tabular-nums whitespace-nowrap">
                          {isSuperRow ? (
                            <span className="text-[var(--sv-text-muted)]">Locked full</span>
                          ) : grants === 0 && revokes === 0 ? (
                            <span className="text-[var(--sv-text-muted)]">Inherited</span>
                          ) : (
                            <span className="inline-flex items-center gap-2 font-semibold">
                              {grants > 0 && (
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  +{grants} granted
                                </span>
                              )}
                              {revokes > 0 && (
                                <span className="text-rose-600 dark:text-rose-400">
                                  -{revokes} revoked
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setEditingUser(admin)}
                          >
                            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                            Manage access
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {roleModal && (
        <RoleFormModal
          open
          mode={roleModal.mode}
          initialRole={roleModal.role}
          modules={modules}
          allPermissionKeys={allPermissionKeys}
          currentUser={user}
          onClose={() => setRoleModal(null)}
          onSaved={handleRoleSaved}
        />
      )}

      {managingRole && (
        <RoleAccessModal
          role={managingRole}
          modules={modules}
          allPermissionKeys={allPermissionKeys}
          currentUser={user}
          canManageRoles={canManageRoles}
          onClose={() => setManagingRole(null)}
          onSaved={handleRolePermissionsSaved}
        />
      )}

      {editingUser && (
        <UserPermissionsModal
          targetUser={editingUser}
          roles={roles}
          modules={modules}
          allPermissionKeys={allPermissionKeys}
          currentUser={user}
          canAssignRole={canAssignRole}
          canGrantOverrides={canGrantOverrides}
          onClose={() => setEditingUser(null)}
          onSaved={handleUserOverridesSaved}
        />
      )}
    </div>
  );
};

export default RolesPermissions;
