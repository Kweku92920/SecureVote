export const ROLES = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  VIEWER: "Viewer",
};

export const ROLE_COLORS = ["indigo", "cyan", "emerald", "amber", "violet", "rose"];

export const PERMISSION_MODULES = [
  {
    id: "dashboard",
    label: "Command Center",
    description: "Dashboard overview, participation totals, and quick actions.",
    permissions: [
      { key: "dashboard:view", action: "View", label: "View dashboard", description: "Open the command center and live election overview." },
    ],
  },
  {
    id: "results",
    label: "Live Results & Broadcast",
    description: "Real-time vote tallies, podium broadcast view, confidential participation, and integrity receipts.",
    permissions: [
      { key: "results:view", action: "View", label: "View live results", description: "Inspect candidate rankings, tallies, and turnout metrics." },
      { key: "results:broadcast", action: "Manage", label: "Open broadcast mode", description: "Launch the full-screen live podium broadcast display." },
      { key: "results:participation", action: "View", label: "View participation table", description: "View the live verified voters table (Voted / Not Yet Voted) without voting choices." },
      { key: "results:verify", action: "View", label: "Verify tally receipt", description: "Inspect cryptographic SHA-256 verification receipts on live results." },
      { key: "results:export", action: "Export", label: "Export & print results", description: "Download CSV summaries and print results reports." },
      { key: "results:broadcast_mode", action: "Manage", label: "Switch broadcast visibility mode", description: "Toggle between Live Results and Confidential Voting Mode inside Broadcast Mode.", superAdminOnly: true },
    ],
  },
  {
    id: "elections",
    label: "Elections",
    description: "Create, schedule, open/pause/end, extend, reconcile, and remove elections.",
    permissions: [
      { key: "elections:view", action: "View", label: "View elections", description: "Browse all draft, active, paused, and ended elections." },
      { key: "elections:create", action: "Create", label: "Create elections", description: "Add new elections and configure schedules." },
      { key: "elections:edit", action: "Edit", label: "Edit elections", description: "Modify election titles, descriptions, start times, and rules." },
      { key: "elections:manage", action: "Approve", label: "Control election status", description: "Start, pause, resume, or end elections." },
      { key: "elections:extend", action: "Approve", label: "Extend & reopen elections", description: "Extend an election's end date/time or reopen an ended election.", superAdminOnly: true },
      { key: "elections:reconciliation", action: "Export", label: "Reconciliation reports", description: "View, regenerate, and print official post-election reconciliation reports.", superAdminOnly: true },
      { key: "elections:delete", action: "Delete", label: "Delete elections", description: "Permanently remove elections and linked records." },
    ],
  },
  {
    id: "positions",
    label: "Positions",
    description: "Manage contest positions, candidate limits, and nominee assignments.",
    permissions: [
      { key: "positions:view", action: "View", label: "View positions", description: "Inspect election positions and candidate quotas." },
      { key: "positions:create", action: "Create", label: "Create positions", description: "Add new positions to elections." },
      { key: "positions:edit", action: "Edit", label: "Edit positions", description: "Rename positions, update descriptions, limits, and order." },
      { key: "positions:assign", action: "Manage", label: "Assign candidates", description: "Link or move candidates into positions." },
      { key: "positions:delete", action: "Delete", label: "Delete positions", description: "Remove positions that have no recorded votes." },
    ],
  },
  {
    id: "candidates",
    label: "Candidates",
    description: "Manage nominees, party details, portraits, and bulk imports.",
    permissions: [
      { key: "candidates:view", action: "View", label: "View candidates", description: "Browse all registered candidates across elections." },
      { key: "candidates:create", action: "Create", label: "Add candidates", description: "Create individual candidate profiles." },
      { key: "candidates:edit", action: "Edit", label: "Edit candidates", description: "Modify candidate details, parties, and portraits." },
      { key: "candidates:import", action: "Import", label: "Import candidates", description: "Bulk import candidates from spreadsheets." },
      { key: "candidates:delete", action: "Delete", label: "Delete candidates", description: "Remove candidates from elections." },
    ],
  },
  {
    id: "voters",
    label: "Voters",
    description: "Voter registration, verification approvals, secret codes, and participation.",
    permissions: [
      { key: "voters:view", action: "View", label: "View voters & participation", description: "View voter registry, who has voted, and who has not." },
      { key: "voters:create", action: "Create", label: "Register voters", description: "Add new voter accounts individually." },
      { key: "voters:edit", action: "Edit", label: "Edit voters", description: "Modify voter profiles and run bulk updates." },
      { key: "voters:approve", action: "Approve", label: "Verify & manage access", description: "Approve pending voters and revoke or restore access codes." },
      { key: "voters:import", action: "Import", label: "Import voters CSV", description: "Bulk register voters from CSV files." },
      { key: "voters:regenerate", action: "Manage", label: "Regenerate secret codes", description: "Issue new login codes to voters." },
      { key: "voters:verify_sms", action: "Manage", label: "Send verification SMS", description: "Trigger post-vote SMS verification codes to voters." },
      { key: "voters:delete", action: "Delete", label: "Delete voters", description: "Delete individual or selected voter records." },
    ],
  },
  {
    id: "cards",
    label: "Voter Cards",
    description: "Printable voter ID cards and credential slips.",
    permissions: [
      { key: "cards:view", action: "View", label: "View & print voter cards", description: "Generate and print voter verification cards." },
    ],
  },
  {
    id: "sms",
    label: "SMS Messaging",
    description: "Arkesel bulk SMS notifications, scheduling, logs, and contacts sync.",
    permissions: [
      { key: "sms:view", action: "View", label: "View SMS history & balance", description: "See SMS overview, balance, campaigns, and delivery logs." },
      { key: "sms:broadcast", action: "Create", label: "Send & schedule SMS", description: "Compose and dispatch bulk or scheduled SMS messages." },
      { key: "sms:edit", action: "Edit", label: "Edit SMS records", description: "Update saved campaigns and delivery log entries." },
      { key: "sms:delete", action: "Delete", label: "Delete SMS records", description: "Remove SMS campaigns and delivery log entries." },
      { key: "sms:configure", action: "Manage", label: "Configure Arkesel & sync", description: "Update sender ID, phone book, and sync contacts." },
    ],
  },
  {
    id: "audit",
    label: "Audit Logs",
    description: "Activity history, sign-in logs, tamper-evidence checks, and retention cleanup.",
    permissions: [
      { key: "audit:view", action: "View", label: "View audit trail", description: "Inspect administrative activity and login records." },
      { key: "audit:verify", action: "View", label: "Verify audit chain", description: "Run cryptographic hash-chain integrity verification on audit logs." },
      { key: "audit:purge", action: "Delete", label: "Purge old audit logs", description: "Delete audit entries older than 90 days." },
    ],
  },
  {
    id: "devices",
    label: "Authorized Devices",
    description: "Device restriction policies, polling terminal enrollment, and access approvals.",
    permissions: [
      { key: "devices:view", action: "View", label: "View authorized devices", description: "Inspect registered devices, enrollment status, and last-seen activity.", superAdminOnly: true },
      { key: "devices:manage", action: "Manage", label: "Register & control devices", description: "Toggle device restriction, register, approve, revoke, reissue codes, or delete devices.", superAdminOnly: true },
    ],
  },
  {
    id: "admins",
    label: "Administrators",
    description: "Console user accounts, role assignments, and password resets.",
    permissions: [
      { key: "admins:view", action: "View", label: "View administrators", description: "See all administrator and viewer accounts." },
      { key: "admins:create", action: "Create", label: "Create administrators", description: "Add new user accounts to the console." },
      { key: "admins:edit", action: "Edit", label: "Edit administrators", description: "Update names, usernames, and reset passwords." },
      { key: "admins:assign_role", action: "Manage", label: "Assign user roles", description: "Change the role assigned to an administrator." },
      { key: "admins:delete", action: "Delete", label: "Delete administrators", description: "Remove user accounts from the console." },
    ],
  },
  {
    id: "roles",
    label: "Roles & Permissions",
    description: "Custom role creation, permission matrix, and per-user overrides.",
    permissions: [
      { key: "roles:view", action: "View", label: "View roles & matrix", description: "Inspect roles, module permissions, and user access." },
      { key: "roles:manage", action: "Manage", label: "Manage custom roles", description: "Create, edit, duplicate, and delete custom roles." },
      { key: "roles:grant", action: "Approve", label: "Grant & revoke user access", description: "Modify individual permission grants and revocations." },
    ],
  },
  {
    id: "settings",
    label: "General Settings",
    description: "System preferences, security policies, and destructive maintenance.",
    permissions: [
      { key: "settings:view", action: "View", label: "View settings", description: "View console preferences and security rules." },
      { key: "settings:manage", action: "Manage", label: "Modify settings", description: "Update theme, audit logging, and ballot session settings." },
      { key: "danger:reset", action: "Delete", label: "Reset all elections", description: "Permanently delete all elections, candidates, and votes." },
      { key: "danger:purge", action: "Delete", label: "Purge historical logs", description: "Clear historical audit records from the danger zone." },
    ],
  },
];

export const ALL_PERMISSION_KEYS = PERMISSION_MODULES.flatMap((mod) =>
  mod.permissions.map((perm) => perm.key)
);

export const SUPER_ADMIN_ONLY_PERMISSIONS = PERMISSION_MODULES.flatMap((mod) =>
  mod.permissions.filter((perm) => perm.superAdminOnly).map((perm) => perm.key)
);

const ALL_PERMISSION_SET = new Set(ALL_PERMISSION_KEYS);
const SUPER_ADMIN_ONLY_SET = new Set(SUPER_ADMIN_ONLY_PERMISSIONS);

export const isSuperAdminOnlyPermission = (permission) =>
  SUPER_ADMIN_ONLY_SET.has(String(permission || "").trim());

export const findSuperAdminOnlyPermissions = (input) => {
  if (!Array.isArray(input)) return [];
  const restricted = [];
  for (const item of input) {
    const key = String(item || "").trim();
    if (SUPER_ADMIN_ONLY_SET.has(key) && !restricted.includes(key)) {
      restricted.push(key);
    }
  }
  return restricted;
};

export const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: [...ALL_PERMISSION_KEYS],
  [ROLES.ADMIN]: [
    "dashboard:view",
    "results:view",
    "results:broadcast",
    "results:participation",
    "results:verify",
    "results:export",
    "elections:view",
    "elections:create",
    "elections:edit",
    "elections:manage",
    "positions:view",
    "positions:create",
    "positions:edit",
    "positions:assign",
    "candidates:view",
    "candidates:create",
    "candidates:edit",
    "candidates:import",
    "voters:view",
    "voters:create",
    "voters:edit",
    "voters:approve",
    "voters:import",
    "voters:regenerate",
    "voters:verify_sms",
    "cards:view",
  ],
  [ROLES.VIEWER]: [
    "results:view",
    "results:broadcast",
    "results:participation",
  ],
};

export const SYSTEM_ROLE_DEFINITIONS = [
  {
    name: ROLES.SUPER_ADMIN,
    description: "Unrestricted access across every module, user account, role, device, reconciliation report, and system setting.",
    color: "violet",
    isSystem: true,
    isLocked: true,
    permissions: [...ALL_PERMISSION_KEYS],
  },
  {
    name: ROLES.ADMIN,
    description: "Operational access to manage elections, positions, candidates, voters, and live results.",
    color: "cyan",
    isSystem: false,
    isLocked: false,
    permissions: [...ROLE_PERMISSIONS[ROLES.ADMIN]],
  },
  {
    name: ROLES.VIEWER,
    description: "Read-only observer access to live election tallies, participation table, and broadcast mode.",
    color: "emerald",
    isSystem: false,
    isLocked: false,
    permissions: [...ROLE_PERMISSIONS[ROLES.VIEWER]],
  },
];

export const VALID_ROLES = Object.values(ROLES);

export const sanitizePermissionList = (input, { allowSuperAdminOnly = true } = {}) => {
  if (!Array.isArray(input)) return [];
  const unique = new Set();
  for (const item of input) {
    const key = String(item || "").trim();
    if (!ALL_PERMISSION_SET.has(key)) continue;
    if (!allowSuperAdminOnly && SUPER_ADMIN_ONLY_SET.has(key)) continue;
    unique.add(key);
  }
  return Array.from(unique);
};

export const findInvalidPermissions = (input) => {
  if (!Array.isArray(input)) return [];
  const invalid = [];
  for (const item of input) {
    const key = String(item || "").trim();
    if (!key || !ALL_PERMISSION_SET.has(key)) invalid.push(key || "(empty)");
  }
  return invalid;
};

export const normalizeRole = (role) => {
  const value = String(role || "").trim();
  return value || ROLES.VIEWER;
};

export const computeEffectivePermissions = ({
  roleName,
  rolePermissions = [],
  customPermissions = [],
  revokedPermissions = [],
}) => {
  if (roleName === ROLES.SUPER_ADMIN) {
    return [...ALL_PERMISSION_KEYS];
  }
  const effective = new Set(sanitizePermissionList(rolePermissions, { allowSuperAdminOnly: false }));
  for (const key of sanitizePermissionList(customPermissions, { allowSuperAdminOnly: false })) {
    effective.add(key);
  }
  for (const key of sanitizePermissionList(revokedPermissions, { allowSuperAdminOnly: false })) {
    effective.delete(key);
  }
  return Array.from(effective);
};

export const hasPermission = (roleOrPermissions, permission) => {
  if (Array.isArray(roleOrPermissions)) {
    return roleOrPermissions.includes(permission);
  }
  if (roleOrPermissions && typeof roleOrPermissions === "object") {
    if (roleOrPermissions.isSuperAdmin || roleOrPermissions.roleType === ROLES.SUPER_ADMIN) {
      return true;
    }
    if (SUPER_ADMIN_ONLY_SET.has(permission)) return false;
    if (Array.isArray(roleOrPermissions.permissions)) {
      return roleOrPermissions.permissions.includes(permission);
    }
    const fallback = ROLE_PERMISSIONS[normalizeRole(roleOrPermissions.roleType)] || [];
    return fallback.includes(permission);
  }
  const normalized = normalizeRole(roleOrPermissions);
  if (normalized === ROLES.SUPER_ADMIN) return true;
  if (SUPER_ADMIN_ONLY_SET.has(permission)) return false;
  const perms = ROLE_PERMISSIONS[normalized] || [];
  return perms.includes(permission);
};
