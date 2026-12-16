"use server"

import { revalidatePath } from "next/cache"
import type { Source } from "@/db/schema"
import { currentFactsWithFiles, latestRosterUpload, markRolledBack, readMapping, readUpload } from "@/lib/data-repo"
import { createDropLink, revokeDropLink } from "@/lib/drop"
import { newInviteToken } from "@/lib/invite-token"
import { isPendingPath, pendingPath, readFile, removeFiles, uploadTarget } from "@/lib/file-store"
import { SOURCE_SPECS, isSource, personColumns, replacementNotes, type CheckResult, type Mapping, type RosterRow } from "@/lib/ingest"
import { checkFile, commitFile, companyContext, mappingFor } from "@/lib/ingest-run"
import { MAX_UPLOAD_BYTES, fileKind, readTable } from "@/lib/read-table"
import { databaseMessage } from "@/lib/repo"
import { currentViewer, requestOrigin } from "@/lib/session"
import { asMember, audit, currentAccess, getWorkspace, guard, saveWorkspace } from "@/lib/store"
import type { WorkspaceTeam } from "@/lib/workspace"

/*
 * The Data page's actions. A file goes from the browser straight to the company's private folder,
 * is checked against its column mapping, and on save becomes weekly facts (or the roster).
 * Every action checks data.upload first.
 */

type Fail = { ok: false; error: string }

export type UploadTarget = { ok: true; path: string; token: string } | Fail

export interface Inspection {
  ok: true
  source: Source
  headers: string[]
  mapping: Mapping
  /** The first rows, as they appear in the file. */
  sample: string[][]
  check: Omit<CheckResult, "facts" | "roster"> & { values: number; teams: number }
  roster: RosterRow[]
  replaces: string[]
}

const PREVIEW_ROWS = 12

function refresh() {
  revalidatePath("/", "layout")
}

/** Step 1: permission for the browser to send one file to the company's pending folder. */
export async function startUpload(source: string, fileName: string, size: number): Promise<UploadTarget> {
  const denied = await guard("data.upload")
  if (denied) return denied
  if (!isSource(source)) return { ok: false, error: "Choose what kind of file this is." }
  if (!fileKind(fileName)) return { ok: false, error: fileName.toLowerCase().endsWith(".xls") ? "Older .xls files can't be read. Save it as .xlsx or .csv." : "Upload a .csv or .xlsx file." }
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "The file is empty." }
  if (size > MAX_UPLOAD_BYTES) return { ok: false, error: "The file is larger than 20 MB. Split it by month and upload each part." }
  const { companyId } = await currentAccess()
  const target = await uploadTarget(pendingPath(companyId, fileName))
  if (!target) return { ok: false, error: "The upload couldn't start. Try again in a minute." }
  return { ok: true, ...target }
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

async function load(source: Source, path: string, mapping: Mapping | null) {
  const { companyId } = await currentAccess()
  if (!isPendingPath(companyId, path)) return { ok: false as const, error: "That file isn't waiting in your company's folder. Upload it again." }
  const bytes = await readFile(path)
  if (!bytes) return { ok: false as const, error: "The file is no longer here. Upload it again." }
  const fileName = path.split("/").pop() ?? "file"
  const read = await readTable(fileName, bytes)
  if (!read.ok) return read
  const table = read.table
  const { company, chosen } = await asMember(async (tx) => ({
    company: await companyContext(tx, companyId, today()),
    chosen: await mappingFor(tx, companyId, source, table.headers, mapping),
  }))
  const check = checkFile(source, table, chosen, company)
  return { ok: true as const, companyId, table, mapping: chosen, check, company }
}

/** Step 2: read the file, map its columns and run the checks. Called again whenever the mapping changes. */
export async function inspectUpload(source: string, path: string, mapping: Mapping | null): Promise<Inspection | Fail> {
  const denied = await guard("data.upload")
  if (denied) return denied
  if (!isSource(source)) return { ok: false, error: "Choose what kind of file this is." }
  const loaded = await load(source, path, mapping)
  if (!loaded.ok) return loaded
  const { check, table } = loaded
  let replaces: string[] = []
  if (source !== "roster" && check.facts.length > 0) {
    const current = await asMember((tx) => currentFactsWithFiles(tx, loaded.companyId, source, check.weeks.map((week) => week.week)))
    replaces = replacementNotes(check.facts, current)
  }
  const { facts, roster, ...rest } = check
  const hidden = new Set(personColumns(table.headers, loaded.mapping))
  return {
    ok: true,
    source,
    headers: table.headers,
    mapping: loaded.mapping,
    sample: table.rows.slice(0, PREVIEW_ROWS).map((row) => row.map((value, index) => (hidden.has(index) && value ? "Hidden" : value))),
    check: { ...rest, values: facts.length, teams: new Set(facts.map((fact) => fact.team)).size },
    roster,
    replaces,
  }
}

/** Step 3: save. The checks run again on the server; a file with any error is not saved. */
export async function saveUploadedFile(source: string, path: string, mapping: Mapping, fileName: string): Promise<{ ok: true; uploadId: string } | Fail> {
  const denied = await guard("data.upload")
  if (denied) return denied
  if (!isSource(source)) return { ok: false, error: "Choose what kind of file this is." }
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to upload files." }
  const loaded = await load(source, path, mapping)
  if (!loaded.ok) return loaded
  const { check, company, companyId } = loaded
  if (check.errors.length > 0) return { ok: false, error: "Fix the errors in the file and upload it again. Nothing was saved." }
  if (source === "roster" ? check.roster.length === 0 : check.facts.length === 0) return { ok: false, error: "The file has no rows to save." }
  const name = (fileName.trim() || path.split("/").pop() || "file").slice(0, 200)

  let uploadId: string
  try {
    uploadId = await asMember(async (tx) => {
      const result = await commitFile(tx, companyId, company, {
        source,
        fileName: name,
        storagePath: check.personLevel ? null : path,
        via: "app",
        mapping: loaded.mapping,
        check,
        uploadedBy: viewer.userId,
        uploadedByEmail: viewer.email,
        rememberMapping: true,
      })
      return result.uploadId
    })
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The file couldn't be saved. Try again." }
  }
  if (check.personLevel) await removeFiles([path])
  await audit("data.uploaded", name, { source: SOURCE_SPECS[source].label, rows: check.rowsRead, values: source === "roster" ? check.roster.length : check.facts.length })
  refresh()
  return { ok: true, uploadId }
}

/** Drops a file that was checked but not saved. */
export async function discardUpload(path: string): Promise<{ ok: true } | Fail> {
  const denied = await guard("data.upload")
  if (denied) return denied
  const { companyId } = await currentAccess()
  if (isPendingPath(companyId, path)) await removeFiles([path])
  return { ok: true }
}

/** Stops an upload's values from counting. The facts and the original stay stored, so the history stays complete. */
export async function rollBackUpload(uploadId: string): Promise<{ ok: true } | Fail> {
  const denied = await guard("data.upload")
  if (denied) return denied
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to roll back uploads." }
  const { companyId } = await currentAccess()
  const upload = await asMember((tx) => readUpload(tx, companyId, uploadId))
  if (!upload) return { ok: false, error: "That upload isn't in your company." }
  if (upload.rolledBackAt) return { ok: false, error: "This upload is already rolled back." }
  if (upload.status === "failed") return { ok: false, error: "This file failed its checks, so nothing from it is in use." }
  if (upload.source === "roster") {
    const latest = await asMember((tx) => latestRosterUpload(tx, companyId))
    if (latest?.id !== upload.id) return { ok: false, error: "Roll back the newer roster upload first. Rosters roll back newest first." }
  }
  let done = false
  try {
    done = await asMember((tx) => markRolledBack(tx, companyId, uploadId, viewer.email))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The upload couldn't be rolled back. Try again." }
  }
  if (!done) return { ok: false, error: "This upload is already rolled back." }
  if (upload.source === "roster") {
    const previous = upload.detail.previousTeams
    const workspace = await getWorkspace()
    await saveWorkspace({ ...workspace, teams: Array.isArray(previous) ? (previous as WorkspaceTeam[]) : [] })
  }
  await audit("data.rolled_back", upload.fileName, { source: SOURCE_SPECS[upload.source].label })
  refresh()
  return { ok: true }
}

export type NewDropLink = { ok: true; url: string; label: string } | Fail

/** Makes a drop link for one kind of file. The link is shown once; only its hash is kept. Owners only. */
export async function createDropLinkAction(source: string, label: string): Promise<NewDropLink> {
  const denied = await guard("company.connections")
  if (denied) return denied
  if (!isSource(source)) return { ok: false, error: "Choose what kind of file the link receives." }
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to make drop links." }
  const name = label.trim().slice(0, 80) || `${SOURCE_SPECS[source].label} drop`
  const { companyId } = await currentAccess()
  const mapping = await asMember((tx) => readMapping(tx, companyId, source))
  if (!mapping) {
    return { ok: false, error: `Upload one ${SOURCE_SPECS[source].label.toLowerCase()} file on this page first, so the link knows which column is which.` }
  }
  const { token, hash } = newInviteToken()
  try {
    await asMember((tx) => createDropLink(tx, companyId, { source, label: name, tokenHash: hash, createdBy: viewer.userId, createdByEmail: viewer.email }))
  } catch (error) {
    return { ok: false, error: databaseMessage(error) ?? "The link couldn't be made. Try again." }
  }
  await audit("drop_link.created", name, { source: SOURCE_SPECS[source].label })
  refresh()
  return { ok: true, url: `${await requestOrigin()}/api/drop/${token}`, label: name }
}

/** Revokes a drop link. Files sent to it afterwards are refused. Owners only. */
export async function revokeDropLinkAction(id: string): Promise<{ ok: true } | Fail> {
  const denied = await guard("company.connections")
  if (denied) return denied
  const viewer = await currentViewer()
  const { companyId } = await currentAccess()
  const label = await asMember((tx) => revokeDropLink(tx, companyId, id, viewer?.kind === "member" ? viewer.email : null))
  if (!label) return { ok: false, error: "That link is already revoked or isn't in your company." }
  await audit("drop_link.revoked", label, {})
  refresh()
  return { ok: true }
}
