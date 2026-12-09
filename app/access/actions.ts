"use server"

import { redirect } from "next/navigation"
import { readInvite, signInvite } from "@/lib/access-token"
import { checkFounder } from "@/lib/founder"
import { clearSessionCookie, currentSession, newSid, requestOrigin, setSessionCookie } from "@/lib/session"

const FOUNDER_DAYS = 14

export async function signIn(_prev: { error?: string } | null, formData: FormData): Promise<{ error?: string }> {
  if (!process.env.SESSION_SECRET || !process.env.OWNER_PASSWORD_HASH || !process.env.OWNER_EMAILS) {
    return { error: "Sign-in is not configured." }
  }
  const email = String(formData.get("email") ?? "")
  const password = String(formData.get("password") ?? "")
  const ok = await checkFounder(email, password)
  if (!ok) return { error: "That email or password is not right." }
  const exp = Math.floor(Date.now() / 1000) + FOUNDER_DAYS * 86400
  await setSessionCookie({ role: "founder", sid: newSid(), exp, email: email.trim().toLowerCase() })
  redirect("/rollouts")
}

export async function signOut(): Promise<void> {
  await clearSessionCookie()
  redirect("/")
}

export async function redeemInvite(formData: FormData): Promise<void> {
  const result = readInvite(String(formData.get("token") ?? ""))
  if (!result.ok) redirect("/access?expired=1")
  await setSessionCookie({ role: "guest", sid: newSid(), exp: result.invite.exp, name: result.invite.name })
  redirect("/rollouts")
}

export async function createInvite(_prev: { url?: string; error?: string } | null, formData: FormData): Promise<{ url?: string; error?: string }> {
  const session = await currentSession()
  if (session?.role !== "founder") return { error: "Only a founder can make an invite." }
  if (!process.env.SESSION_SECRET) return { error: "Invites are not configured." }
  const name = String(formData.get("name") ?? "").trim()
  const days = Number(formData.get("days") ?? 7)
  if (!name) return { error: "Add a name or company." }
  let token = ""
  try {
    token = signInvite(name, Number.isFinite(days) ? days : 7)
  } catch {
    return { error: "Add a name or company." }
  }
  const origin = await requestOrigin()
  return { url: `${origin}/access?invite=${token}` }
}
