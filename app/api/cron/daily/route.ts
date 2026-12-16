import { database } from "@/lib/db"
import { removeFiles, stalePending } from "@/lib/file-store"
import { KEEP_PENDING_HOURS, allCompanyIds, cronAuthorized, expireOriginals } from "@/lib/retention"

/*
 * Runs once a day from Vercel Cron (vercel.json), which sends CRON_SECRET as a bearer token.
 * Deletes files checked on the Data page but never saved, after a day, and original files after 90 days.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ ok: false }, { status: 401 })
  }
  const now = new Date()
  const db = database()
  const originals = await expireOriginals(db, now, removeFiles)
  let pending = 0
  const before = new Date(now.getTime() - KEEP_PENDING_HOURS * 3_600_000)
  for (const companyId of await allCompanyIds(db)) {
    const stale = await stalePending(companyId, before)
    await removeFiles(stale)
    pending += stale.length
  }
  console.log(`Daily cleanup: ${originals} originals past 90 days, ${pending} unsaved files deleted.`)
  return Response.json({ ok: true, originals, pending })
}
