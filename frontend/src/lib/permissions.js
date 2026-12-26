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

export const hasPermission = (roleType, permission) => {
  const perms = ROLE_PERMISSIONS[roleType] || [];
  return perms.includes(permission);
};

export const getRoleHomePath = (roleType) =>
  roleType === ROLES.VIEWER ? "/admin/results" : "/admin";

export const getRoleTone = (roleType) => {
  if (roleType === ROLES.SUPER_ADMIN) return "accent";
  if (roleType === ROLES.ADMIN) return "info";
  return "neutral";
};
