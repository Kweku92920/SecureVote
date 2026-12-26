import {
  ALL_PERMISSION_KEYS,
  ROLES,
  SYSTEM_ROLE_DEFINITIONS,
  computeEffectivePermissions,
  normalizeRole,
  sanitizePermissionList,
} from "./permissions.js";

const CACHE_TTL_MS = 15_000;

let rolesCache = null;
let rolesCacheAt = 0;
let seedChecked = false;

export const invalidateRolesCache = () => {
  rolesCache = null;
  rolesCacheAt = 0;
};

export const ensureSystemRoles = async (prisma) => {
  if (seedChecked) return;
  for (const def of SYSTEM_ROLE_DEFINITIONS) {
    const existing = await prisma.role.findUnique({ where: { name: def.name } });
    if (!existing) {
      await prisma.role.create({
        data: {
          name: def.name,
          description: def.description,
          color: def.color,
          isSystem: def.isSystem,
          isLocked: def.isLocked,
          permissions: def.permissions,
        },
      });
    } else if (def.name === ROLES.SUPER_ADMIN) {
      // Always guarantee Super Admin retains the full permission catalog.
      const current = sanitizePermissionList(existing.permissions);
      if (current.length !== ALL_PERMISSION_KEYS.length || !existing.isLocked || !existing.isSystem) {
        await prisma.role.update({
          where: { id: existing.id },
          data: {
            isSystem: true,
            isLocked: true,
            permissions: [...ALL_PERMISSION_KEYS],
          },
        });
      }
    }
  }
  seedChecked = true;
  invalidateRolesCache();
};

export const listRoles = async (prisma) => {
  await ensureSystemRoles(prisma);
  if (rolesCache && Date.now() - rolesCacheAt < CACHE_TTL_MS) {
    return rolesCache;
  }
  const rows = await prisma.role.findMany({ orderBy: { createdAt: "asc" } });
  const normalized = rows.map((role) => ({
    ...role,
    permissions:
      role.name === ROLES.SUPER_ADMIN
        ? [...ALL_PERMISSION_KEYS]
        : sanitizePermissionList(role.permissions),
  }));
  // Keep system roles ordered cleanly at the top.
  const priority = new Map([
    [ROLES.SUPER_ADMIN, 0],
    [ROLES.ADMIN, 1],
    [ROLES.VIEWER, 2],
  ]);
  normalized.sort((a, b) => {
    const pa = priority.has(a.name) ? priority.get(a.name) : 10;
    const pb = priority.has(b.name) ? priority.get(b.name) : 10;
    if (pa !== pb) return pa - pb;
    return String(a.name).localeCompare(String(b.name));
  });
  rolesCache = normalized;
  rolesCacheAt = Date.now();
  return normalized;
};

export const getRolesMap = async (prisma) => {
  const roles = await listRoles(prisma);
  return new Map(roles.map((r) => [r.name, r]));
};

export const resolveRoleRecord = async (prisma, roleName) => {
  const normalizedName = normalizeRole(roleName);
  const map = await getRolesMap(prisma);
  return map.get(normalizedName) || map.get(ROLES.VIEWER) || null;
};

export const getAdminEffectiveAccess = async (prisma, dbAdmin, providedRolesMap = null) => {
  const rolesMap = providedRolesMap || (await getRolesMap(prisma));
  const rawRoleName = normalizeRole(dbAdmin?.role);
  const roleDoc = rolesMap.get(rawRoleName) || rolesMap.get(ROLES.VIEWER);
  const roleName = roleDoc?.name || rawRoleName;
  const isSuperAdmin = roleName === ROLES.SUPER_ADMIN;
  const rolePermissions = isSuperAdmin
    ? [...ALL_PERMISSION_KEYS]
    : sanitizePermissionList(roleDoc?.permissions || []);
  const customPermissions = isSuperAdmin
    ? []
    : sanitizePermissionList(dbAdmin?.customPermissions || []);
  const revokedPermissions = isSuperAdmin
    ? []
    : sanitizePermissionList(dbAdmin?.revokedPermissions || []);
  const permissions = computeEffectivePermissions({
    roleName,
    rolePermissions,
    customPermissions,
    revokedPermissions,
  });

  return {
    roleName,
    roleId: roleDoc?.id || null,
    roleColor: roleDoc?.color || "indigo",
    isSystemRole: Boolean(roleDoc?.isSystem),
    isSuperAdmin,
    rolePermissions,
    customPermissions,
    revokedPermissions,
    permissions,
  };
};

export const enrichAdminWithAccess = async (prisma, dbAdmin, providedRolesMap = null) => {
  if (!dbAdmin) return null;
  const { password, ...safe } = dbAdmin;
  const access = await getAdminEffectiveAccess(prisma, dbAdmin, providedRolesMap);
  return {
    ...safe,
    role: access.roleName,
    roleColor: access.roleColor,
    isSuperAdmin: access.isSuperAdmin,
    rolePermissions: access.rolePermissions,
    customPermissions: access.customPermissions,
    revokedPermissions: access.revokedPermissions,
    permissions: access.permissions,
  };
};
