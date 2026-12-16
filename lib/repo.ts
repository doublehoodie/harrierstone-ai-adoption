import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"
import { ROLES, SAMPLE_COMPANY_ID, SAMPLE_COMPANY_NAME, auditLog, companies, invitations, memberships, studies, workspaces, type Role } from "../db/schema"
import { stripFactRows } from "./facts"
import type { Study } from "./types"
import type { Workspace } from "./workspace"

/**
 * Database reads and writes. No session or Next.js code here, so tests run it against PGlite.
 * Request code goes through runAs, which switches to Supabase's anon or authenticated role so
 * row-level security applies. Only seedSample and createCompany use the admin connection directly.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<PgQueryResultHKT, any>
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

/** Who a request acts as. No user ID means a visitor or guest: the anon role, sample only. */
export interface Actor {
  userId: string | null
}

export { ROLES, SAMPLE_COMPANY_ID, SAMPLE_COMPANY_NAME, type Role }

export async function runAs<T>(db: Db, actor: Actor, work: (tx: Tx) => Promise<T>): Promise<T> {
  const role = actor.userId ? "authenticated" : "anon"
  const claims = JSON.stringify(actor.userId ? { sub: actor.userId, role } : { role })
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('role', ${role}, true), set_config('request.jwt.claims', ${claims}, true)`)
    return work(tx)
  })
}

/** The companies the signed-in user belongs to, with their role in each. Never the sample. */
export async function memberCompanies(tx: Tx): Promise<{ id: string; name: string; role: Role }[]> {
  const rows = await tx
    .select({ id: companies.id, name: companies.name, role: memberships.role })
    .from(companies)
    .innerJoin(memberships, eq(memberships.companyId, companies.id))
    .where(and(eq(companies.isSample, false), sql`${memberships.userId} = (select auth.uid())`))
    .orderBy(companies.createdAt)
  return rows.map((row) => ({ ...row, role: row.role as Role }))
}

/** Owners only (row-level security). Keeps the companies table in step with the name in Settings. */
/** Names of the caller's companies that HarrierStone has paused. They are hidden everywhere else. */
export async function pausedCompanyNames(tx: Tx): Promise<string[]> {
  const result = await tx.execute(sql`select name from public.my_paused_companies()`)
  return allRows<{ name: string }>(result).map((row) => row.name)
}

export async function renameCompany(tx: Tx, companyId: string, name: string): Promise<void> {
  await tx.update(companies).set({ name }).where(eq(companies.id, companyId))
}

export async function companyIsSample(tx: Tx, companyId: string): Promise<boolean> {
  const [row] = await tx.select({ isSample: companies.isSample }).from(companies).where(eq(companies.id, companyId))
  return row?.isSample === true
}

export async function readStudies(tx: Tx, companyId: string): Promise<Study[]> {
  const rows = await tx.select({ doc: studies.doc }).from(studies).where(eq(studies.companyId, companyId))
  return rows.map((row) => row.doc as Study)
}

export async function readStudy(tx: Tx, companyId: string, id: string): Promise<Study | null> {
  const [row] = await tx
    .select({ doc: studies.doc })
    .from(studies)
    .where(and(eq(studies.id, id), eq(studies.companyId, companyId)))
  return row ? (row.doc as Study) : null
}

/** Updates the study in place, or adds it to the company. Row-level security refuses other companies. */
export async function writeStudy(tx: Tx, companyId: string, study: Study): Promise<void> {
  const values = { name: study.name || "Study", tool: study.tool || "", doc: stripFactRows(study), updatedAt: new Date() }
  const updated = await tx
    .update(studies)
    .set(values)
    .where(and(eq(studies.id, study.id), eq(studies.companyId, companyId)))
    .returning({ id: studies.id })
  if (updated.length > 0) return
  await tx.insert(studies).values({ id: study.id, companyId, ...values })
}

export async function deleteStudyRow(tx: Tx, companyId: string, id: string): Promise<void> {
  await tx.delete(studies).where(and(eq(studies.id, id), eq(studies.companyId, companyId)))
}

export async function readWorkspace(tx: Tx, companyId: string): Promise<Partial<Workspace> | null> {
  const [row] = await tx.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.companyId, companyId))
  return row ? (row.settings as Partial<Workspace>) : null
}

/** Saves settings. The usage count and sample flag are not settings, so they are never stored. */
export async function writeWorkspace(tx: Tx, companyId: string, workspace: Workspace): Promise<void> {
  const { kestrelTokensUsed: _used, sample: _sample, ...settings } = workspace
  const values = { settings, calendarToken: workspace.calendarToken, updatedAt: new Date() }
  await tx
    .insert(workspaces)
    .values({ companyId, ...values })
    .onConflictDoUpdate({ target: workspaces.companyId, set: values })
}

/** postgres-js returns rows as an array, PGlite as { rows }. */
export function allRows<T>(result: unknown): T[] {
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] } | null)?.rows
  return (rows ?? []) as T[]
}

function firstRow<T>(result: unknown): T | undefined {
  return allRows<T>(result)[0]
}

/** Postgres raises a plain-language message from the auth functions. Pass it on, and nothing else. */
export function databaseMessage(error: unknown): string | null {
  const seen = new Set<unknown>()
  let current: unknown = error
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current)
    const record = current as { code?: unknown; message?: unknown; cause?: unknown }
    if (typeof record.code === "string" && ["42501", "P0002", "22023", "23514"].includes(record.code) && typeof record.message === "string") {
      return record.message
    }
    current = record.cause
  }
  return null
}

export interface Member {
  userId: string
  email: string
  role: Role
  joinedAt: string
  lastSignInAt: string | null
}

export async function companyMembers(tx: Tx, companyId: string): Promise<Member[]> {
  const result = await tx.execute(sql`select * from public.company_members(${companyId}::uuid)`)
  return allRows<{ user_id: string; email: string | null; role: string; joined_at: string | Date; last_sign_in_at: string | Date | null }>(result).map((row) => ({
    userId: row.user_id,
    email: row.email ?? "",
    role: row.role as Role,
    joinedAt: new Date(row.joined_at).toISOString(),
    lastSignInAt: row.last_sign_in_at ? new Date(row.last_sign_in_at).toISOString() : null,
  }))
}

export async function setMemberRole(tx: Tx, companyId: string, userId: string, role: Role): Promise<void> {
  await tx.execute(sql`select public.set_member_role(${companyId}::uuid, ${userId}::uuid, ${role})`)
}

export async function removeMember(tx: Tx, companyId: string, userId: string): Promise<void> {
  await tx.execute(sql`select public.remove_member(${companyId}::uuid, ${userId}::uuid)`)
}

export interface Invitation {
  id: string
  email: string
  role: Role
  invitedByEmail: string | null
  createdAt: string
  expiresAt: string
}

/** Open invitations: not accepted, not cancelled, not expired. Owners only (row-level security). */
export async function openInvitations(tx: Tx, companyId: string): Promise<Invitation[]> {
  const rows = await tx
    .select()
    .from(invitations)
    .where(and(eq(invitations.companyId, companyId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), sql`${invitations.expiresAt} > now()`))
    .orderBy(desc(invitations.createdAt))
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role as Role,
    invitedByEmail: row.invitedByEmail,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }))
}

export async function createInvitation(
  tx: Tx,
  input: { companyId: string; email: string; role: Role; tokenHash: string; invitedBy: string; invitedByEmail: string | null; expiresAt: Date },
): Promise<string> {
  const [row] = await tx
    .insert(invitations)
    .values({ ...input, email: input.email.toLowerCase() })
    .returning({ id: invitations.id })
  return row.id
}

/** Cancels an open invitation. Returns false when there was nothing to cancel. */
export async function revokeInvitation(tx: Tx, companyId: string, id: string): Promise<{ email: string; role: Role } | null> {
  const [row] = await tx
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(and(eq(invitations.id, id), eq(invitations.companyId, companyId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
    .returning({ email: invitations.email, role: invitations.role })
  return row ? { email: row.email, role: row.role as Role } : null
}

export interface InvitationPreview {
  companyName: string
  role: Role
  email: string
  state: "open" | "accepted" | "expired" | "revoked"
}

export async function invitationPreview(tx: Tx, tokenHash: string): Promise<InvitationPreview | null> {
  const result = await tx.execute(sql`select * from public.invitation_preview(${tokenHash})`)
  const row = firstRow<{ company_name: string; role: string; email: string; state: string }>(result)
  return row ? { companyName: row.company_name, role: row.role as Role, email: row.email, state: row.state as InvitationPreview["state"] } : null
}

export async function acceptInvitation(tx: Tx, tokenHash: string): Promise<string> {
  const result = await tx.execute(sql`select public.accept_invitation(${tokenHash}) as company_id`)
  const id = firstRow<{ company_id: string }>(result)?.company_id
  if (!id) throw new Error("This invitation is no longer valid.")
  return id
}

export async function recordAudit(tx: Tx, companyId: string, action: string, target: string | null, detail: Record<string, unknown> = {}): Promise<void> {
  await tx.execute(sql`select public.record_audit(${companyId}::uuid, ${action}, ${target}, ${JSON.stringify(detail)}::jsonb)`)
}

export async function recordSignIn(tx: Tx, method: string): Promise<void> {
  await tx.execute(sql`select public.record_sign_in(${method})`)
}

export interface AuditEntry {
  id: number
  actorEmail: string | null
  action: string
  target: string | null
  detail: Record<string, unknown>
  at: string
}

/** The newest entries first. Owners only (row-level security). */
export async function readAudit(tx: Tx, companyId: string, limit = 200, before?: number): Promise<AuditEntry[]> {
  const rows = await tx
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.companyId, companyId), before ? sql`${auditLog.id} < ${before}` : undefined))
    .orderBy(desc(auditLog.id))
    .limit(limit)
  return rows.map((row) => ({
    id: row.id,
    actorEmail: row.actorEmail,
    action: row.action,
    target: row.target,
    detail: (row.detail ?? {}) as Record<string, unknown>,
    at: row.at.toISOString(),
  }))
}

export async function deleteCompany(tx: Tx, companyId: string, confirm: string): Promise<void> {
  await tx.execute(sql`select public.delete_company(${companyId}::uuid, ${confirm})`)
}

export async function calendarWorkspace(tx: Tx, token: string): Promise<Partial<Workspace> | null> {
  const result = await tx.execute(sql`select public.calendar_workspace(${token}) as settings`)
  return firstRow<{ settings: Partial<Workspace> | null }>(result)?.settings ?? null
}

export async function assistantTokens(tx: Tx, companyId: string, actorKey: string): Promise<number> {
  const result = await tx.execute(sql`select public.assistant_tokens(${companyId}::uuid, ${actorKey}) as tokens`)
  return Number(firstRow<{ tokens: string | number }>(result)?.tokens ?? 0)
}

export async function addAssistantTokens(tx: Tx, companyId: string, actorKey: string, tokens: number): Promise<number> {
  const result = await tx.execute(
    sql`select public.add_assistant_tokens(${companyId}::uuid, ${actorKey}, ${Math.round(tokens)}::integer) as tokens`,
  )
  return Number(firstRow<{ tokens: string | number }>(result)?.tokens ?? 0)
}

/** Admin only. Replaces the Sample company's studies and workspace in one transaction. */
export async function seedSample(db: Db, sampleStudies: Study[], workspace: Workspace, name: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(companies)
      .values({ id: SAMPLE_COMPANY_ID, name, isSample: true })
      .onConflictDoUpdate({ target: companies.id, set: { name, isSample: true } })
    await tx.delete(studies).where(eq(studies.companyId, SAMPLE_COMPANY_ID))
    for (const study of sampleStudies) {
      await tx.insert(studies).values({ id: study.id, companyId: SAMPLE_COMPANY_ID, name: study.name, tool: study.tool, doc: study })
    }
    const { kestrelTokensUsed: _used, sample: _sample, ...settings } = workspace
    await tx
      .insert(workspaces)
      .values({ companyId: SAMPLE_COMPANY_ID, settings, calendarToken: null })
      .onConflictDoUpdate({ target: workspaces.companyId, set: { settings, calendarToken: null, updatedAt: new Date() } })
  })
}

/** Admin only. A real company with an empty workspace, and its first owner when one is given. */
export async function createCompany(db: Db, input: { name: string; ownerUserId?: string | null; workspace: Workspace }): Promise<string> {
  return db.transaction(async (tx) => {
    const [company] = await tx.insert(companies).values({ name: input.name }).returning({ id: companies.id })
    if (input.ownerUserId) await tx.insert(memberships).values({ companyId: company.id, userId: input.ownerUserId, role: "owner" })
    const { kestrelTokensUsed: _used, sample: _sample, ...settings } = input.workspace
    await tx.insert(workspaces).values({ companyId: company.id, settings, calendarToken: null })
    return company.id
  })
}

/** Admin only. Every real company with its member count, for the admin page. */
export async function allCompanies(db: Db): Promise<{ id: string; name: string; members: number; createdAt: string }[]> {
  const rows = await db
    .select({ id: companies.id, name: companies.name, createdAt: companies.createdAt, members: sql<number>`(select count(*) from ${memberships} m where m.company_id = ${companies.id})` })
    .from(companies)
    .where(eq(companies.isSample, false))
    .orderBy(desc(companies.createdAt))
  return rows.map((row) => ({ id: row.id, name: row.name, members: Number(row.members), createdAt: row.createdAt.toISOString() }))
}

/** Admin only. An owner invitation for a new client company, recorded in its audit log. */
export async function adminInvite(
  db: Db,
  input: { companyId: string; email: string; role: Role; tokenHash: string; invitedByEmail: string; expiresAt: Date },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(invitations).values({ ...input, email: input.email.toLowerCase(), invitedBy: null })
    await tx.insert(auditLog).values({
      companyId: input.companyId,
      actorEmail: input.invitedByEmail,
      action: "invite.sent",
      target: input.email.toLowerCase(),
      detail: { role: input.role, by: "HarrierStone" },
    })
  })
}

/** Admin only. Moves every membership from one user ID to another (the Stage 1 stand-in to a real account). */
export async function moveMemberships(db: Db, fromUserId: string, toUserId: string): Promise<number> {
  const moved = await db.update(memberships).set({ userId: toUserId }).where(eq(memberships.userId, fromUserId)).returning({ id: memberships.companyId })
  return moved.length
}
