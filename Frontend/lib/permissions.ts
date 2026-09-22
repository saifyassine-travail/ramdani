// Single source of truth for which sidebar permission key guards which page.
// Keep this in sync with the "id" values in components/medical-sidebar.tsx
// (that file drives what's shown in the menu; this one drives what a direct
// URL visit is allowed to render, via components/layout-wrapper.tsx).
//
// Order matters: routes are matched by longest-prefix-first, so a more
// specific path like "/medecin/statistics" must be listed before "/medecin".
export const PERMISSION_ROUTES: { path: string; permission: string }[] = [
  { path: "/medecin/statistics", permission: "statistics" },
  { path: "/medecin", permission: "medecin" },
  { path: "/patients", permission: "patients" },
  { path: "/medicaments", permission: "medicaments" },
  { path: "/stock", permission: "stock" },
  { path: "/analyses", permission: "analyses" },
  { path: "/news", permission: "research" },
  { path: "/letters", permission: "letters" },
  { path: "/settings", permission: "settings" },
]

export interface PermissionUser {
  role?: string
  permissions?: string[] | string | null
}

function normalizePermissions(permissions: PermissionUser["permissions"]): string[] {
  if (Array.isArray(permissions)) return permissions
  if (typeof permissions === "string") {
    try {
      const parsed = JSON.parse(permissions)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

export function hasPermission(user: PermissionUser | null | undefined, permission: string): boolean {
  if (!user) return false
  if (user.role === "admin") return true
  return normalizePermissions(user.permissions).includes(permission)
}

// Returns the permission key required for a given pathname, or null if the
// route (dashboard "/", appointments, login, setup, ...) needs only to be
// authenticated, not specifically permissioned.
export function getRequiredPermission(pathname: string): string | null {
  const match = PERMISSION_ROUTES.find((r) => pathname === r.path || pathname.startsWith(`${r.path}/`))
  return match ? match.permission : null
}
