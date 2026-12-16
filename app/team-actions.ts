"use server"

import { cookies } from "next/headers"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { ensureAccount } from "@/lib/accounts"
import { removeCompanyFiles } from "@/lib/file-store"
import { INVITE_DAYS, newInviteToken, validEmailAddress } from "@/lib/invite-token"
import { sendInvitationEmail } from "@/lib/mail"
import { ROLE_LABEL } from "@/lib/permissions"
import { ROLES, createInvitation, databaseMessage, deleteCompany, openInvitations, removeMember, revokeInvitation, setMemberRole, type Role } from "@/lib/repo"
import { currentViewer, requestOrigin } from "@/lib/session"
import { COMPANY_COOKIE, SAMPLE_VIEW_COOKIE, asMember, audit, currentAccess, guard } from "@/lib/store"

export type InviteResult = { ok: true; link: string; emailed: boolean; email: string } | { ok: false; error: string }

function asRole(value: string): Role | null {
  return (ROLES as readonly string[]).includes(value) ? (value as Role) : null
}

function refreshTeam() {
  revalidatePath("/settings")
}

async function issueInvitation(email: string, role: Role): Promise<InviteResult> {
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to invite people." }
  const account = await ensureAccount(email)
  if (!account.ok) return account
  const { token, hash } = newInviteToken()
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86400000)
  try {
    await asMember((tx, companyId) => createInvitation(tx, { companyId, email, role, tokenHash: hash, invitedBy: viewer.userId, invitedByEmail: viewer.email, expiresAt }))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The invitation could not be saved." }
  }
  const access = await currentAccess()
  const company = access.companies.find((item) => item.id === access.companyId)?.name ?? "your company"
  const link = `${await requestOrigin()}/invite/${token}`
  const emailed = await sendInvitationEmail({ to: email, company, role: ROLE_LABEL[role].toLowerCase(), invitedBy: viewer.email, link, days: INVITE_DAYS })
  await audit("invite.sent", email, { role, emailed })
  refreshTeam()
  return { ok: true, link, emailed, email }
}

export async function inviteMember(_prev: InviteResult | null, formData: FormData): Promise<InviteResult> {
  const denied = await guard("team.manage")
  if (denied) return denied
  const email = String(formData.get("email") ?? "").trim().toLowerCase()
  const role = asRole(String(formData.get("role") ?? ""))
  if (!validEmailAddress(email)) return { ok: false, error: "Enter their work email." }
  if (!role) return { ok: false, error: "Choose a role." }
  return issueInvitation(email, role)
}

/** Sends a fresh link and cancels the old one. */
export async function resendInvitation(id: string): Promise<InviteResult> {
  const denied = await guard("team.manage")
  if (denied) return denied
  const open = await asMember((tx, companyId) => openInvitations(tx, companyId))
  const current = open.find((item) => item.id === id)
  if (!current) return { ok: false, error: "That invitation is no longer open." }
  await asMember((tx, companyId) => revokeInvitation(tx, companyId, id))
  return issueInvitation(current.email, current.role)
}

export async function cancelInvitation(id: string): Promise<{ ok: boolean; error?: string }> {
  const denied = await guard("team.manage")
  if (denied) return denied
  const cancelled = await asMember((tx, companyId) => revokeInvitation(tx, companyId, id))
  if (!cancelled) return { ok: false, error: "That invitation is no longer open." }
  await audit("invite.cancelled", cancelled.email, { role: cancelled.role })
  refreshTeam()
  return { ok: true }
}

export async function changeMemberRole(userId: string, roleValue: string): Promise<{ ok: boolean; error?: string }> {
  const denied = await guard("team.manage")
  if (denied) return denied
  const role = asRole(roleValue)
  if (!role) return { ok: false, error: "Choose a role." }
  try {
    await asMember((tx, companyId) => setMemberRole(tx, companyId, userId, role))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The role could not be changed." }
  }
  refreshTeam()
  revalidatePath("/", "layout")
  return { ok: true }
}

export async function removeTeamMember(userId: string): Promise<{ ok: boolean; error?: string }> {
  const denied = await guard("team.manage")
  if (denied) return denied
  try {
    await asMember((tx, companyId) => removeMember(tx, companyId, userId))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "That person could not be removed." }
  }
  const viewer = await currentViewer()
  if (viewer?.kind === "member" && viewer.userId === userId) {
    const jar = await cookies()
    jar.delete(COMPANY_COOKIE)
    redirect("/rollouts")
  }
  refreshTeam()
  return { ok: true }
}

/** Deletes the company and everything in it. The database checks the role and the typed name again. */
export async function deleteCompanyData(confirm: string): Promise<{ ok: boolean; error?: string }> {
  const denied = await guard("company.delete")
  if (denied) return denied
  const { companyId } = await currentAccess()
  try {
    await asMember((tx) => deleteCompany(tx, companyId, confirm))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The company could not be deleted." }
  }
  await removeCompanyFiles(companyId)
  const jar = await cookies()
  jar.delete(COMPANY_COOKIE)
  jar.delete(SAMPLE_VIEW_COOKIE)
  revalidatePath("/", "layout")
  redirect("/rollouts")
}
