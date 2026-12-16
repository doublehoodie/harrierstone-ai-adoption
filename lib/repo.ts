import { and, eq, sql } from "drizzle-orm"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"
import { SAMPLE_COMPANY_ID, SAMPLE_COMPANY_NAME, companies, memberships, studies, workspaces } from "../db/schema"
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

export { SAMPLE_COMPANY_ID, SAMPLE_COMPANY_NAME }

export async function runAs<T>(db: Db, actor: Actor, work: (tx: Tx) => Promise<T>): Promise<T> {
  const role = actor.userId ? "authenticated" : "anon"
  const claims = JSON.stringify(actor.userId ? { sub: actor.userId, role } : { role })
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('role', ${role}, true), set_config('request.jwt.claims', ${claims}, true)`)
    return work(tx)
  })
}

/** Non-sample companies the user can see, which are exactly the ones they belong to. */
export async function memberCompanies(tx: Tx): Promise<{ id: string; name: string }[]> {
  return tx
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(eq(companies.isSample, false))
    .orderBy(companies.createdAt)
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
  const values = { name: study.name || "Study", tool: study.tool || "", doc: study, updatedAt: new Date() }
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
function firstRow<T>(result: unknown): T | undefined {
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] } | null)?.rows
  return rows?.[0] as T | undefined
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

/** Admin only. A real company with its first owner and an empty workspace. */
export async function createCompany(db: Db, input: { name: string; ownerUserId: string; workspace: Workspace }): Promise<string> {
  return db.transaction(async (tx) => {
    const [company] = await tx.insert(companies).values({ name: input.name }).returning({ id: companies.id })
    await tx.insert(memberships).values({ companyId: company.id, userId: input.ownerUserId, role: "owner" })
    const { kestrelTokensUsed: _used, sample: _sample, ...settings } = input.workspace
    await tx.insert(workspaces).values({ companyId: company.id, settings, calendarToken: null })
    return company.id
  })
}
