import { sourceAdapter } from "../connectors"
import type { Study } from "../types"
import type { Connection } from "../workspace"
import { liveAdapter } from "./registry"
import type { ConnectInviteRecord, ConnectionRecord } from "./store"

/*
 * Bridges the connections table and the workspace's connection map that the canvas and settings read.
 * In a client company only real sources count: files, contracts, and connectors that really sync.
 * Anything the old demo marked "connected" is dropped, so nothing shows connected without data behind it.
 */

/** A source a client company can use now. The Sample company still shows the whole catalog. */
export function usableSource(adapterId: string): boolean {
  if (adapterId.startsWith("csv-")) return true
  const source = sourceAdapter(adapterId)
  if (!source) return false
  return source.method === "file" || source.method === "contract" || liveAdapter(adapterId) != null
}

/** The connection map a client company sees: stored files and contracts, plus live connections and open invite links. */
export function overlayConnections(stored: Record<string, Connection>, live: ConnectionRecord[], invites: ConnectInviteRecord[]): Record<string, Connection> {
  const out: Record<string, Connection> = {}
  for (const [id, connection] of Object.entries(stored)) {
    if (usableSource(id) && !liveAdapter(id)) out[id] = connection
  }
  for (const invite of invites) {
    out[invite.adapterId] = {
      connected: false,
      connectedAt: null,
      address: null,
      waitingFor: invite.recipientName,
      waitingEmail: invite.recipientEmail,
      contract: null,
      warehouse: null,
    }
  }
  for (const connection of live) {
    out[connection.adapterId] = {
      connected: true,
      connectedAt: connection.connectedAt,
      address: connection.keyHint && liveAdapter(connection.adapterId)?.method !== "app-install" ? `${connection.label}, key ending ${connection.keyHint}` : connection.label,
      waitingFor: null,
      waitingEmail: null,
      contract: null,
      warehouse: null,
      health: {
        status: connection.status,
        lastSyncedAt: connection.lastSyncedAt,
        lastAttemptAt: connection.lastAttemptAt,
        lastError: connection.lastError,
      },
    }
  }
  return out
}

/** What is stored in the workspace: files and contracts. Live connections live in their own table. */
export function storedConnections(all: Record<string, Connection>): Record<string, Connection> {
  const out: Record<string, Connection> = {}
  for (const [id, connection] of Object.entries(all)) if (usableSource(id) && !liveAdapter(id)) out[id] = connection
  return out
}

/**
 * Binds a client company's canvas blocks to what is really connected: a live connector counts as connected only
 * while its connection exists, shows who a link was sent to while it waits, and a source that can't be used is cleared.
 */
export function bindLiveSources(study: Study, connections: Record<string, Connection>): Study {
  for (const node of study.graph?.nodes ?? []) {
    const source = node.source
    if (!source) continue
    if (source.alsoAdapterId && !usableSource(source.alsoAdapterId)) {
      delete source.alsoAdapterId
      delete source.alsoConnectionId
    } else if (source.alsoAdapterId && liveAdapter(source.alsoAdapterId)) {
      if (connections[source.alsoAdapterId]?.connected) source.alsoConnectionId = source.alsoAdapterId
      else delete source.alsoConnectionId
    }
    if (!usableSource(source.adapterId)) {
      if (source.alsoAdapterId) node.source = { adapterId: source.alsoAdapterId, connectionId: source.alsoConnectionId }
      else delete node.source
      continue
    }
    if (liveAdapter(source.adapterId)) {
      const connection = connections[source.adapterId]
      if (connection?.connected) {
        source.connectionId = source.adapterId
        delete source.waitingFor
      } else {
        delete source.connectionId
        if (connection?.waitingFor) source.waitingFor = connection.waitingFor
        else delete source.waitingFor
      }
    }
  }
  return study
}
