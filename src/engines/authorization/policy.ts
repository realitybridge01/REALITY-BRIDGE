export interface AuthorizationContext {
  actorIdentityId: string;
  targetIdentityId?: string;
  permissions: readonly string[];
}

export function hasPermission(context: AuthorizationContext, permission: string): boolean {
  return context.permissions.includes(permission);
}

export function assertPermission(context: AuthorizationContext, permission: string): void {
  if (!hasPermission(context, permission)) {
    throw new Error("authorization_permission_denied");
  }
}

export function assertRoleGrantAllowed(
  context: AuthorizationContext,
  targetIdentityId: string,
  rolePermissions: readonly string[],
): void {
  if (context.actorIdentityId === targetIdentityId) {
    throw new Error("authorization_self_grant_forbidden");
  }
  assertPermission(context, "authorization:role:grant");
  for (const permission of rolePermissions) {
    if (!context.permissions.includes(permission)) {
      throw new Error("authorization_cannot_delegate_unheld_permission");
    }
  }
}
