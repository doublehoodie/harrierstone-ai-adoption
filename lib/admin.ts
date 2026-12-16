/*
 * HarrierStone staff's view of client companies, for the admin war room.
 * These run on the admin connection (no row-level security), so they must only be called after
 * the caller is checked as staff. They return counts, dates and account details, never study
 * content, tool names, results or team data: staff see how a client uses HarrierStone, not what is in it.
 */
import { storedConnections } from "./connector/overlay"
import { and, eq, sql } from "drizzle-orm"
import { auditLog, companies, companyAccounts, deletedCompanies, invitations, PLANS, type Plan, type Role } from "../db/schema"
import { rolloutFinished } from "./progress"
import { annualCost, upcomingRenewals } from "./renewals"
import { allRows, type Db, type Tx } from "./repo"
import type { Study } from "./types"
import { normalizeWorkspace, type Workspace } from "./workspace"

export { PLANS, type Plan }

const DAY = 86400000

export interface CompanyAccount {
  plan: Plan
  contractStart: string | null
  contractEnd: string | null
  annualValue: number | null
  invoiceRef: string | null
  notes: string | null
  updatedAt: string | null
  updatedByEmail: string | null
}

export interface AdminMember {
  userId: string
  email: string
  role: Role
  joinedAt: string
  lastSignInAt: string | null
}

export interface AdminInvitation {
  id: string
  email: string
  role: Role
  createdAt: string
  expiresAt: string
}

export type Flag = "no_sign_in" | "stale_invite" | "contract_ending" | "assistant_high" | "paused" | "no_owner_yet"

export interface CompanySummary {
  id: string
  name: string
  createdAt: string
  pausedAt: string | null
  account: CompanyAccount
  owners: string[]
  members: number
  activeMembers: number
  lastSignInAt: string | null
  lastActivityAt: string | null
  openInvitations: number
  studies: { total: number; draft: number; live: number; ended: number }
  tools: number
  toolSpendAnnual: number
  nextRenewal: string | null
  connections: number
  assistantTokens: number
  assistantCap: number
  flags: Flag[]
}

export interface CompanyDetail extends CompanySummary {
  people: AdminMember[]
  invitations: AdminInvitation[]
  weeks: { start: string; signIns: number; changes: number }[]
  activity: { id: number; at: string; actor: string | null; action: string; target: string | null }[]
}

export interface Totals {
  companies: number
  activeMembers: number
  liveStudies: number
  openInvitations: number
  endingSoon: number
  assistantTokens: number
}

function iso(value: string | Date | null | undefined): string | null {
  return value ? new Date(value).toISOString() : null
}

function day(value: string | Date | null | undefined): string | null {
  if (!value) return null
  if (typeof value === "string") return value.slice(0, 10)
  return value.toISOString().slice(0, 10)
}

const DEFAULT_ACCOUNT: CompanyAccount = {
  plan: "trial",
  contractStart: null,
  contractEnd: null,
  annualValue: null,
  invoiceRef: null,
  notes: null,
  updatedAt: null,
  updatedByEmail: null,
}

/** A study's stage. The study itself is read here only to count it; nothing else about it leaves this file. */
function stage(doc: Study): "draft" | "live" | "ended" {
  try {
    if (rolloutFinished(doc)) return "ended"
  } catch {
    // An older study shape: judge by the lock alone.
  }
  return doc.wentLiveAt || doc.design?.locked ? "live" : "draft"
}

/** Actions whose target names something inside the company (a study, a tool). Staff see that it happened, not what. */
const CONTENT_ACTIONS = /^(study|tool|rate|decision|design|connection|calendar_feed|data|drop_link|company\.settings_changed)\b/

async function load(db: Db, only: string | null, today: string, cap = 0): Promise<CompanySummary[]> {
  const where = only ? sql`and c.id = ${only}::uuid` : sql``
  const [companyRows, memberRows, inviteRows, studyRows, workspaceRows, tokenRows, activityRows, liveRows] = await Promise.all([
    db.execute(sql`
      select c.id, c.name, c.created_at, c.access_paused_at, a.plan, a.contract_start, a.contract_end, a.annual_value,
        a.invoice_ref, a.notes, a.updated_at, a.updated_by_email
      from public.companies c left join public.company_accounts a on a.company_id = c.id
      where not c.is_sample ${where} order by c.created_at desc`),
    db.execute(sql`
      select m.company_id, m.user_id, m.role, m.created_at, u.email, u.last_sign_in_at
      from public.memberships m join public.companies c on c.id = m.company_id left join auth.users u on u.id = m.user_id
      where not c.is_sample ${where} order by m.created_at`),
    db.execute(sql`
      select i.id, i.company_id, i.email, i.role, i.created_at, i.expires_at
      from public.invitations i join public.companies c on c.id = i.company_id
      where not c.is_sample and i.accepted_at is null and i.revoked_at is null and i.expires_at > now() ${where}
      order by i.created_at desc`),
    db.execute(sql`
      select s.company_id, s.doc
      from public.studies s join public.companies c on c.id = s.company_id where not c.is_sample ${where}`),
    db.execute(sql`
      select w.company_id, jsonb_build_object('investments', w.settings->'investments', 'connections', w.settings->'connections') as settings
      from public.workspaces w join public.companies c on c.id = w.company_id where not c.is_sample ${where}`),
    db.execute(sql`
      select u.company_id, u.tokens from public.assistant_usage u join public.companies c on c.id = u.company_id
      where not c.is_sample and u.actor = 'company' ${where}`),
    db.execute(sql`
      select l.company_id, max(l.at) as last_at from public.audit_log l join public.companies c on c.id = l.company_id
      where not c.is_sample ${where} group by l.company_id`),
    db.execute(sql`
      select k.company_id, count(*)::int as live from public.connections k join public.companies c on c.id = k.company_id
      where not c.is_sample and k.disconnected_at is null ${where} group by k.company_id`),
  ])

  const now = Date.now()
  return allRows<Record<string, unknown>>(companyRows).map((row) => {
    const id = String(row.id)
    const members = allRows<Record<string, unknown>>(memberRows).filter((item) => item.company_id === id)
    const invites = allRows<Record<string, unknown>>(inviteRows).filter((item) => item.company_id === id)
    const studyDocs = allRows<{ company_id: string; doc: Study }>(studyRows).filter((item) => item.company_id === id)
    const settings = allRows<{ company_id: string; settings: Partial<Workspace> }>(workspaceRows).find((item) => item.company_id === id)?.settings
    const workspace = normalizeWorkspace({ ...(settings ?? {}) } as Partial<Workspace>)
    const tools = workspace.investments.filter((tool) => !tool.archived)
    const tokens = Number(allRows<{ company_id: string; tokens: number }>(tokenRows).find((item) => item.company_id === id)?.tokens ?? 0)
    const lastActivity = allRows<{ company_id: string; last_at: string | Date }>(activityRows).find((item) => item.company_id === id)?.last_at
    const signIns = members.map((item) => iso(item.last_sign_in_at as string | null)).filter((value): value is string => Boolean(value)).sort()
    const lastSignInAt = signIns.at(-1) ?? null
    const stages = studyDocs.map((item) => stage(item.doc))
    const account: CompanyAccount = row.plan
      ? {
          plan: row.plan as Plan,
          contractStart: day(row.contract_start as string | null),
          contractEnd: day(row.contract_end as string | null),
          annualValue: row.annual_value == null ? null : Number(row.annual_value),
          invoiceRef: (row.invoice_ref as string | null) ?? null,
          notes: (row.notes as string | null) ?? null,
          updatedAt: iso(row.updated_at as string | null),
          updatedByEmail: (row.updated_by_email as string | null) ?? null,
        }
      : DEFAULT_ACCOUNT
    const summary: CompanySummary = {
      id,
      name: String(row.name),
      createdAt: iso(row.created_at as string)!,
      pausedAt: iso(row.access_paused_at as string | null),
      account,
      owners: members.filter((item) => item.role === "owner").map((item) => String(item.email ?? "")),
      members: members.length,
      activeMembers: signIns.filter((value) => now - Date.parse(value) <= 30 * DAY).length,
      lastSignInAt,
      lastActivityAt: iso(lastActivity ?? null),
      openInvitations: invites.length,
      studies: {
        total: stages.length,
        draft: stages.filter((value) => value === "draft").length,
        live: stages.filter((value) => value === "live").length,
        ended: stages.filter((value) => value === "ended").length,
      },
      tools: tools.length,
      toolSpendAnnual: tools.reduce((total, tool) => total + (tool.billing ? annualCost(tool.billing, tool.seats) : tool.costAnnual || 0), 0),
      nextRenewal: upcomingRenewals(tools, today)[0]?.date ?? null,
      // Live connections from their table, plus contracts kept in the workspace. The old demo flags don't count.
      connections:
        Number(allRows<{ company_id: string; live: number }>(liveRows).find((item) => item.company_id === id)?.live ?? 0) +
        Object.entries(storedConnections(workspace.connections)).filter(([, connection]) => connection?.connected).length,
      assistantTokens: tokens,
      assistantCap: cap,
      flags: [],
    }
    summary.flags = flagsFor(summary, invites.map((item) => iso(item.created_at as string)!), today)
    return summary
  })
}

/** What needs a look. Days are counted from now; contract dates from today's date. */
export function flagsFor(company: CompanySummary, inviteDates: string[], today: string, now = Date.now()): Flag[] {
  const flags: Flag[] = []
  if (company.pausedAt) flags.push("paused")
  if (company.members === 0) flags.push("no_owner_yet")
  else if (!company.lastSignInAt || now - Date.parse(company.lastSignInAt) > 14 * DAY) flags.push("no_sign_in")
  if (inviteDates.some((value) => now - Date.parse(value) > 7 * DAY)) flags.push("stale_invite")
  if (company.account.contractEnd && company.account.plan !== "ended") {
    const left = (Date.parse(company.account.contractEnd) - Date.parse(today)) / DAY
    if (left <= 60) flags.push("contract_ending")
  }
  if (company.assistantCap > 0 && company.assistantTokens / company.assistantCap >= 0.8) flags.push("assistant_high")
  return flags
}

/** cap: the assistant allowance per company (kestrelTokenCap, passed in so this file stays free of server-only code). */
export async function adminCompanies(db: Db, today: string, cap = 0): Promise<CompanySummary[]> {
  return load(db, null, today, cap)
}

export function totalsOf(list: CompanySummary[]): Totals {
  return {
    companies: list.length,
    activeMembers: list.reduce((total, company) => total + company.activeMembers, 0),
    liveStudies: list.reduce((total, company) => total + company.studies.live, 0),
    openInvitations: list.reduce((total, company) => total + company.openInvitations, 0),
    endingSoon: list.filter((company) => company.flags.includes("contract_ending")).length,
    assistantTokens: list.reduce((total, company) => total + company.assistantTokens, 0),
  }
}

/** Monday of the week holding this instant, as yyyy-mm-dd (UTC). */
function weekStart(value: Date): string {
  const d = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()))
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

export async function adminCompany(db: Db, companyId: string, today: string, cap = 0): Promise<CompanyDetail | null> {
  const [summary] = await load(db, companyId, today, cap)
  if (!summary) return null
  const [memberRows, inviteRows, weekRows, activityRows] = await Promise.all([
    db.execute(sql`
      select m.user_id, m.role, m.created_at, u.email, u.last_sign_in_at from public.memberships m
      left join auth.users u on u.id = m.user_id where m.company_id = ${companyId}::uuid order by m.created_at`),
    db.execute(sql`
      select id, email, role, created_at, expires_at from public.invitations
      where company_id = ${companyId}::uuid and accepted_at is null and revoked_at is null and expires_at > now() order by created_at desc`),
    db.execute(sql`
      select l.action, l.at from public.audit_log l
      where l.company_id = ${companyId}::uuid and l.at > now() - interval '84 days'`),
    db.execute(sql`
      select id, at, actor_email, action, target from public.audit_log where company_id = ${companyId}::uuid order by at desc, id desc limit 100`),
  ])
  const weeks: CompanyDetail["weeks"] = []
  const thisWeek = new Date(`${weekStart(new Date())}T00:00:00Z`)
  for (let back = 11; back >= 0; back--) {
    weeks.push({ start: new Date(thisWeek.getTime() - back * 7 * DAY).toISOString().slice(0, 10), signIns: 0, changes: 0 })
  }
  for (const row of allRows<{ action: string; at: string | Date }>(weekRows)) {
    const week = weeks.find((item) => item.start === weekStart(new Date(row.at)))
    if (!week) continue
    if (row.action === "auth.sign_in") week.signIns++
    else week.changes++
  }
  return {
    ...summary,
    people: allRows<Record<string, unknown>>(memberRows).map((row) => ({
      userId: String(row.user_id),
      email: String(row.email ?? ""),
      role: row.role as Role,
      joinedAt: iso(row.created_at as string)!,
      lastSignInAt: iso(row.last_sign_in_at as string | null),
    })),
    invitations: allRows<Record<string, unknown>>(inviteRows).map((row) => ({
      id: String(row.id),
      email: String(row.email),
      role: row.role as Role,
      createdAt: iso(row.created_at as string)!,
      expiresAt: iso(row.expires_at as string)!,
    })),
    weeks,
    activity: allRows<Record<string, unknown>>(activityRows).map((row) => {
      const action = String(row.action)
      return {
        id: Number(row.id),
        at: iso(row.at as string)!,
        actor: (row.actor_email as string | null) ?? null,
        action,
        target: CONTENT_ACTIONS.test(action) ? null : ((row.target as string | null) ?? null),
      }
    }),
  }
}

export interface AccountInput {
  plan: Plan
  contractStart: string | null
  contractEnd: string | null
  annualValue: number | null
  invoiceRef: string | null
  notes: string | null
}

/** Saves the account and returns the names of the fields that changed. */
export async function saveCompanyAccount(db: Db, companyId: string, input: AccountInput, staffEmail: string): Promise<string[]> {
  const before = (await load(db, companyId, new Date().toISOString().slice(0, 10)))[0]?.account ?? DEFAULT_ACCOUNT
  const values = {
    plan: input.plan,
    contractStart: input.contractStart,
    contractEnd: input.contractEnd,
    annualValue: input.annualValue == null ? null : String(input.annualValue),
    invoiceRef: input.invoiceRef,
    notes: input.notes,
    updatedAt: new Date(),
    updatedByEmail: staffEmail,
  }
  await db.insert(companyAccounts).values({ companyId, ...values }).onConflictDoUpdate({ target: companyAccounts.companyId, set: values })
  return (Object.keys(input) as (keyof AccountInput)[]).filter((key) => (before[key] ?? null) !== (input[key] ?? null))
}

/** An entry in the company's own audit log, shown to its owners as done by HarrierStone. */
export async function staffAudit(db: Db | Tx, companyId: string, staffEmail: string, action: string, target: string | null, detail: Record<string, unknown> = {}): Promise<void> {
  await db.insert(auditLog).values({ companyId, actorId: null, actorEmail: "HarrierStone", action, target, detail: { ...detail, staff: staffEmail } })
}

export async function setCompanyPaused(db: Db, companyId: string, paused: boolean, staffEmail: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const changed = await tx
      .update(companies)
      .set({ accessPausedAt: paused ? new Date() : null })
      .where(and(eq(companies.id, companyId), eq(companies.isSample, false), paused ? sql`${companies.accessPausedAt} is null` : sql`${companies.accessPausedAt} is not null`))
      .returning({ id: companies.id })
    if (changed.length === 0) return false
    await staffAudit(tx, companyId, staffEmail, paused ? "access.paused" : "access.resumed", null)
    return true
  })
}

export async function staffRevokeInvitation(db: Db, companyId: string, invitationId: string, staffEmail: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const done = await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.id, invitationId), eq(invitations.companyId, companyId), sql`${invitations.acceptedAt} is null and ${invitations.revokedAt} is null`))
      .returning({ email: invitations.email, role: invitations.role })
    if (done.length === 0) return false
    await staffAudit(tx, companyId, staffEmail, "invite.cancelled", done[0].email, { role: done[0].role })
    return true
  })
}

/** Deletes a client company and everything in it. The typed name must match. Keeps only the deletion record. */
export async function staffDeleteCompany(db: Db, companyId: string, confirm: string, staffEmail: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const [company] = await tx.select({ name: companies.name, isSample: companies.isSample }).from(companies).where(eq(companies.id, companyId))
    if (!company || company.isSample) return { ok: false as const, error: "That company no longer exists." }
    if (confirm.trim() !== company.name.trim()) return { ok: false as const, error: `Type ${company.name} to confirm.` }
    await tx.insert(deletedCompanies).values({ companyId, name: company.name, deletedBy: null, deletedByEmail: `HarrierStone (${staffEmail})` })
    await tx.delete(companies).where(eq(companies.id, companyId))
    return { ok: true as const, name: company.name }
  })
}
