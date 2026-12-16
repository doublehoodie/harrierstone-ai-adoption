import { and, desc, eq, gt, isNull, sql } from "drizzle-orm"
import { companies, dropLinks, uploads, type Source } from "../db/schema"
import { readMapping } from "./data-repo"
import { SOURCE_SPECS } from "./ingest"
import { checkFile, commitFile, companyContext } from "./ingest-run"
import { hashInviteToken } from "./invite-token"
import { can } from "./permissions"
import { fileKind, readTable } from "./read-table"
import { memberCompanies, recordAudit, runAs, type Db, type Tx } from "./repo"

/*
 * File drops: a company's own system sends a file to a private link on a schedule. The link is found
 * by the hash of its secret through the admin connection; the file is then checked and saved as the
 * person who made the link, under row-level security, with the column mapping saved for that kind of file.
 */

/** Vercel refuses request bodies over 4.5 MB, so drops stop at 4 MB. */
export const MAX_DROP_BYTES = 4 * 1024 * 1024
export const DROPS_PER_DAY = 50

export interface DropLink {
  id: string
  source: Source
  label: string
  createdByEmail: string | null
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  revokedByEmail: string | null
}

export async function listDropLinks(tx: Tx, companyId: string): Promise<DropLink[]> {
  const rows = await tx
    .select({
      id: dropLinks.id,
      source: dropLinks.source,
      label: dropLinks.label,
      createdByEmail: dropLinks.createdByEmail,
      createdAt: dropLinks.createdAt,
      lastUsedAt: dropLinks.lastUsedAt,
      revokedAt: dropLinks.revokedAt,
      revokedByEmail: dropLinks.revokedByEmail,
    })
    .from(dropLinks)
    .where(eq(dropLinks.companyId, companyId))
    .orderBy(desc(dropLinks.createdAt))
  return rows.map((row) => ({
    ...row,
    source: row.source as Source,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  }))
}

export async function createDropLink(
  tx: Tx,
  companyId: string,
  input: { source: Source; label: string; tokenHash: string; createdBy: string; createdByEmail: string | null },
): Promise<string> {
  const [row] = await tx
    .insert(dropLinks)
    .values({ companyId, ...input })
    .returning({ id: dropLinks.id })
  return row.id
}

/** Returns the revoked link's label, or null when it was not found or already revoked. */
export async function revokeDropLink(tx: Tx, companyId: string, id: string, email: string | null): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const rows = await tx
    .update(dropLinks)
    .set({ revokedAt: new Date(), revokedByEmail: email })
    .where(and(eq(dropLinks.companyId, companyId), eq(dropLinks.id, id), isNull(dropLinks.revokedAt)))
    .returning({ label: dropLinks.label })
  return rows[0]?.label ?? null
}

export interface DropFiles {
  pathFor: (companyId: string, fileName: string) => string
  save: (path: string, bytes: Uint8Array, fileName: string) => Promise<boolean>
  remove: (paths: string[]) => Promise<void>
}

export interface DropResult {
  status: number
  body: {
    ok: boolean
    error?: string
    upload?: string
    rows_read?: number
    values_saved?: number
    errors?: { row: number; message: string }[]
    more_errors?: number
    warnings?: string[]
  }
}

const fail = (status: number, error: string): DropResult => ({ status, body: { ok: false, error } })

/** Receives one dropped file. Everything a sender can get wrong comes back as a plain message, with row numbers for file errors. */
export async function receiveDrop(db: Db, files: DropFiles, input: { token: string; fileName: string; bytes: Uint8Array; today: string }): Promise<DropResult> {
  if (input.token.length < 32) return fail(404, "This drop link doesn't exist or was revoked.")
  const [link] = await db
    .select({
      id: dropLinks.id,
      companyId: dropLinks.companyId,
      source: dropLinks.source,
      createdBy: dropLinks.createdBy,
      createdByEmail: dropLinks.createdByEmail,
      revokedAt: dropLinks.revokedAt,
      pausedAt: companies.accessPausedAt,
    })
    .from(dropLinks)
    .innerJoin(companies, eq(companies.id, dropLinks.companyId))
    .where(eq(dropLinks.tokenHash, hashInviteToken(input.token)))
  if (!link || link.revokedAt) return fail(404, "This drop link doesn't exist or was revoked.")
  if (link.pausedAt) return fail(403, "This company's access to HarrierStone is paused. Ask HarrierStone to restore it.")
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(uploads)
    .where(and(eq(uploads.dropLinkId, link.id), gt(uploads.createdAt, sql`now() - interval '1 day'`)))
  if (count >= DROPS_PER_DAY) return fail(429, `This link has received ${DROPS_PER_DAY} files in the last day. Try again tomorrow.`)

  const actor = { userId: link.createdBy }
  const memberships = await runAs(db, actor, (tx) => memberCompanies(tx))
  const role = memberships.find((item) => item.id === link.companyId)?.role ?? null
  if (!can(role, "data.upload")) return fail(403, "The person who made this link can no longer upload files. Ask an owner for a new link.")

  const source = link.source as Source
  const fileName = (input.fileName.trim() || `${source}.csv`).slice(0, 200)
  if (!fileKind(fileName)) return fail(415, "Send a .csv or .xlsx file, and name it with ?name=, such as ?name=usage.csv.")
  if (input.bytes.byteLength === 0) return fail(400, "The file is empty.")
  if (input.bytes.byteLength > MAX_DROP_BYTES) return fail(413, "Files sent to a drop link can be at most 4 MB. Split it by week or month.")

  const read = await readTable(fileName, input.bytes)
  let stored: string | null = null
  const result = await runAs(db, actor, async (tx) => {
    const company = await companyContext(tx, link.companyId, input.today)
    const saved = await readMapping(tx, link.companyId, source)
    const base = { source, fileName, via: "drop" as const, dropLinkId: link.id, uploadedBy: link.createdBy, uploadedByEmail: link.createdByEmail, rememberMapping: false }
    const empty = { facts: [], roster: [], moreErrors: 0, warnings: [], rowsRead: 0, personLevel: false, weeks: [] }
    if (!read.ok || !saved) {
      const message = !read.ok
        ? read.error
        : `No column mapping is saved for ${SOURCE_SPECS[source].label.toLowerCase()} files yet. Upload one on the Data page first, so drops know which column is which.`
      const check = { ...empty, errors: [{ row: 1, message }], rowsRead: read.ok ? read.table.rows.length : 0 }
      const { uploadId } = await commitFile(tx, link.companyId, company, { ...base, storagePath: null, mapping: saved ?? {}, check })
      return { uploadId, check, failed: true, storagePath: null as string | null }
    }
    const check = checkFile(source, read.table, saved, company)
    const storagePath = check.personLevel ? null : files.pathFor(link.companyId, fileName)
    if (storagePath && !(await files.save(storagePath, input.bytes, fileName))) throw new Error("File not stored")
    stored = storagePath
    const { uploadId, failed } = await commitFile(tx, link.companyId, company, { ...base, storagePath, mapping: saved, check })
    await recordAudit(tx, link.companyId, failed ? "data.drop_failed" : "data.dropped", fileName, {
      source: SOURCE_SPECS[source].label,
      rows: check.rowsRead,
    })
    return { uploadId, check, failed, storagePath }
  }).catch(async (error: unknown) => {
    // The upload record was not written, so the stored copy would belong to nothing.
    if (stored) await files.remove([stored])
    throw error
  })
  await db.update(dropLinks).set({ lastUsedAt: new Date() }).where(eq(dropLinks.id, link.id))

  const { check } = result
  if (result.failed) {
    return {
      status: 422,
      body: { ok: false, error: "The file has errors, so nothing was saved. Fix them and send it again.", upload: result.uploadId, rows_read: check.rowsRead, errors: check.errors, more_errors: check.moreErrors },
    }
  }
  return {
    status: 200,
    body: { ok: true, upload: result.uploadId, rows_read: check.rowsRead, values_saved: source === "roster" ? check.roster.length : check.facts.length, warnings: check.warnings },
  }
}
