import "server-only"
import { randomBytes } from "crypto"
import { cookies, headers } from "next/headers"
import { SESSION_COOKIE, signSession, verifySession, type Session } from "./access-token"

export async function currentSession(): Promise<Session | null> {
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

export async function requestOrigin(): Promise<string> {
  const incoming = await headers()
  const host = incoming.get("x-forwarded-host") ?? incoming.get("host") ?? "localhost:3000"
  const proto = incoming.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https")
  return `${proto}://${host}`
}
