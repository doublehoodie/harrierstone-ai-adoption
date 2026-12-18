import { database } from "@/lib/db"
import { runCheckIns } from "@/lib/checkin-store"
import { mailConfigured, sendCheckInEmails } from "@/lib/mail"
import { siteOrigin } from "@/lib/session"
import { dueConnections } from "@/lib/connector/store"
import { connectorKey, hasConnectorKey } from "@/lib/connector/secret-box"
import { realDeps, syncConnection } from "@/lib/connector/sync"
import { removeFiles, stalePending } from "@/lib/file-store"
import { refreshReadings } from "@/lib/readings"
import { KEEP_PENDING_HOURS, allCompanyIds, cronAuthorized, expireOriginals } from "@/lib/retention"

/*
 * Runs once a day from Vercel Cron (vercel.json), which sends CRON_SECRET as a bearer token.
 * Syncs every connection that is due, then runs check-ins (sends due waves and reminders, saves closed waves,
 * deletes old lists), then stores any reading that changed, then deletes files checked on the Data page but never saved, after a day, and original
 * files after 90 days. Work left when time runs out is first in line the next day.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

/** Stop starting syncs this long before Vercel's limit, so check-ins and cleanup still run. */
const SYNC_BUDGET_MS = 30_000
/** Check-ins stop here, leaving time for cleanup. */
const CHECKIN_BUDGET_MS = 48_000
/** Readings stop here. A study left out is picked up when its page is opened, or the next day. */
const READING_BUDGET_MS = 53_000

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
  let checkins = null
  if (hasConnectorKey()) {
    try {
      checkins = await runCheckIns(db, { key: connectorKey(), send: sendCheckInEmails, origin: siteOrigin(), canSend: mailConfigured() }, now, started + CHECKIN_BUDGET_MS)
      if (!mailConfigured()) console.error("Daily job: RESEND_API_KEY or MAIL_FROM is not set, so no check-in email was sent.")
    } catch (error) {
      console.error("Daily job: check-ins failed", error)
    }
  }

  const companyIds = await allCompanyIds(db)
  let readings = 0
  try {
    readings = await refreshReadings(db, companyIds, started + READING_BUDGET_MS)
  } catch (error) {
    console.error("Daily job: readings failed", error)
  }

  const originals = await expireOriginals(db, now, removeFiles)
  let pending = 0
  const before = new Date(now.getTime() - KEEP_PENDING_HOURS * 3_600_000)
  for (const companyId of companyIds) {
    const stale = await stalePending(companyId, before)
    await removeFiles(stale)
    pending += stale.length
  }
  const checkinLine = checkins
    ? ` Check-ins: ${checkins.sent} waves sent, ${checkins.emailed} emails, ${checkins.reminded} reminders, ${checkins.closed} waves closed, ${checkins.purged} addresses deleted.`
    : ""
  console.log(`Daily job: ${synced} connections synced, ${failed} failed.${checkinLine} Readings: ${readings} stored. Cleanup: ${originals} originals past 90 days, ${pending} unsaved files deleted.`)
  return Response.json({ ok: true, synced, failed, checkins, readings, originals, pending })
}
