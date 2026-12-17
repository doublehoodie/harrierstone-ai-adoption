import { and, eq, isNull, lt, sql } from "drizzle-orm"
import { connectionInvites, connectionSecrets, connections, syncRuns, type Source } from "../../db/schema"
import { saveUpload } from "../data-repo"
import { addDays, mondayOf, shortDate } from "../dates"
import { can } from "../permissions"
import { memberCompanies, readWorkspace, recordAudit, runAs, type Db } from "../repo"
import type { ConnectionSettings, Discovered, LiveAdapter } from "./adapter"
import { ConnectorError, createHttp, type Http } from "./http"
import { liveAdapter } from "./registry"
import { keyHint, open, seal } from "./secret-box"
import { connectionForSync, readSettings, toConnection } from "./store"

/*
 * The connector framework's runner. Connecting checks the key with the system, seals it and makes the first
 * sync. A sync fetches a window of days, maps it to weekly facts and saves them as an upload of the person who
 * connected, under row-level security. Every run is logged; failures back off and the third in a row marks the
 * connection failing. The daily cron job (Vercel Hobby runs it once a day) syncs whatever is due.
 */

export type SyncTrigger = "schedule" | "manual" | "connect" | "settings"

export interface SyncDeps {
  /** The encryption key (connectorKey()). */
  key: Buffer
  now: () => Date
  /** Builds the HTTP client for one vendor and deadline. Tests pass recorded answers. */
  http: (vendor: string, deadline: number) => Http
}

export function realDeps(key: Buffer): SyncDeps {
  return { key, now: () => new Date(), http: (vendor, deadline) => createHttp({ vendor, deadline }) }
}

/** First sync: this many weeks before the current one, so a baseline fills on day one. */
export const FIRST_SYNC_WEEKS = 26
/** Waits after a failed sync, by failures in a row. On Hobby the daily job only picks them up once a day. */
export const RETRY_HOURS = [1, 6, 24]
export const FAILING_AFTER = 3
/** A run still marked running after this long is treated as dead. */
const STUCK_MS = 10 * 60_000
const ISO = (date: Date) => date.toISOString().slice(0, 10)

export function retryDelayHours(failures: number): number {
  return RETRY_HOURS[Math.min(Math.max(failures, 1), RETRY_HOURS.length) - 1]
}

/**
 * The days to fetch: 26 weeks on a first or full sync, otherwise from a week before the last week covered.
 * With maxWeeks, a longer window stops after that many weeks (partial); the next run carries on from there.
 */
export function syncWindow(
  today: string,
  syncedThrough: string | null,
  full: boolean,
  maxWeeks?: number,
): { from: string; to: string; lastWeek: string; partial: boolean } {
  const currentWeek = mondayOf(today)
  const earliest = addDays(currentWeek, -7 * (FIRST_SYNC_WEEKS - 1))
  const start = full || !syncedThrough ? earliest : addDays(mondayOf(syncedThrough), -7)
  const from = start < earliest ? earliest : start
  if (maxWeeks && maxWeeks > 0) {
    const cut = addDays(from, 7 * maxWeeks)
    if (cut <= currentWeek) return { from, to: cut, lastWeek: addDays(cut, -7), partial: true }
  }
  return { from, to: addDays(today, 1), lastWeek: currentWeek, partial: false }
}

/** Plain text for the log: a connector's own message, or a general one (the detail goes to the server log). */
export function plainError(error: unknown): string {
  if (error instanceof ConnectorError) return error.message
  if (error instanceof SyncRefused) return error.message
  console.error("Sync failed", error)
  return "Something went wrong on HarrierStone's side. The next sync tries again, and HarrierStone has been told."
}

class SyncRefused extends Error {}

/** Default settings: the adapter's tool name, and groups (projects, workspaces) named like a roster team matched to it. */
export function defaultSettings(adapter: LiveAdapter, discovered: Discovered, rosterTeams: string[]): ConnectionSettings {
  const byName = new Map(rosterTeams.map((team) => [team.trim().toLowerCase(), team.trim()]))
  const teamByProject: Record<string, string> = {}
  for (const project of discovered.projects) {
    const team = byName.get(project.name.trim().toLowerCase())
    if (team) teamByProject[project.id] = team
  }
  return { tool: adapter.defaultTool, teamByProject }
}

export type ConnectResult = { ok: true; connectionId: string; label: string } | { ok: false; error: string }

/**
 * Checks a key with the system and saves the connection with its sealed key, in one admin transaction.
 * The caller has already checked who may connect: an owner (guard) or a valid invite link (claim).
 * claim runs inside the transaction and returns false to abandon it, such as a link used in the meantime.
 */
export async function connectWithKey(
  db: Db,
  deps: SyncDeps,
  input: {
    companyId: string
    adapterId: string
    key: string
    connectedBy: string
    connectedByEmail: string | null
    via: "app" | "link"
    claim?: (tx: Db, connectionId: string) => Promise<boolean>
  },
): Promise<ConnectResult> {
  const adapter = liveAdapter(input.adapterId)
  if (!adapter) return { ok: false, error: "HarrierStone can't connect to this system yet. Upload its file on the Data page." }
  const key = input.key.trim()
  if (adapter.method === "app-install") {
    if (!/^[1-9][0-9]{0,15}$/.test(key)) return { ok: false, error: `GitHub didn't send back a valid installation. Install the app again.` }
  } else if (key.length < 20 || /\s/.test(key)) return { ok: false, error: `Paste the whole ${adapter.keyName}.` }
  const wrong = adapter.wrongKey?.(key)
  if (wrong) return { ok: false, error: wrong }
  let label: string
  let discovered: Discovered
  try {
    const answer = await adapter.test(key, deps.http(adapter.vendor, deps.now().getTime() + 30_000))
    label = answer.label
    discovered = answer.discovered
  } catch (error) {
    return { ok: false, error: plainError(error) }
  }
  const stored = await readWorkspace(db as never, input.companyId)
  const roster = ((stored as { teams?: { name: string }[] } | null)?.teams ?? []).map((team) => team.name)
  const sealed = seal(key, deps.key)
  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(connections)
        .values({
          companyId: input.companyId,
          adapterId: adapter.id,
          label,
          keyHint: keyHint(key),
          settings: defaultSettings(adapter, discovered, roster),
          discovered,
          connectedBy: input.connectedBy,
          connectedByEmail: input.connectedByEmail,
          connectedVia: input.via,
        })
        .returning({ id: connections.id })
      await tx.insert(connectionSecrets).values({ connectionId: row.id, companyId: input.companyId, ciphertext: sealed })
      if (input.claim && !(await input.claim(tx as unknown as Db, row.id))) throw new SyncRefused("This link was already used or revoked.")
      return row.id
    })
    return { ok: true, connectionId: id, label }
  } catch (error) {
    if (error instanceof SyncRefused) return { ok: false, error: error.message }
    if (String((error as { code?: string })?.code ?? (error as { cause?: { code?: string } })?.cause?.code) === "23505") {
      return { ok: false, error: `${adapter.name} is already connected. Disconnect it on the Data page to connect a different ${adapter.method === "app-install" ? "account" : "key"}.` }
    }
    throw error
  }
}

export interface SyncOutcome {
  ok: boolean
  valuesSaved: number
  error?: string
  notes: string[]
  /** Saved only part of a long first sync; more weeks are due. */
  partial?: boolean
}

/** Runs syncs back to back while a long first sync is partial and there's time for another part. */
export async function syncAsFarAsTime(db: Db, deps: SyncDeps, connectionId: string, trigger: SyncTrigger, deadline: number): Promise<SyncOutcome> {
  let total = 0
  for (let part = 0; part < 6; part++) {
    const outcome = await syncConnection(db, deps, connectionId, trigger, deadline)
    total += outcome.valuesSaved
    if (!outcome.ok || !outcome.partial || deps.now().getTime() > deadline - 20_000) return { ...outcome, valuesSaved: total }
  }
  return { ok: true, valuesSaved: total, notes: [], partial: true }
}

/** One sync of one connection, logged in sync_runs. Admin connection for the key and the log; facts save as the connector. */
export async function syncConnection(db: Db, deps: SyncDeps, connectionId: string, trigger: SyncTrigger, deadline: number): Promise<SyncOutcome> {
  const loaded = await connectionForSync(db, connectionId)
  if (!loaded) return { ok: false, valuesSaved: 0, error: "This connection was disconnected.", notes: [] }
  const row = loaded.connection
  const adapter = liveAdapter(row.adapterId)
  const now = deps.now()
  await db
    .update(syncRuns)
    .set({ status: "failed", finishedAt: now, error: "This sync stopped before it finished." })
    .where(and(eq(syncRuns.connectionId, connectionId), eq(syncRuns.status, "running"), lt(syncRuns.startedAt, new Date(now.getTime() - STUCK_MS))))
  const [running] = await db
    .select({ id: syncRuns.id })
    .from(syncRuns)
    .where(and(eq(syncRuns.connectionId, connectionId), eq(syncRuns.status, "running")))
  if (running) return { ok: false, valuesSaved: 0, error: "A sync is already running for this connection.", notes: [] }

  const connection = toConnection(row, adapter?.defaultTool ?? "")
  const window = syncWindow(ISO(now), connection.syncedThrough, connection.settings.resync === true, adapter?.maxWeeksPerRun)
  const [run] = await db
    .insert(syncRuns)
    .values({ companyId: row.companyId, connectionId, trigger, startedAt: now, weeksFrom: window.from, weeksTo: window.lastWeek })
    .returning({ id: syncRuns.id })

  try {
    if (!adapter) throw new SyncRefused("HarrierStone no longer supports this connection. Upload its file on the Data page.")
    if (loaded.pausedAt) throw new SyncRefused("This company's access to HarrierStone is paused.")
    if (!loaded.ciphertext) throw new SyncRefused("The stored key is missing. Connect again.")
    const actor = { userId: row.connectedBy }
    const role = (await runAs(db, actor, (tx) => memberCompanies(tx))).find((item) => item.id === row.companyId)?.role ?? null
    if (!can(role, "data.upload")) {
      throw new SyncRefused(`${row.connectedByEmail ?? "The person who connected this"} can no longer add data, so syncs stopped. An owner should connect again.`)
    }
    let key: string
    try {
      key = open(loaded.ciphertext, deps.key)
    } catch {
      throw new SyncRefused("HarrierStone couldn't open the stored key. Connect again.")
    }
    const raw = await adapter.fetch(key, { from: window.from, to: window.to }, deps.http(adapter.vendor, deadline))
    const settings = readSettings(row.settings, adapter.defaultTool)
    const output = adapter.map(raw, settings, { from: window.from, to: window.to })
    const fileName = `${adapter.name} sync, ${shortDate(window.from)} to ${shortDate(window.lastWeek)}`
    let saved = 0
    await runAs(db, actor, async (tx) => {
      for (const source of adapter.writes) {
        const facts = output.facts[source as Source] ?? []
        if (facts.length === 0) continue
        await saveUpload(
          tx,
          row.companyId,
          {
            source: source as Source,
            fileName,
            storagePath: null,
            via: "sync",
            connectionId,
            rowsRead: output.rowsRead,
            mapping: {},
            warnings: output.notes,
            detail: { weeksFrom: window.from, weeksTo: window.lastWeek, runId: run.id },
            uploadedBy: row.connectedBy,
            uploadedByEmail: row.connectedByEmail,
          },
          facts,
        )
        saved += facts.length
      }
    })
    const finished = deps.now()
    const { resync: _resync, ...kept } = settings
    await db.transaction(async (tx) => {
      await tx.update(syncRuns).set({ status: "saved", finishedAt: finished, valuesSaved: saved, notes: window.partial ? [...output.notes, `Saved weeks up to ${shortDate(window.lastWeek)}. The next sync fetches the weeks after it.`] : output.notes }).where(eq(syncRuns.id, run.id))
      await tx
        .update(connections)
        .set({
          status: "active",
          failures: 0,
          lastError: null,
          lastSyncedAt: finished,
          lastAttemptAt: finished,
          syncedThrough: window.lastWeek,
          // A partial first sync is due again at once: the next daily run, or Sync now, fetches the following weeks.
          nextSyncAt: window.partial ? finished : new Date(finished.getTime() + 20 * 3_600_000),
          settings: kept,
        })
        .where(eq(connections.id, connectionId))
    })
    const notes = window.partial ? [...output.notes, `Saved weeks up to ${shortDate(window.lastWeek)}. The next sync fetches the weeks after it.`] : output.notes
    return { ok: true, valuesSaved: saved, notes, partial: window.partial }
  } catch (error) {
    const message = plainError(error)
    const finished = deps.now()
    const failures = row.failures + 1
    await db.transaction(async (tx) => {
      await tx.update(syncRuns).set({ status: "failed", finishedAt: finished, error: message }).where(eq(syncRuns.id, run.id))
      await tx
        .update(connections)
        .set({
          failures,
          status: failures >= FAILING_AFTER ? "failing" : "active",
          lastError: message,
          lastAttemptAt: finished,
          nextSyncAt: new Date(finished.getTime() + retryDelayHours(failures) * 3_600_000),
        })
        .where(eq(connections.id, connectionId))
    })
    return { ok: false, valuesSaved: 0, error: message, notes: [] }
  }
}

/** Claims an invite link inside the connect transaction: only one connect can use it. */
export function claimInvite(inviteId: string, now: Date) {
  return async (tx: Db, connectionId: string): Promise<boolean> => {
    const rows = await tx
      .update(connectionInvites)
      .set({ usedAt: now, connectionId })
      .where(and(eq(connectionInvites.id, inviteId), isNull(connectionInvites.usedAt), isNull(connectionInvites.revokedAt), sql`${connectionInvites.expiresAt} > ${now}`))
      .returning({ id: connectionInvites.id })
    return rows.length > 0
  }
}

/** Records an audit entry as a given member, for work done outside a member's request (invite links). */
export async function auditAs(db: Db, userId: string, companyId: string, action: string, target: string | null, detail: Record<string, unknown> = {}) {
  try {
    await runAs(db, { userId }, (tx) => recordAudit(tx, companyId, action, target, detail))
  } catch (error) {
    console.error("Audit entry not saved", action, error)
  }
}
