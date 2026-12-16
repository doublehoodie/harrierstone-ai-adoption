"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { hashInviteToken } from "@/lib/invite-token"
import { database } from "@/lib/db"
import { acceptInvitation, databaseMessage, runAs } from "@/lib/repo"
import { clearSessionCookie, currentViewer, requestOrigin, safeNext } from "@/lib/session"
import { COMPANY_COOKIE, SAMPLE_VIEW_COOKIE } from "@/lib/store"
import { authConfigured } from "@/lib/supabase/env"
import { authClient } from "@/lib/supabase/server"

export type SignInState = { sent?: string; error?: string } | null

/* Public actions: anyone may ask for a sign-in link or sign out. Nothing here reads or writes company data. */

/**
 * Emails a one-time sign-in link. Only people who were invited have an account, and an unknown address
 * gets the same answer as a known one, so the form cannot be used to find out who has an account.
 */
export async function sendSignInLink(_prev: SignInState, formData: FormData): Promise<SignInState> {
  if (!authConfigured()) return { error: "Sign-in is not set up yet." }
  const email = String(formData.get("email") ?? "").trim().toLowerCase()
  const next = safeNext(String(formData.get("next") ?? ""))
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter your work email." }
  const supabase = await authClient()
  const origin = await requestOrigin()
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  })
  if (error) {
    if (error.status === 429 || error.code === "over_email_send_rate_limit") return { error: "Too many sign-in emails. Wait a minute and try again." }
    const unknown = ["otp_disabled", "signup_disabled", "user_not_found"].includes(error.code ?? "") || error.status === 422 || error.status === 400
    if (!unknown) {
      console.error("Sign-in link not sent", error)
      return { error: "The sign-in email could not be sent. Try again." }
    }
  }
  return { sent: email }
}

/** Google and (later) Microsoft sign-in. Accounts are still invite-only: Supabase sign-ups stay off. */
export async function signInWithProvider(formData: FormData): Promise<void> {
  const provider = String(formData.get("provider") ?? "")
  const next = safeNext(String(formData.get("next") ?? ""))
  if (!authConfigured() || (provider !== "google" && provider !== "azure")) redirect("/signin")
  const supabase = await authClient()
  const origin = await requestOrigin()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`, scopes: provider === "azure" ? "email" : undefined },
  })
  if (error || !data.url) redirect(`/signin?error=provider&next=${encodeURIComponent(next)}`)
  redirect(data.url)
}

export async function signOut(): Promise<void> {
  if (authConfigured()) {
    const supabase = await authClient()
    await supabase.auth.signOut()
  }
  await clearSessionCookie()
  const jar = await cookies()
  jar.delete(SAMPLE_VIEW_COOKIE)
  jar.delete(COMPANY_COOKIE)
  redirect("/")
}

/** Joins the company on an invitation sent to the signed-in member's email, and opens it. */
export async function acceptInvite(formData: FormData): Promise<{ ok: false; error: string } | void> {
  const viewer = await currentViewer()
  const token = String(formData.get("token") ?? "")
  if (viewer?.kind !== "member") redirect(`/signin?next=${encodeURIComponent(`/invite/${token}`)}`)
  let companyId: string
  try {
    companyId = await runAs(database(), { userId: viewer.userId }, (tx) => acceptInvitation(tx, hashInviteToken(token)))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "This invitation could not be accepted. Ask for a new one." }
  }
  const jar = await cookies()
  jar.set(COMPANY_COOKIE, companyId, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 })
  jar.delete(SAMPLE_VIEW_COOKIE)
  redirect("/rollouts")
}
