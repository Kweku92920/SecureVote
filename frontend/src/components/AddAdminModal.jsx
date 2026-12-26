import React, { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "react-toastify";
import { api } from "../lib/api";
import { ROLES, hasPermission } from "../lib/permissions";
import { Button, FieldError, Input, Label, Modal, Select } from "./ui";

const FALLBACK_ROLES = [
  { id: "admin", name: ROLES.ADMIN, description: "Elections, candidates, voters & results" },
  { id: "super", name: ROLES.SUPER_ADMIN, description: "Full system control, deletions, logs & settings" },
  { id: "viewer", name: ROLES.VIEWER, description: "Live results & broadcast read-only" },
];

const AddAdminModal = ({ onClose, onCreated, initialAdmin = null, onUpdated, currentUser = null }) => {
  const isEditing = Boolean(initialAdmin);
  const actorIsSuper = Boolean(currentUser?.isSuperAdmin || currentUser?.roleType === ROLES.SUPER_ADMIN);
  const canChangeRole = !isEditing || actorIsSuper || hasPermission(currentUser, "admins:assign_role");
  const [availableRoles, setAvailableRoles] = useState(FALLBACK_ROLES);
  const [name, setName] = useState(initialAdmin?.name || "");
  const [username, setUsername] = useState(initialAdmin?.username || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState(initialAdmin?.role || ROLES.ADMIN);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get("/roles")
      .then((list) => {
        if (active && Array.isArray(list) && list.length > 0) {
          setAvailableRoles(list);
        }
      })
      .catch(() => {
        // Keep fallback role list if request fails.
      });
    return () => {
      active = false;
    };
  }, []);

  const selectableRoles = useMemo(() => {
    const actorPermSet = new Set(currentUser?.permissions || []);
    return availableRoles.filter((r) => {
      if (r.name === ROLES.SUPER_ADMIN && !actorIsSuper) return false;
      if (actorIsSuper) return true;
      if (!Array.isArray(r.permissions)) return r.name !== ROLES.SUPER_ADMIN;
      return r.permissions.every((p) => actorPermSet.has(p));
    });
  }, [availableRoles, actorIsSuper, currentUser]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!name.trim()) nextErrors.name = "Full name is required.";
    if (!username.trim()) nextErrors.username = "Username is required.";
    if (!isEditing) {
      if (!password.trim() || password.length < 8) {
        nextErrors.password = "Password must be at least 8 characters.";
      }
    } else if (password.trim() && password.trim().length < 8) {
      nextErrors.password = "Password must be at least 8 characters.";
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      if (isEditing) {
        const payload = {
          name: name.trim(),
          username: username.trim(),
          role,
        };
        if (password.trim()) payload.password = password.trim();
        const admin = await api.patch(`/admins/${initialAdmin.id}`, payload);
        toast.success(`${admin.name} updated.`);
        onUpdated?.(admin);
      } else {
        const admin = await api.post("/admins", {
          name: name.trim(),
          username: username.trim(),
          password,
          role,
        });
        toast.success(`${admin.name} added as ${admin.role}.`);
        onCreated?.(admin);
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={isEditing ? "Edit administrator" : "Add administrator"}
      description={
        isEditing
          ? "Update account details, role permissions, or reset password."
          : "Grant console access with role-scoped permissions."
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="add-admin-form" loading={submitting}>
            {isEditing ? "Save changes" : "Add administrator"}
          </Button>
        </>
      }
    >
      <form id="add-admin-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="admin-full-name">Full name</Label>
          <Input
            id="admin-full-name"
            type="text"
            value={name}
            invalid={Boolean(errors.name)}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter full name"
          />
          <FieldError>{errors.name}</FieldError>
        </div>

        <div>
          <Label htmlFor="admin-username">Username</Label>
          <Input
            id="admin-username"
            type="text"
            value={username}
            invalid={Boolean(errors.username)}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter username"
            autoComplete="off"
          />
          <FieldError>{errors.username}</FieldError>
        </div>

        <div>
          <Label htmlFor="admin-password">
            {isEditing ? "New password (optional)" : "Password"}
          </Label>
          <div className="relative">
            <Input
              id="admin-password"
              type={showPassword ? "text" : "password"}
              value={password}
              invalid={Boolean(errors.password)}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isEditing ? "Leave blank to keep current password" : "Minimum 8 characters"}
              className="pr-10"
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] transition-colors"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <FieldError>{errors.password}</FieldError>
        </div>

        <div>
          <Label htmlFor="admin-role">Role</Label>
          <Select
            id="admin-role"
            value={role}
            disabled={!canChangeRole}
            onChange={(e) => setRole(e.target.value)}
          >
            {!selectableRoles.some((r) => r.name === role) && (
              <option value={role}>{role}</option>
            )}
            {selectableRoles.map((r) => (
              <option key={r.id || r.name} value={r.name}>
                {r.name}{r.description ? ` — ${r.description}` : ""}
              </option>
            ))}
          </Select>
        </div>
      </form>
    </Modal>
  );
};

export default AddAdminModal;
