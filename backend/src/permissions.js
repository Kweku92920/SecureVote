export const ROLES = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  VIEWER: "Viewer",
};

export const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: [
    "dashboard:view",
    "results:view",
    "elections:manage",
    "elections:delete",
    "candidates:manage",
    "candidates:delete",
    "voters:manage",
    "voters:delete",
    "cards:view",
    "audit:view",
    "settings:manage",
    "admins:manage",
    "sms:broadcast",
    "danger:reset",
    "danger:purge",
  ],
  [ROLES.ADMIN]: [
    "dashboard:view",
    "results:view",
    "elections:manage",
    "candidates:manage",
    "voters:manage",
    "cards:view",
  ],
  [ROLES.VIEWER]: [
    "results:view",
  ],
};

export const VALID_ROLES = Object.values(ROLES);

export const normalizeRole = (role) => {
  const value = String(role || "").trim();
  if (value === ROLES.SUPER_ADMIN || value === ROLES.ADMIN || value === ROLES.VIEWER) {
    return value;
  }
  return ROLES.VIEWER;
};

export const hasPermission = (role, permission) => {
  const normalized = normalizeRole(role);
  const perms = ROLE_PERMISSIONS[normalized] || [];
  return perms.includes(permission);
};
