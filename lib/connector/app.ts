import "server-only"
import { database } from "../db"
import { INVITE_DAYS, newInviteToken, validEmailAddress } from "../invite-token"
import { databaseMessage } from "../repo"
import { currentViewer, requestOrigin } from "../session"
import { asMember, audit, currentAccess } from "../store"
import { liveAdapter } from "./registry"
import { createHttp } from "./http"
import { connectorKey, hasConnectorKey, open } from "./secret-box"
import { connectionForSync, createInvite } from "./store"
import { connectWithKey, realDeps, syncAsFarAsTime, type SyncOutcome, type SyncTrigger } from "./sync"

/*
 * Connector work done for the signed-in member. Callers run guard(...) first; these add who is asking,
 * the encryption key and the audit entries.
 */

type Fail = { ok: false; error: string }

/** Vercel stops a request at 60 seconds on Hobby; a sync started from a page stops a little before. */
const PAGE_SYNC_MS = 45_000

const NO_KEY = "HarrierStone can't store keys on this server yet. Ask HarrierStone to finish connector setup."

export async function connectLive(adapterId: string, key: string): Promise<{ ok: true; connectionId: string; sync: SyncOutcome } | Fail> {
  const adapter = liveAdapter(adapterId)
  if (!adapter) return { ok: false, error: "HarrierStone can't connect to this system yet. Upload its file on the Data page." }
  if (!hasConnectorKey()) return { ok: false, error: NO_KEY }
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to connect." }
  const { companyId } = await currentAccess()
  const deps = realDeps(connectorKey())
  const result = await connectWithKey(database(), deps, {
    companyId,
    adapterId,
    key,
    connectedBy: viewer.userId,
    connectedByEmail: viewer.email,
    via: "app",
  })
  if (!result.ok) return result
  await audit("connection.connected", adapter.name, { method: adapter.method })
  const sync = await syncAsFarAsTime(database(), deps, result.connectionId, "connect", Date.now() + PAGE_SYNC_MS)
  return { ok: true, connectionId: result.connectionId, sync }
}

/** Before disconnecting: the stored key, for an adapter that undoes its side (such as removing an installed app). */
export async function keyForRelease(connectionId: string): Promise<string | null> {
  if (!hasConnectorKey()) return null
  const loaded = await connectionForSync(database(), connectionId)
  if (!loaded?.ciphertext || !liveAdapter(loaded.connection.adapterId)?.disconnect) return null
  try {
    return open(loaded.ciphertext, connectorKey())
  } catch {
    return null
  }
}

/** After disconnecting: removes the app on the system's side. A failure is logged, not shown; the key is already gone. */
export async function releaseOnVendor(adapterId: string, key: string | null): Promise<void> {
  const adapter = liveAdapter(adapterId)
  if (!key || !adapter?.disconnect) return
  try {
    await adapter.disconnect(key, createHttp({ vendor: adapter.vendor, deadline: Date.now() + 15_000 }))
  } catch (error) {
    console.error("Disconnect on the vendor's side failed", adapterId, error)
  }
}

export async function syncNow(connectionId: string, trigger: SyncTrigger): Promise<SyncOutcome> {
  if (!hasConnectorKey()) return { ok: false, valuesSaved: 0, error: NO_KEY, notes: [] }
  return syncAsFarAsTime(database(), realDeps(connectorKey()), connectionId, trigger, Date.now() + PAGE_SYNC_MS)
}

export async function makeInvite(adapterId: string, name: string, email: string): Promise<{ ok: true; url: string } | Fail> {
  const adapter = liveAdapter(adapterId)
  if (!adapter) return { ok: false, error: "HarrierStone can't connect to this system yet." }
  const person = name.trim().slice(0, 120)
  const address = email.trim().toLowerCase()
  if (person.length < 2) return { ok: false, error: "Name the person who will connect." }
  if (!validEmailAddress(address)) return { ok: false, error: "Enter their email." }
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to make a link." }
  const { companyId } = await currentAccess()
  const { token, hash } = newInviteToken()
  try {
    await asMember((tx) =>
      createInvite(tx, companyId, {
        adapterId,
        recipientName: person,
        recipientEmail: address,
        tokenHash: hash,
        createdBy: viewer.userId,
        createdByEmail: viewer.email,
        expiresAt: new Date(Date.now() + INVITE_DAYS_FOR_CONNECT * 86_400_000),
      }),
    )
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The link couldn't be made. Try again." }
  }
  await audit("connection.link_created", adapter.name, { for: person })
  return { ok: true, url: `${await requestOrigin()}/connect/${token}` }
}

/** Connect links last a week, shorter than member invitations (INVITE_DAYS), because they carry an admin's key. */
export const INVITE_DAYS_FOR_CONNECT = Math.min(7, INVITE_DAYS)
