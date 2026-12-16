import { database } from "@/lib/db"
import { dueConnections } from "@/lib/connector/store"
import { connectorKey, hasConnectorKey } from "@/lib/connector/secret-box"
import { realDeps, syncConnection } from "@/lib/connector/sync"
import { removeFiles, stalePending } from "@/lib/file-store"
import { KEEP_PENDING_HOURS, allCompanyIds, cronAuthorized, expireOriginals } from "@/lib/retention"

/*
 * Runs once a day from Vercel Cron (vercel.json), which sends CRON_SECRET as a bearer token.
 * Syncs every connection that is due, then deletes files checked on the Data page but never saved, after a day,
 * and original files after 90 days. Connections left when time runs out are first in line the next day.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

/** Stop starting syncs this long before Vercel's limit, so cleanup still runs. */
const SYNC_BUDGET_MS = 40_000

export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ ok: false }, { status: 401 })
  }
  const started = Date.now()
  const db = database()

  let synced = 0
  let failed = 0
  if (hasConnectorKey()) {
    const deps = realDeps(connectorKey())
    const deadline = started + SYNC_BUDGET_MS
    for (const id of await dueConnections(db, new Date())) {
      if (Date.now() > deadline - 10_000) break
      const outcome = await syncConnection(db, deps, id, "schedule", deadline)
      if (outcome.ok) synced++
      else failed++
    }
  } else {
    console.error("Daily job: CONNECTOR_ENCRYPTION_KEY is not set, so no connection was synced.")
  }

  const now = new Date()
  const originals = await expireOriginals(db, now, removeFiles)
  let pending = 0
  const before = new Date(now.getTime() - KEEP_PENDING_HOURS * 3_600_000)
  for (const companyId of await allCompanyIds(db)) {
    const stale = await stalePending(companyId, before)
    await removeFiles(stale)
    pending += stale.length
  }
  console.log(`Daily job: ${synced} connections synced, ${failed} failed. Cleanup: ${originals} originals past 90 days, ${pending} unsaved files deleted.`)
  return Response.json({ ok: true, synced, failed, originals, pending })
}
