"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { PLANS, saveCompanyAccount, setCompanyPaused, staffAudit, staffDeleteCompany, staffRevokeInvitation, type Plan } from "@/lib/admin"
import { signInvite } from "@/lib/access-token"
import { ensureAccount } from "@/lib/accounts"
import { removeCompanyFiles } from "@/lib/file-store"
import { database } from "@/lib/db"
import { INVITE_DAYS, newInviteToken, validEmailAddress } from "@/lib/invite-token"
import { sendInvitationEmail } from "@/lib/mail"
import { adminInvite, allCompanies, createCompany } from "@/lib/repo"
import { currentViewer, requestOrigin } from "@/lib/session"
import { defaultWorkspace } from "@/lib/workspace"

/*
 * HarrierStone staff only (PLATFORM_ADMIN_EMAILS). These use the admin connection, so each one
 * checks requireAdmin first. Staff are not members of client companies and cannot read their data.
 */

export type AdminInviteResult = { ok: true; link: string; emailed: boolean; email: string; company: string } | { ok: false; error: string }

async function requireAdmin(): Promise<{ email: string } | null> {
  const viewer = await currentViewer()
  return viewer?.kind === "member" && viewer.admin ? { email: viewer.email } : null
}

async function inviteOwner(companyId: string, company: string, email: string, adminEmail: string): Promise<AdminInviteResult> {
  const account = await ensureAccount(email)
  if (!account.ok) return account
  const { token, hash } = newInviteToken()
  await adminInvite(database(), { companyId, email, role: "owner", tokenHash: hash, invitedByEmail: adminEmail, expiresAt: new Date(Date.now() + INVITE_DAYS * 86400000) })
  const link = `${await requestOrigin()}/invite/${token}`
  const emailed = await sendInvitationEmail({ to: email, company, role: "owner", invitedBy: "HarrierStone", link, days: INVITE_DAYS })
  revalidatePath("/admin", "layout")
  return { ok: true, link, emailed, email, company }
}

export async function createClientCompany(_prev: AdminInviteResult | null, formData: FormData): Promise<AdminInviteResult> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can create companies." }
  const name = String(formData.get("name") ?? "").trim().slice(0, 80)
  const email = String(formData.get("email") ?? "").trim().toLowerCase()
  if (!name) return { ok: false, error: "Name the company." }
  if (!validEmailAddress(email)) return { ok: false, error: "Enter the first owner's work email." }
  const companyId = await createCompany(database(), { name, workspace: { ...defaultWorkspace(), company: name } })
  return inviteOwner(companyId, name, email, admin.email)
}

/** Another owner invitation, for a company whose first invitation lapsed or went to the wrong person. */
export async function inviteCompanyOwner(_prev: AdminInviteResult | null, formData: FormData): Promise<AdminInviteResult> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can invite owners." }
  const companyId = String(formData.get("companyId") ?? "")
  const email = String(formData.get("email") ?? "").trim().toLowerCase()
  if (!validEmailAddress(email)) return { ok: false, error: "Enter the owner's work email." }
  const company = (await allCompanies(database())).find((item) => item.id === companyId)
  if (!company) return { ok: false, error: "That company no longer exists." }
  return inviteOwner(company.id, company.name, email, admin.email)
}

export async function createGuestLink(_prev: { url?: string; error?: string } | null, formData: FormData): Promise<{ url?: string; error?: string }> {
  if (!(await requireAdmin())) return { error: "Only HarrierStone staff can make guest links." }
  if (!process.env.SESSION_SECRET) return { error: "Guest links are not configured: SESSION_SECRET is not set." }
  const name = String(formData.get("name") ?? "").trim()
  const days = Number(formData.get("days") ?? 7)
  if (!name) return { error: "Add a name or company." }
  const token = signInvite(name, Number.isFinite(days) ? days : 7)
  return { url: `${await requestOrigin()}/access?invite=${token}` }
}

type Done = { ok: true } | { ok: false; error: string }

function dateOrNull(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? "").trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null
}

function textOrNull(value: FormDataEntryValue | null, max: number): string | null {
  const text = String(value ?? "").trim().slice(0, max)
  return text || null
}

/** Plan, contract and internal notes. Clients never see these; their audit log notes only which fields changed. */
export async function saveAccount(_prev: Done | null, formData: FormData): Promise<Done> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can change accounts." }
  const companyId = String(formData.get("companyId") ?? "")
  const plan = String(formData.get("plan") ?? "") as Plan
  if (!PLANS.includes(plan)) return { ok: false, error: "Choose a plan." }
  const contractStart = dateOrNull(formData.get("contractStart"))
  const contractEnd = dateOrNull(formData.get("contractEnd"))
  if (contractStart && contractEnd && contractEnd < contractStart) return { ok: false, error: "The contract can't end before it starts." }
  const rawValue = String(formData.get("annualValue") ?? "").replace(/[$,\s]/g, "")
  const annualValue = rawValue === "" ? null : Number(rawValue)
  if (annualValue != null && (!Number.isFinite(annualValue) || annualValue < 0)) return { ok: false, error: "Enter the yearly value as a number." }
  const changed = await saveCompanyAccount(
    database(),
    companyId,
    { plan, contractStart, contractEnd, annualValue, invoiceRef: textOrNull(formData.get("invoiceRef"), 80), notes: textOrNull(formData.get("notes"), 2000) },
    admin.email,
  )
  if (changed.includes("plan")) await staffAudit(database(), companyId, admin.email, "account.plan_changed", null, { plan })
  revalidatePath("/admin", "layout")
  return { ok: true }
}

export async function pauseCompany(companyId: string, confirm: string): Promise<Done> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can pause access." }
  const company = (await allCompanies(database())).find((item) => item.id === companyId)
  if (!company) return { ok: false, error: "That company no longer exists." }
  if (confirm.trim() !== company.name.trim()) return { ok: false, error: `Type ${company.name} to confirm.` }
  await setCompanyPaused(database(), companyId, true, admin.email)
  revalidatePath("/admin", "layout")
  return { ok: true }
}

export async function resumeCompany(companyId: string): Promise<Done> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can restore access." }
  await setCompanyPaused(database(), companyId, false, admin.email)
  revalidatePath("/admin", "layout")
  return { ok: true }
}

export async function staffCancelInvitation(companyId: string, invitationId: string): Promise<Done> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can cancel invitations." }
  if (!(await staffRevokeInvitation(database(), companyId, invitationId, admin.email))) return { ok: false, error: "That invitation is no longer open." }
  revalidatePath("/admin", "layout")
  return { ok: true }
}

export async function deleteClientCompany(companyId: string, confirm: string): Promise<Done> {
  const admin = await requireAdmin()
  if (!admin) return { ok: false, error: "Only HarrierStone staff can delete companies." }
  const result = await staffDeleteCompany(database(), companyId, confirm, admin.email)
  if (!result.ok) return result
  await removeCompanyFiles(companyId)
  revalidatePath("/admin", "layout")
  redirect("/admin")
}
