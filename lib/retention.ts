import { and, isNotNull, lt, sql } from "drizzle-orm"
import { companies, uploads } from "../db/schema"
import type { Db } from "./repo"

/*
 * What the daily job keeps and deletes. Uses the admin connection: it works across every company.
 * Values stay; only original files go.
 */

export const KEEP_ORIGINALS_DAYS = 90
export const KEEP_PENDING_HOURS = 24

/** Deletes original files older than 90 days and notes it on each upload. Returns how many were deleted. */
export async function expireOriginals(db: Db, now: Date, remove: (paths: string[]) => Promise<void>): Promise<number> {
  const cutoff = new Date(now.getTime() - KEEP_ORIGINALS_DAYS * 86_400_000)
  const old = await db
    .select({ id: uploads.id, path: uploads.storagePath })
    .from(uploads)
    .where(and(isNotNull(uploads.storagePath), lt(uploads.createdAt, cutoff)))
    .limit(1000)
  if (old.length === 0) return 0
  await remove(old.map((row) => row.path as string))
  await db
    .update(uploads)
    .set({ storagePath: null, originalDeletedAt: now })
    .where(sql`${uploads.id} in (${sql.join(old.map((row) => sql`${row.id}::uuid`), sql`, `)})`)
  return old.length
}

export async function allCompanyIds(db: Db): Promise<string[]> {
  const rows = await db.select({ id: companies.id }).from(companies)
  return rows.map((row) => row.id)
}

/** True when the job's request carries the secret Vercel Cron sends. */
export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header) return false
  const expected = `Bearer ${secret}`
  if (header.length !== expected.length) return false
  let diff = 0
  for (let index = 0; index < header.length; index++) diff |= header.charCodeAt(index) ^ expected.charCodeAt(index)
  return diff === 0
}
