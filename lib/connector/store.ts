import { and, desc, eq, gt, isNull, sql } from "drizzle-orm"
import { companies, connectionInvites, connectionSecrets, connections, syncRuns } from "../../db/schema"
import type { Db, Tx } from "../repo"
import type { ConnectionSettings, Discovered } from "./adapter"

/*
 * Reads and writes for connections, invite links and the sync log. Member-facing reads take the caller's
 * runAs transaction; the sync runner and invite links use the admin connection and are marked so.
 */

export interface ConnectionRecord {
  id: string
  adapterId: string
  label: string
  keyHint: string | null
  settings: ConnectionSettings & { resync?: boolean }
  discovered: Discovered
  status: "active" | "failing"
  connectedByEmail: string | null
  connectedVia: "app" | "link"
  connectedAt: string
  lastSyncedAt: string | null
  lastAttemptAt: string | null
  lastError: string | null
  failures: number
  nextSyncAt: string
  syncedThrough: string | null
}

export interface SyncRunRecord {
  id: number
  connectionId: string
  trigger: "schedule" | "manual" | "connect" | "settings"
  status: "running" | "saved" | "failed"
  startedAt: string
  finishedAt: string | null
  weeksFrom: string | null
  weeksTo: string | null
  valuesSaved: number
  error: string | null
  notes: string[]
}

export interface ConnectInviteRecord {
  id: string
  adapterId: string
  recipientName: string
  recipientEmail: string
  createdByEmail: string | null
  createdAt: string
  expiresAt: string
}

export function readSettings(value: unknown, defaultTool: string): ConnectionSettings & { resync?: boolean } {
  const raw = (value ?? {}) as Partial<ConnectionSettings> & { resync?: unknown }
  const teamByProject: Record<string, string> = {}
  for (const [project, team] of Object.entries(raw.teamByProject ?? {})) if (typeof team === "string" && team.trim()) teamByProject[project] = team.trim()
  return { tool: typeof raw.tool === "string" && raw.tool.trim() ? raw.tool.trim() : defaultTool, teamByProject, ...(raw.resync === true ? { resync: true } : {}) }
}

function readDiscovered(value: unknown): Discovered {
  const raw = (value ?? {}) as { projects?: unknown }
  const projects = Array.isArray(raw.projects)
    ? raw.projects.flatMap((item) => (item && typeof item.id === "string" ? [{ id: item.id as string, name: typeof item.name === "string" ? (item.name as string) : item.id }] : []))
    : []
  return { projects }
}

const iso = (value: Date | null) => value?.toISOString() ?? null

export function toConnection(row: typeof connections.$inferSelect, defaultTool = ""): ConnectionRecord {
  return {
    id: row.id,
    adapterId: row.adapterId,
    label: row.label,
    keyHint: row.keyHint,
    settings: readSettings(row.settings, defaultTool),
    discovered: readDiscovered(row.discovered),
    status: row.status === "failing" ? "failing" : "active",
    connectedByEmail: row.connectedByEmail,
    connectedVia: row.connectedVia === "link" ? "link" : "app",
    connectedAt: row.connectedAt.toISOString(),
    lastSyncedAt: iso(row.lastSyncedAt),
    lastAttemptAt: iso(row.lastAttemptAt),
    lastError: row.lastError,
    failures: row.failures,
    nextSyncAt: row.nextSyncAt.toISOString(),
    syncedThrough: row.syncedThrough,
  }
}

/** Connections in use, oldest first. */
export async function liveConnections(tx: Tx, companyId: string): Promise<ConnectionRecord[]> {
  const rows = await tx
    .select()
    .from(connections)
    .where(and(eq(connections.companyId, companyId), isNull(connections.disconnectedAt)))
    .orderBy(connections.connectedAt)
  return rows.map((row) => toConnection(row))
}

export async function readConnection(tx: Tx, companyId: string, id: string): Promise<ConnectionRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const [row] = await tx
    .select()
    .from(connections)
    .where(and(eq(connections.companyId, companyId), eq(connections.id, id), isNull(connections.disconnectedAt)))
  return row ? toConnection(row) : null
}

export async function recentSyncRuns(tx: Tx, companyId: string, limit = 30): Promise<SyncRunRecord[]> {
  const rows = await tx.select().from(syncRuns).where(eq(syncRuns.companyId, companyId)).orderBy(desc(syncRuns.startedAt)).limit(limit)
  return rows.map((row) => ({
    id: row.id,
    connectionId: row.connectionId,
    trigger: row.trigger as SyncRunRecord["trigger"],
    status: row.status as SyncRunRecord["status"],
    startedAt: row.startedAt.toISOString(),
    finishedAt: iso(row.finishedAt),
    weeksFrom: row.weeksFrom,
    weeksTo: row.weeksTo,
    valuesSaved: row.valuesSaved,
    error: row.error,
    notes: Array.isArray(row.notes) ? (row.notes as string[]) : [],
  }))
}

/** Owner changes: settings (with a full re-sync on the next run). */
export async function updateSettings(tx: Tx, companyId: string, id: string, settings: ConnectionSettings): Promise<boolean> {
  const rows = await tx
    .update(connections)
    .set({ settings: { ...settings, resync: true } })
    .where(and(eq(connections.companyId, companyId), eq(connections.id, id), isNull(connections.disconnectedAt)))
    .returning({ id: connections.id })
  return rows.length > 0
}

/** Disconnects. A database trigger deletes the stored key in the same statement. Returns the adapter, or null. */
export async function disconnect(tx: Tx, companyId: string, id: string, email: string | null): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const rows = await tx
    .update(connections)
    .set({ disconnectedAt: new Date(), disconnectedByEmail: email })
    .where(and(eq(connections.companyId, companyId), eq(connections.id, id), isNull(connections.disconnectedAt)))
    .returning({ adapterId: connections.adapterId })
  return rows[0]?.adapterId ?? null
}

/** Open invite links: not used, not revoked, not expired. Owners and study leads see them. */
export async function openInvites(tx: Tx, companyId: string, now = new Date()): Promise<ConnectInviteRecord[]> {
  const rows = await tx
    .select({
      id: connectionInvites.id,
      adapterId: connectionInvites.adapterId,
      recipientName: connectionInvites.recipientName,
      recipientEmail: connectionInvites.recipientEmail,
      createdByEmail: connectionInvites.createdByEmail,
      createdAt: connectionInvites.createdAt,
      expiresAt: connectionInvites.expiresAt,
    })
    .from(connectionInvites)
    .where(
      and(
        eq(connectionInvites.companyId, companyId),
        isNull(connectionInvites.usedAt),
        isNull(connectionInvites.revokedAt),
        gt(connectionInvites.expiresAt, now),
      ),
    )
    .orderBy(desc(connectionInvites.createdAt))
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString() }))
}

export async function createInvite(
  tx: Tx,
  companyId: string,
  input: { adapterId: string; recipientName: string; recipientEmail: string; tokenHash: string; createdBy: string; createdByEmail: string | null; expiresAt: Date },
): Promise<string> {
  const [row] = await tx.insert(connectionInvites).values({ companyId, ...input }).returning({ id: connectionInvites.id })
  return row.id
}

export async function revokeInvite(tx: Tx, companyId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false
  const rows = await tx
    .update(connectionInvites)
    .set({ revokedAt: new Date() })
    .where(and(eq(connectionInvites.companyId, companyId), eq(connectionInvites.id, id), isNull(connectionInvites.revokedAt), isNull(connectionInvites.usedAt)))
    .returning({ id: connectionInvites.id })
  return rows.length > 0
}

/** Admin connection: an invite link by its hash, with the company's name and paused state. */
export async function inviteByHash(db: Db, tokenHash: string) {
  const [row] = await db
    .select({
      id: connectionInvites.id,
      companyId: connectionInvites.companyId,
      companyName: companies.name,
      pausedAt: companies.accessPausedAt,
      adapterId: connectionInvites.adapterId,
      recipientName: connectionInvites.recipientName,
      recipientEmail: connectionInvites.recipientEmail,
      createdBy: connectionInvites.createdBy,
      createdByEmail: connectionInvites.createdByEmail,
      expiresAt: connectionInvites.expiresAt,
      usedAt: connectionInvites.usedAt,
      revokedAt: connectionInvites.revokedAt,
    })
    .from(connectionInvites)
    .innerJoin(companies, eq(companies.id, connectionInvites.companyId))
    .where(eq(connectionInvites.tokenHash, tokenHash))
  return row ?? null
}

/** Admin connection: a live connection with its sealed key and its company's paused state, for the sync runner. */
export async function connectionForSync(db: Db, id: string) {
  const [row] = await db
    .select({ connection: connections, ciphertext: connectionSecrets.ciphertext, pausedAt: companies.accessPausedAt })
    .from(connections)
    .innerJoin(companies, eq(companies.id, connections.companyId))
    .leftJoin(connectionSecrets, eq(connectionSecrets.connectionId, connections.id))
    .where(and(eq(connections.id, id), isNull(connections.disconnectedAt)))
  return row ?? null
}

/** Admin connection: connections due a scheduled sync, in companies that aren't paused. */
export async function dueConnections(db: Db, now: Date, limit = 50): Promise<string[]> {
  const rows = await db
    .select({ id: connections.id })
    .from(connections)
    .innerJoin(companies, eq(companies.id, connections.companyId))
    .where(and(isNull(connections.disconnectedAt), isNull(companies.accessPausedAt), sql`${connections.nextSyncAt} <= ${now}`))
    .orderBy(connections.nextSyncAt)
    .limit(limit)
  return rows.map((row) => row.id)
}

/** Live connections per company, for the admin war room. */
export async function connectionCounts(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ companyId: connections.companyId, count: sql<number>`count(*)::int` })
    .from(connections)
    .where(isNull(connections.disconnectedAt))
    .groupBy(connections.companyId)
  return new Map(rows.map((row) => [row.companyId, row.count]))
}
