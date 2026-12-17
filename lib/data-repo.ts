import { and, desc, eq, isNull, sql } from "drizzle-orm"
import { sourceMappings, uploads, weeklyFacts, type Source } from "../db/schema"
import type { StoredFact } from "./facts"
import type { FactRow, Mapping } from "./ingest"
import { allRows, type Tx } from "./repo"

/*
 * Reads and writes for uploads, column mappings and weekly facts. Every call runs inside runAs,
 * so row-level security decides which company's rows it sees and whether the caller may write.
 */

export interface UploadRecord {
  id: string
  source: Source
  fileName: string
  storagePath: string | null
  via: string
  rowsRead: number
  factsSaved: number
  warnings: string[]
  detail: Record<string, unknown>
  uploadedByEmail: string | null
  createdAt: string
  rolledBackAt: string | null
  rolledBackByEmail: string | null
  status: "saved" | "failed"
  errors: { row: number; message: string }[]
  dropLinkId: string | null
  connectionId: string | null
  originalDeletedAt: string | null
}

function toRecord(row: typeof uploads.$inferSelect): UploadRecord {
  return {
    id: row.id,
    source: row.source as Source,
    fileName: row.fileName,
    storagePath: row.storagePath,
    via: row.via,
    rowsRead: row.rowsRead,
    factsSaved: row.factsSaved,
    warnings: Array.isArray(row.warnings) ? (row.warnings as string[]) : [],
    detail: (row.detail ?? {}) as Record<string, unknown>,
    uploadedByEmail: row.uploadedByEmail,
    createdAt: row.createdAt.toISOString(),
    rolledBackAt: row.rolledBackAt?.toISOString() ?? null,
    rolledBackByEmail: row.rolledBackByEmail,
    status: row.status === "failed" ? "failed" : "saved",
    errors: Array.isArray(row.errors) ? (row.errors as { row: number; message: string }[]) : [],
    dropLinkId: row.dropLinkId,
    connectionId: row.connectionId,
    originalDeletedAt: row.originalDeletedAt?.toISOString() ?? null,
  }
}

/** The facts in force: for each week, team, metric and tool, the newest upload that is not rolled back. */
export async function currentFacts(tx: Tx, companyId: string): Promise<StoredFact[]> {
  const result = await tx.execute(sql`
    select distinct on (f.week, f.team, f.metric, f.tool)
      f.week::text as week, f.team, f.metric, f.tool, f.value::float8 as value, f.n, f.source, f.upload_id as "uploadId"
    from public.weekly_facts f
    join public.uploads u on u.id = f.upload_id
    where f.company_id = ${companyId} and u.rolled_back_at is null
    order by f.week, f.team, f.metric, f.tool, u.created_at desc, f.id desc
  `)
  return allRows<StoredFact & { n: number | string | null }>(result).map((row) => ({ ...row, value: Number(row.value), n: row.n == null ? null : Number(row.n) }))
}

/** Facts in force for some weeks, with the file each came from. Used to say what a new file would replace. */
export async function currentFactsWithFiles(
  tx: Tx,
  companyId: string,
  source: Source,
  weeks: string[],
): Promise<{ week: string; team: string; metric: string; tool: string; uploadId: string; fileName: string; createdAt: string }[]> {
  if (weeks.length === 0) return []
  const result = await tx.execute(sql`
    select distinct on (f.week, f.team, f.metric, f.tool)
      f.week::text as week, f.team, f.metric, f.tool, u.id as "uploadId", u.file_name as "fileName", u.created_at::text as "createdAt"
    from public.weekly_facts f
    join public.uploads u on u.id = f.upload_id
    where f.company_id = ${companyId} and f.source = ${source} and u.rolled_back_at is null
      and f.week = any(${`{${weeks.join(",")}}`}::date[])
    order by f.week, f.team, f.metric, f.tool, u.created_at desc, f.id desc
  `)
  return allRows(result)
}

export async function readMapping(tx: Tx, companyId: string, source: Source): Promise<Mapping | null> {
  const [row] = await tx
    .select({ mapping: sourceMappings.mapping })
    .from(sourceMappings)
    .where(and(eq(sourceMappings.companyId, companyId), eq(sourceMappings.source, source)))
  return row ? (row.mapping as Mapping) : null
}

export async function saveMapping(tx: Tx, companyId: string, source: Source, mapping: Mapping): Promise<void> {
  await tx
    .insert(sourceMappings)
    .values({ companyId, source, mapping, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [sourceMappings.companyId, sourceMappings.source], set: { mapping, updatedAt: new Date() } })
}

export interface NewUpload {
  source: Source
  fileName: string
  storagePath: string | null
  via?: "app" | "drop" | "sync" | "checkin"
  rowsRead: number
  mapping: Mapping
  warnings: string[]
  detail?: Record<string, unknown>
  uploadedBy: string
  uploadedByEmail: string | null
  /** A failed file drop: recorded with its row errors and no values. */
  status?: "saved" | "failed"
  errors?: { row: number; message: string }[]
  dropLinkId?: string | null
  /** The connection whose sync saved it. */
  connectionId?: string | null
}

/** Records the upload and writes its facts in the caller's transaction. Returns the upload's ID. */
export async function saveUpload(tx: Tx, companyId: string, input: NewUpload, facts: FactRow[]): Promise<string> {
  const [row] = await tx
    .insert(uploads)
    .values({
      companyId,
      source: input.source,
      fileName: input.fileName.slice(0, 200),
      storagePath: input.storagePath,
      via: input.via ?? "app",
      rowsRead: input.rowsRead,
      factsSaved: facts.length,
      mapping: input.mapping,
      warnings: input.warnings,
      detail: input.detail ?? {},
      uploadedBy: input.uploadedBy,
      uploadedByEmail: input.uploadedByEmail,
      status: input.status ?? "saved",
      errors: input.errors ?? [],
      dropLinkId: input.dropLinkId ?? null,
      connectionId: input.connectionId ?? null,
    })
    .returning({ id: uploads.id })
  const uploadId = row.id
  for (let start = 0; start < facts.length; start += 1000) {
    const chunk = facts.slice(start, start + 1000)
    await tx.insert(weeklyFacts).values(
      chunk.map((fact) => ({
        companyId,
        uploadId,
        week: fact.week,
        team: fact.team,
        metric: fact.metric,
        tool: fact.tool,
        value: fact.value,
        n: fact.n,
        source: input.source,
      })),
    )
  }
  return uploadId
}

export async function listUploads(tx: Tx, companyId: string, limit = 100): Promise<UploadRecord[]> {
  const rows = await tx.select().from(uploads).where(eq(uploads.companyId, companyId)).orderBy(desc(uploads.createdAt)).limit(limit)
  return rows.map(toRecord)
}

export async function readUpload(tx: Tx, companyId: string, id: string): Promise<UploadRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const [row] = await tx.select().from(uploads).where(and(eq(uploads.companyId, companyId), eq(uploads.id, id)))
  return row ? toRecord(row) : null
}

/** The newest roster upload still in force, if any. */
export async function latestRosterUpload(tx: Tx, companyId: string): Promise<UploadRecord | null> {
  const [row] = await tx
    .select()
    .from(uploads)
    .where(and(eq(uploads.companyId, companyId), eq(uploads.source, "roster"), eq(uploads.status, "saved"), isNull(uploads.rolledBackAt)))
    .orderBy(desc(uploads.createdAt))
    .limit(1)
  return row ? toRecord(row) : null
}

/** Marks the upload rolled back. Its facts stay stored but stop counting. Returns false when it was already rolled back. */
export async function markRolledBack(tx: Tx, companyId: string, id: string, email: string | null): Promise<boolean> {
  const updated = await tx
    .update(uploads)
    .set({ rolledBackAt: new Date(), rolledBackByEmail: email })
    .where(and(eq(uploads.companyId, companyId), eq(uploads.id, id), eq(uploads.status, "saved"), isNull(uploads.rolledBackAt)))
    .returning({ id: uploads.id })
  return updated.length > 0
}

/** Kinds of file with a saved column mapping: the ones a drop link can receive. */
export async function mappedSources(tx: Tx, companyId: string): Promise<Source[]> {
  const rows = await tx.select({ source: sourceMappings.source }).from(sourceMappings).where(eq(sourceMappings.companyId, companyId))
  return rows.map((row) => row.source as Source)
}
