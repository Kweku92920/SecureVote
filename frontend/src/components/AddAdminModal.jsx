import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "react-toastify";
import { api } from "../lib/api";
import { Button, FieldError, Input, Label, Modal, Select } from "./ui";

const AddAdminModal = ({ onClose, onCreated, initialAdmin = null, onUpdated, currentUser = null }) => {
  const isEditing = Boolean(initialAdmin);
  const canAssignSuperAdmin = currentUser?.roleType === "Super Admin";
  const [name, setName] = useState(initialAdmin?.name || "");
  const [username, setUsername] = useState(initialAdmin?.username || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState(initialAdmin?.role || "Admin");
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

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
          <Select id="admin-role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="Admin">Admin — Elections, candidates, voters &amp; results (no delete/settings)</option>
            {canAssignSuperAdmin && (
              <option value="Super Admin">Super Admin — Full system control, deletions, logs &amp; settings</option>
            )}
            <option value="Viewer">Viewer — Live results &amp; broadcast read-only</option>
          </Select>
        </div>
      </form>
    </Modal>
  );
};

export default AddAdminModal;
