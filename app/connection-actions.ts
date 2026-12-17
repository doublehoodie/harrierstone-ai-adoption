"use server"

import { revalidatePath } from "next/cache"
import { connectLive, keyForRelease, makeInvite, releaseOnVendor, syncNow } from "@/lib/connector/app"
import { liveAdapter } from "@/lib/connector/registry"
import { disconnect, readConnection, revokeInvite, updateSettings } from "@/lib/connector/store"
import { companyContext } from "@/lib/ingest-run"
import { todayISO } from "@/lib/dates"
import { currentViewer } from "@/lib/session"
import { asMember, audit, currentAccess, guard } from "@/lib/store"

/*
 * Live connections on the Data page. Owners connect, change settings, sync and disconnect;
 * owners and study leads can send someone else a single-use link to connect.
 */

type Fail = { ok: false; error: string }
export type SyncAnswer = { ok: true; message: string } | Fail

function refresh() {
  revalidatePath("/data")
  revalidatePath("/settings")
  revalidatePath("/", "layout")
}

function syncMessage(outcome: { ok: boolean; valuesSaved: number; error?: string; notes: string[] }): string {
  if (!outcome.ok) return `The sync failed: ${outcome.error}`
  const saved = outcome.valuesSaved === 0 ? "No activity in these weeks yet." : `${outcome.valuesSaved} value${outcome.valuesSaved === 1 ? "" : "s"} saved.`
  return [saved, ...outcome.notes].join(" ")
}

export async function connectSourceAction(adapterId: string, key: string): Promise<SyncAnswer> {
  const denied = await guard("company.connections")
  if (denied) return denied
  const result = await connectLive(adapterId, key)
  refresh()
  if (!result.ok) return result
  return { ok: true, message: `Connected. ${syncMessage(result.sync)}` }
}

export async function syncNowAction(connectionId: string): Promise<SyncAnswer> {
  const denied = await guard("company.connections")
  if (denied) return denied
  const { companyId } = await currentAccess()
  const connection = await asMember((tx) => readConnection(tx, companyId, connectionId))
  if (!connection) return { ok: false, error: "That connection isn't in your company." }
  const outcome = await syncNow(connection.id, "manual")
  refresh()
  return { ok: true, message: syncMessage(outcome) }
}

/** Saves the tool name and which team each project belongs to, then syncs every week again with them. */
export async function saveConnectionSettingsAction(connectionId: string, tool: string, teamByProject: Record<string, string>): Promise<SyncAnswer> {
  const denied = await guard("company.connections")
  if (denied) return denied
  const { companyId } = await currentAccess()
  const connection = await asMember((tx) => readConnection(tx, companyId, connectionId))
  if (!connection) return { ok: false, error: "That connection isn't in your company." }
  const adapter = liveAdapter(connection.adapterId)
  const name = tool.trim().slice(0, 80)
  if (!name) return { ok: false, error: "Enter the tool name your studies use." }
  const company = await asMember((tx) => companyContext(tx, companyId, todayISO()))
  const teams = new Map(company.data.teams.map((team) => [team.toLowerCase(), team]))
  const projects = new Set(connection.discovered.projects.map((project) => project.id))
  const mapping: Record<string, string> = {}
  for (const [project, team] of Object.entries(teamByProject)) {
    if (!projects.has(project) || !team.trim()) continue
    const match = teams.get(team.trim().toLowerCase())
    if (!match) return { ok: false, error: `${team} isn't a team in your roster.` }
    mapping[project] = match
  }
  await asMember((tx) => updateSettings(tx, companyId, connectionId, { tool: name, teamByProject: mapping }))
  await audit("connection.settings_changed", adapter?.name ?? connection.adapterId, { tool: name, projectsMatched: Object.keys(mapping).length })
  const outcome = await syncNow(connectionId, "settings")
  refresh()
  return { ok: true, message: `Saved. ${syncMessage(outcome)}` }
}

export async function disconnectAction(connectionId: string): Promise<{ ok: true } | Fail> {
  const denied = await guard("company.connections")
  if (denied) return denied
  const viewer = await currentViewer()
  const { companyId } = await currentAccess()
  const owned = await asMember((tx) => readConnection(tx, companyId, connectionId))
  // Read before disconnecting: the stored key is deleted with it, and GitHub's app is removed with this key.
  const key = owned ? await keyForRelease(owned.id) : null
  const adapterId = await asMember((tx) => disconnect(tx, companyId, connectionId, viewer?.kind === "member" ? viewer.email : null))
  if (!adapterId) return { ok: false, error: "That connection is already disconnected or isn't in your company." }
  await releaseOnVendor(adapterId, key)
  await audit("connection.disconnected", liveAdapter(adapterId)?.name ?? adapterId, {})
  refresh()
  return { ok: true }
}

export async function createConnectLinkAction(adapterId: string, name: string, email: string): Promise<{ ok: true; url: string } | Fail> {
  const denied = await guard("study.edit")
  if (denied) return denied
  const result = await makeInvite(adapterId, name, email)
  refresh()
  return result
}

export async function revokeConnectLinkAction(id: string): Promise<{ ok: true } | Fail> {
  const denied = await guard("study.edit")
  if (denied) return denied
  const { companyId } = await currentAccess()
  const done = await asMember((tx) => revokeInvite(tx, companyId, id))
  if (!done) return { ok: false, error: "That link is already used, revoked or isn't in your company." }
  await audit("connection.link_revoked", null, {})
  refresh()
  return { ok: true }
}
