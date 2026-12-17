import type { Source } from "../../db/schema"
import type { FactRow } from "../ingest"
import type { Http } from "./http"

/*
 * A connector is one adapter: how to check a key, fetch a range of days and map what came back into weekly
 * facts. Everything else (keys, schedule, retries, rate limits, the sync log, saving facts) is the framework's.
 */

/** Days from `from` (a Monday) up to, not including, `to`. ISO dates. */
export interface SyncWindow {
  from: string
  to: string
}

export interface ConnectionSettings {
  /** The tool name facts are saved under. Studies of a tool by this name pick them up. */
  tool: string
  /** Which roster team each of the system's projects or workspaces belongs to. */
  teamByProject: Record<string, string>
}

export interface Project {
  id: string
  name: string
}

export interface Discovered {
  projects: Project[]
}

export interface AdapterOutput {
  facts: Partial<Record<Source, FactRow[]>>
  /** Rows the system sent, for the history. */
  rowsRead: number
  /** Plain notes for the sync log, such as projects not yet matched to a team. */
  notes: string[]
}

export interface LiveAdapter<Raw = unknown> {
  /** The catalog source this adapter makes live (lib/connectors.ts). */
  id: string
  name: string
  vendor: string
  /** admin-key: the client pastes a key. app-install: the client installs HarrierStone's app; the stored key is the installation ID. */
  method: "admin-key" | "app-install"
  /** What the key is called where the client makes it, such as "OpenAI admin key". */
  keyName: string
  /** What to make, where, and what it can read. Shown before anyone enters a key. */
  setup: string[]
  permissions: string[]
  writes: Source[]
  defaultTool: string
  /** What the system calls the groups matched to roster teams, such as project or workspace. */
  groupNoun: { one: string; many: string }
  /** Under the matching table: what happens to a group left company-wide. */
  matchNote: string
  /** A plain message when a key is plainly the wrong kind (another vendor's, or a regular API key), else null. */
  wrongKey?(key: string): string | null
  /** Most weeks one run fetches. A longer first sync continues on the next run. */
  maxWeeksPerRun?: number
  /** Checks the key and returns what the account holds, such as its projects. */
  test(key: string, http: Http): Promise<{ label: string; discovered: Discovered }>
  fetch(key: string, window: SyncWindow, http: Http): Promise<Raw>
  map(raw: Raw, settings: ConnectionSettings, window: SyncWindow): AdapterOutput
  /** Undoes the connection on the system's side, such as removing an installed app. Best effort. */
  disconnect?(key: string, http: Http): Promise<void>
}
