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

export const PERMISSION_MATRIX = [
  { label: "Command Center & Overview", superAdmin: true, admin: true, viewer: false },
  { label: "Live Results & Broadcast Mode", superAdmin: true, admin: true, viewer: true },
  { label: "Create, edit & control elections", superAdmin: true, admin: true, viewer: false },
  { label: "Add, edit & import candidates", superAdmin: true, admin: true, viewer: false },
  { label: "Add, edit, import voters & voter cards", superAdmin: true, admin: true, viewer: false },
  { label: "Permanently delete elections, candidates & voters", superAdmin: true, admin: false, viewer: false },
  { label: "View Audit Logs & login history", superAdmin: true, admin: false, viewer: false },
  { label: "System Settings & administrator accounts", superAdmin: true, admin: false, viewer: false },
  { label: "Reset all elections & purge logs", superAdmin: true, admin: false, viewer: false },
];
