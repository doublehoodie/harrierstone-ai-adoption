const DEMO_PREFIXES = ["/studies", "/rollouts", "/baseline", "/settings", "/notice", "/samples"]

/**
 * Temporary. The product demo is open on the local dev server only.
 * Return false here to unlock it everywhere.
 */
export function demoLocked() {
  return process.env.NODE_ENV !== "development"
}

export function demoPathLocked(pathname: string) {
  if (!demoLocked()) return false
  return DEMO_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}
