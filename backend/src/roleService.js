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
  const allExisting = await prisma.role.findMany();
  const superAdmin = allExisting.find((r) => r.name === ROLES.SUPER_ADMIN);
  const superDef = SYSTEM_ROLE_DEFINITIONS.find((d) => d.name === ROLES.SUPER_ADMIN);

  if (!superAdmin) {
    await prisma.role.create({
      data: {
        name: ROLES.SUPER_ADMIN,
        description:
          superDef?.description ||
          "Unrestricted access across every module, user account, role, and system setting.",
        color: superDef?.color || "violet",
        isSystem: true,
        isLocked: true,
        permissions: [...ALL_PERMISSION_KEYS],
      },
    });
  } else {
    // Always guarantee Super Admin retains the full permission catalog as the sole system role.
    const current = sanitizePermissionList(superAdmin.permissions);
    const currentSet = new Set(current);
    const hasAllKeys =
      current.length === ALL_PERMISSION_KEYS.length &&
      ALL_PERMISSION_KEYS.every((key) => currentSet.has(key));
    if (!hasAllKeys || !superAdmin.isLocked || !superAdmin.isSystem) {
      await prisma.role.update({
        where: { id: superAdmin.id },
        data: {
          isSystem: true,
          isLocked: true,
          permissions: [...ALL_PERMISSION_KEYS],
        },
      });
    }
  }

  const nonSuperRoles = allExisting.filter((r) => r.name !== ROLES.SUPER_ADMIN);
  if (nonSuperRoles.length === 0) {
    // Fresh database: seed starter Admin and Viewer roles as editable custom roles.
    for (const def of SYSTEM_ROLE_DEFINITIONS) {
      if (def.name === ROLES.SUPER_ADMIN) continue;
      await prisma.role.create({
        data: {
          name: def.name,
          description: def.description,
          color: def.color,
          isSystem: false,
          isLocked: false,
          permissions: def.permissions,
        },
      });
    }
  } else {
    // Migrate any previously seeded non-Super Admin roles so all other roles are custom.
    for (const role of nonSuperRoles) {
      if (role.isSystem || role.isLocked) {
        await prisma.role.update({
          where: { id: role.id },
          data: {
            isSystem: false,
            isLocked: false,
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
  const normalized = rows.map((role) => {
    const isSuper = role.name === ROLES.SUPER_ADMIN;
    return {
      ...role,
      isSystem: isSuper,
      isLocked: isSuper,
      permissions: isSuper
        ? [...ALL_PERMISSION_KEYS]
        : sanitizePermissionList(role.permissions, { allowSuperAdminOnly: false }),
    };
  });
  // Keep Super Admin at the top, followed by custom roles sorted alphabetically.
  normalized.sort((a, b) => {
    if (a.name === ROLES.SUPER_ADMIN && b.name !== ROLES.SUPER_ADMIN) return -1;
    if (b.name === ROLES.SUPER_ADMIN && a.name !== ROLES.SUPER_ADMIN) return 1;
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
  const roleDoc = rolesMap.get(rawRoleName) || rolesMap.get(ROLES.VIEWER) || null;
  const roleName = roleDoc?.name || rawRoleName;
  const isSuperAdmin = roleName === ROLES.SUPER_ADMIN;
  const rolePermissions = isSuperAdmin
    ? [...ALL_PERMISSION_KEYS]
    : sanitizePermissionList(roleDoc?.permissions || [], { allowSuperAdminOnly: false });
  const customPermissions = isSuperAdmin
    ? []
    : sanitizePermissionList(dbAdmin?.customPermissions || [], { allowSuperAdminOnly: false });
  const revokedPermissions = isSuperAdmin
    ? []
    : sanitizePermissionList(dbAdmin?.revokedPermissions || [], { allowSuperAdminOnly: false });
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
    isSystemRole: isSuperAdmin,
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
