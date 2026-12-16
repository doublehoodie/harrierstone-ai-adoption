import type { Source } from "../db/schema"
import { readMapping, saveMapping, saveUpload } from "./data-repo"
import { checkTable, guessMapping, type CheckContext, type CheckResult, type Mapping, type RawTable, type RosterRow } from "./ingest"
import { readStudies, readWorkspace, writeWorkspace, type Tx } from "./repo"
import { slug } from "./study"
import { defaultWorkspace, normalizeWorkspace, type Workspace, type WorkspaceTeam } from "./workspace"

/*
 * Checking and saving a file, shared by the Data page and file drops. Every call takes the caller's
 * transaction, so row-level security applies to whoever it runs as. No session or Next.js code here.
 */

export interface CompanyContext {
  workspace: Workspace
  /** Checks for a roster file: teams are the current roster. */
  roster: CheckContext
  /** Checks for every other file: teams are the roster plus each study's own teams. */
  data: CheckContext
}

export async function companyContext(tx: Tx, companyId: string, today: string): Promise<CompanyContext> {
  const [stored, studies] = await Promise.all([readWorkspace(tx, companyId), readStudies(tx, companyId)])
  const workspace = stored ? normalizeWorkspace(stored) : defaultWorkspace()
  const own = studies.filter((study) => !study.demo)
  const teams = new Map<string, string>()
  for (const team of workspace.teams) teams.set(team.name.trim().toLowerCase(), team.name.trim())
  for (const study of own) for (const team of study.teams ?? []) if (!teams.has(team.name.trim().toLowerCase())) teams.set(team.name.trim().toLowerCase(), team.name.trim())
  const metrics = new Map<string, { id: string; name: string }>()
  for (const study of own) for (const metric of study.metrics ?? []) metrics.set(metric.id, { id: metric.id, name: metric.name })
  const rosterFunctions = Object.fromEntries(workspace.teams.map((team) => [team.name.trim().toLowerCase(), team.functionId]))
  const roster: CheckContext = { teams: workspace.teams.map((team) => team.name.trim()), metrics: [...metrics.values()], rosterFunctions, today }
  return { workspace, roster, data: { ...roster, teams: [...teams.values()] } }
}

/** The mapping to use: the one given, or the saved one where it fits the file, or a guess from the headers. */
export async function mappingFor(tx: Tx, companyId: string, source: Source, headers: string[], given: Mapping | null): Promise<Mapping> {
  if (given) return given
  return guessMapping(source, headers, await readMapping(tx, companyId, source))
}

export function checkFile(source: Source, table: RawTable, mapping: Mapping, company: CompanyContext): CheckResult {
  return checkTable(source, table, mapping, source === "roster" ? company.roster : company.data)
}

export interface CommitInput {
  source: Source
  fileName: string
  storagePath: string | null
  via: "app" | "drop"
  dropLinkId?: string | null
  mapping: Mapping
  check: CheckResult
  uploadedBy: string
  uploadedByEmail: string | null
  /** The Data page remembers the mapping; a drop uses the saved one and leaves it as it is. */
  rememberMapping: boolean
}

/**
 * Saves a checked file: the upload record and its facts, or for a roster the new team list.
 * A file with errors is recorded as failed, with its row errors and no values.
 */
export async function commitFile(tx: Tx, companyId: string, company: CompanyContext, input: CommitInput): Promise<{ uploadId: string; failed: boolean }> {
  const { check } = input
  const failed = check.errors.length > 0 || (input.source === "roster" ? check.roster.length === 0 : check.facts.length === 0)
  const errors = check.errors.length > 0 ? check.errors : failed ? [{ row: 1, message: "The file has no rows to save." }] : []
  const uploadId = await saveUpload(
    tx,
    companyId,
    {
      source: input.source,
      fileName: input.fileName,
      storagePath: input.storagePath,
      via: input.via,
      dropLinkId: input.dropLinkId ?? null,
      rowsRead: check.rowsRead,
      mapping: input.mapping,
      warnings: check.warnings,
      status: failed ? "failed" : "saved",
      errors,
      detail: input.source === "roster" && !failed ? { previousTeams: company.workspace.teams, teams: check.roster.length } : {},
      uploadedBy: input.uploadedBy,
      uploadedByEmail: input.uploadedByEmail,
    },
    failed ? [] : check.facts,
  )
  if (!failed) {
    if (input.rememberMapping) await saveMapping(tx, companyId, input.source, input.mapping)
    if (input.source === "roster") await writeWorkspace(tx, companyId, { ...company.workspace, teams: rosterTeams(company.workspace.teams, check.roster) })
  }
  return { uploadId, failed }
}

/** The new team list: teams keep their ID and function when they stay, and new teams get an ID from their name. */
export function rosterTeams(previous: WorkspaceTeam[], rows: RosterRow[]): WorkspaceTeam[] {
  const byName = new Map(previous.map((team) => [team.name.trim().toLowerCase(), team]))
  const ids = new Set<string>()
  return rows.map((row) => {
    const prior = byName.get(row.name.toLowerCase())
    let id = prior?.id ?? slug(row.name)
    for (let suffix = 2; ids.has(id); suffix++) id = `${slug(row.name)}-${suffix}`
    ids.add(id)
    return {
      ...(prior ?? {}),
      id,
      name: row.name,
      headcount: row.headcount,
      functionId: row.functionId ?? prior?.functionId ?? "engineering",
      roleTitle: row.roleTitle ?? prior?.roleTitle,
    }
  })
}
