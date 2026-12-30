export const PERMISSIONS = [
  'fleet.view',
  'jobs.dispatch',
  'plans.manage',
  'jobs.clear',
  'agents.manage',
  'releases.manage',
  'audit.view',
  'users.manage',
  'sources.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLES = ['admin', 'operator', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  operator: ['fleet.view', 'jobs.dispatch', 'plans.manage'],
  viewer: ['fleet.view'],
};

export const isRole = (v: unknown): v is Role => ROLES.includes(v as Role);
export const permissionsOf = (role: Role): readonly Permission[] => ROLE_PERMISSIONS[role] ?? [];
