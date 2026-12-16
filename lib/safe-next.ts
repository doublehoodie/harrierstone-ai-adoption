/** A same-site path to return to after sign-in. Anything else goes to the portfolio. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/rollouts"
  return value
}
