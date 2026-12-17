import "server-only"
import { randomBytes } from "crypto"
import { cookies, headers } from "next/headers"
import { cache } from "react"
import { SESSION_COOKIE, signSession, verifySession, type Session } from "./access-token"
import { authConfigured } from "./supabase/env"
import { authClient } from "./supabase/server"

/**
 * Who is making the request:
 * a member signed in with Supabase Auth, a guest with a demo link (Sample company only), or nobody.
 */
export type Viewer =
  | { kind: "member"; userId: string; email: string; admin: boolean }
  | { kind: "guest"; sid: string; name?: string; exp: number }

/** Platform admins (HarrierStone staff): create client companies, make guest links, reset the sample. */
export function isPlatformAdmin(email: string): boolean {
  const list = (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  return list.includes(email.trim().toLowerCase())
}

export const currentViewer = cache(async (): Promise<Viewer | null> => {
  if (authConfigured()) {
    const supabase = await authClient()
    const { data } = await supabase.auth.getClaims()
    const claims = data?.claims
    if (claims && typeof claims.sub === "string") {
      const email = typeof claims.email === "string" ? claims.email.toLowerCase() : ""
      return { kind: "member", userId: claims.sub, email, admin: email !== "" && isPlatformAdmin(email) }
    }
  }
  const guest = await guestSession()
  return guest ? { kind: "guest", sid: guest.sid, name: guest.name, exp: guest.exp } : null
})

async function guestSession(): Promise<Session | null> {
  const jar = await cookies()
  return verifySession(jar.get(SESSION_COOKIE)?.value)
}

export async function setSessionCookie(session: Session): Promise<void> {
  const jar = await cookies()
  jar.set(SESSION_COOKIE, signSession(session), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(session.exp * 1000),
  })
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies()
  jar.delete(SESSION_COOKIE)
}

export function newSid(): string {
  return randomBytes(16).toString("base64url")
}

/** The site's address outside a request, such as in the daily job: SITE_URL, or the live site. */
export function siteOrigin(): string {
  return process.env.SITE_URL?.trim().replace(/\/+$/, "") || "https://www.harrierstone.com"
}

/** The site's own address, for links in email. SITE_URL wins, so a forged Host header cannot change a link. */
export async function requestOrigin(): Promise<string> {
  const fixed = process.env.SITE_URL?.trim().replace(/\/+$/, "")
  if (fixed) return fixed
  const incoming = await headers()
  const host = incoming.get("x-forwarded-host") ?? incoming.get("host") ?? "localhost:3000"
  const proto = incoming.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https")
  return `${proto}://${host}`
}

export { safeNextPath as safeNext } from "./safe-next"
