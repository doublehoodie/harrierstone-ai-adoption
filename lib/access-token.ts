import { createHmac, timingSafeEqual } from "crypto"

export const SESSION_COOKIE = "hs_session"

const PRODUCT_PREFIXES = ["/studies", "/rollouts", "/baseline", "/renewals", "/settings", "/notice", "/samples", "/admin", "/data"]

/** A guest visit from a demo link. Members sign in with Supabase Auth instead. */
export type Session = {
  role: "guest"
  sid: string
  exp: number
  name?: string
}

export type Invite = { name: string; exp: number }

type Packed = { name?: unknown; exp?: unknown; role?: unknown; sid?: unknown; email?: unknown }

function secret(): string {
  const value = process.env.SESSION_SECRET
  if (!value) throw new Error("SESSION_SECRET is not set")
  return value
}

function sign(body: string): string {
  return createHmac("sha256", secret()).update(body).digest("base64url")
}

function pack(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${body}.${sign(body)}`
}

function unpack(token: string): Packed | null {
  const dot = token.indexOf(".")
  if (dot <= 0) return null
  const body = token.slice(0, dot)
  const mac = token.slice(dot + 1)
  const expected = sign(body)
  const left = Buffer.from(mac)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Packed
    return parsed && typeof parsed === "object" ? parsed : null
  } catch {
    return null
  }
}

export function isProductPath(pathname: string): boolean {
  return PRODUCT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

/** Where a product request should go. Null means the request may continue: a signed-in member, a guest visit, or local development. */
export function productGate(pathname: string, guestToken: string | undefined, nodeEnv: string, signedIn = false, now = Date.now()): "/signin" | null {
  if (!isProductPath(pathname)) return null
  if (nodeEnv === "development" || signedIn) return null
  if (verifySession(guestToken, now)) return null
  return "/signin"
}

export function signSession(session: Session): string {
  return pack({
    role: session.role,
    sid: session.sid,
    exp: session.exp,
    name: session.name,
  })
}

export function verifySession(token: string | undefined | null, now = Date.now()): Session | null {
  if (!token || !process.env.SESSION_SECRET) return null
  const parsed = unpack(token)
  if (!parsed) return null
  if (parsed.role !== "guest") return null
  if (typeof parsed.sid !== "string" || !parsed.sid) return null
  if (typeof parsed.exp !== "number" || parsed.exp * 1000 <= now) return null
  return {
    role: parsed.role,
    sid: parsed.sid,
    exp: parsed.exp,
    name: typeof parsed.name === "string" ? parsed.name : undefined,
  }
}

export function signInvite(name: string, days: number, now = Date.now()): string {
  const clean = name.trim().slice(0, 80)
  if (!clean) throw new Error("Invite needs a name")
  const span = Number.isFinite(days) ? Math.min(90, Math.max(1, Math.round(days))) : 7
  return pack({ name: clean, exp: Math.floor(now / 1000) + span * 86400 })
}

export function readInvite(token: string | undefined | null, now = Date.now()): { ok: true; invite: Invite } | { ok: false; reason: "expired" | "altered" } {
  if (!token || !process.env.SESSION_SECRET) return { ok: false, reason: "altered" }
  const dot = token.indexOf(".")
  if (dot <= 0) return { ok: false, reason: "altered" }
  const parsed = unpack(token)
  if (!parsed) return { ok: false, reason: "altered" }
  if (parsed.role || parsed.sid || typeof parsed.name !== "string" || !parsed.name.trim()) return { ok: false, reason: "altered" }
  if (typeof parsed.exp !== "number") return { ok: false, reason: "altered" }
  if (parsed.exp * 1000 <= now) return { ok: false, reason: "expired" }
  return { ok: true, invite: { name: parsed.name.trim().slice(0, 80), exp: parsed.exp } }
}
