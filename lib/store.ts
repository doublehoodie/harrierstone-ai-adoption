import "server-only"
import fs from "fs"
import path from "path"
import { cache } from "react"
import { unstable_noStore as noStore } from "next/cache"
import { buildDemoWorkspace } from "./always-on-demo"
import { loadGuest, resetGuest, saveGuest } from "./guest-store"
import { currentSession } from "./session"
import { defaultThreshold, ensureDefaultGroups, isBuiltinGroup, refreshGraph } from "./chain"
import { ensureTeamRoles } from "./org"
import { buildAppDemos } from "./synthetic"
import type { Study } from "./types"
import { normalizeWorkspace, type Workspace } from "./workspace"

const VERSION = 19
const DEMO_ORDER = ["meridian", "brightline", "halcyon", "lumen"]
/** Leftover non-sample studies deleted in the Pass 1 sample-data reset (UI_STANDARD). */
const DROP_STUDY_IDS = new Set([
  "7125f0ae-555c-41f4-93f7-f50d463dd3fb",
  "80d06d60-5bea-46ba-b605-84139cc20987",
  "eb2cad09-24f4-4e01-9659-32d8f855f0fd",
  "7740245f-9ebc-44e5-9714-6cafae2c3957",
  "80407ca1-974e-402a-96f2-d40cbbe4791b",
  "c09e8f07-1ca4-4b7c-95f9-532f2ba83471",
  "e0b321be-15e7-49af-b721-9ef20c0fee61",
  "a46e9862-6b50-4ec7-bf69-461cc0334981",
  "5a347c08-c6ea-44ce-a9f3-f9a57cb1d9b3",
  "bc2880bd-7c67-426b-a7ee-c860bbc8db3f",
  "9dccea74-3f4c-4887-bdcd-e36a081b93d4",
  "6e247f51-d4dc-4a51-910a-ab4f6e6760d4",
])

interface DB {
  version: number
  studies: Study[]
  workspace?: Workspace
}

let memory: DB | null = null
let chosenFile: string | null | undefined

function writableFile(): string | null {
  if (chosenFile !== undefined) return chosenFile
  const candidates = [path.join(process.cwd(), "data", "db.json"), path.join("/tmp", "harrierstone-db.json")]
  for (const candidate of candidates) {
    try {
      fs.mkdirSync(path.dirname(candidate), { recursive: true })
      fs.accessSync(path.dirname(candidate), fs.constants.W_OK)
      chosenFile = candidate
      return candidate
    } catch {
      continue
    }
  }
  chosenFile = null
  return null
}

function writeDb(db: DB): void {
  memory = db
  const file = writableFile()
  if (!file) return
  try {
    fs.writeFileSync(/*turbopackIgnore: true*/ file, JSON.stringify(db))
  } catch {
    chosenFile = null
  }
}

export function readDb(): DB {
  noStore()
  if (memory?.version === VERSION) return memory
  memory = null
  const file = writableFile()
  try {
    if (!file) throw new Error("No writable store")
    const parsed = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as DB
    if (!parsed || parsed.version !== VERSION || !Array.isArray(parsed.studies)) {
      const user = Array.isArray(parsed?.studies)
        ? parsed.studies.filter((study) => !study.demo && !DROP_STUDY_IDS.has(study.id))
        : []
      const demos = buildAppDemos()
      const next = {
        version: VERSION,
        studies: [...demos, ...user],
        workspace: buildDemoWorkspace(parsed?.workspace, demos),
      }
      writeDb(next)
      return next
    }
    memory = parsed
    if (!memory.workspace?.investments?.length) {
      memory.workspace = buildDemoWorkspace(memory.workspace, demoStudies(memory))
      writeDb(memory)
    }
    return memory
  } catch {
    const demos = buildAppDemos()
    const next = { version: VERSION, studies: demos, workspace: buildDemoWorkspace(undefined, demos) }
    writeDb(next)
    return next
  }
}

function demoStudies(db: DB): Study[] {
  const demos = db.studies.filter((study) => study.demo)
  return demos.length > 0 ? demos : buildAppDemos()
}

/** The company is the account's. A value stored on an older study is ignored. */
const LEGACY_USE_PREFIX = "Use \u00b7 "

function normalizeStudy(study: Study, company: string): Study {
  study.company = company
  if (!study.useThreshold) {
    study.useThreshold = defaultThreshold(study.investmentKind)
    if (study.design.locked) study.useThreshold.confirmed = true
  }
  if (!Number.isFinite(study.design.plannedBaselineWeeks) || study.design.plannedBaselineWeeks < 2) {
    study.design.plannedBaselineWeeks = 4
  }
  if (study.design.baselineMode !== "past" && study.design.baselineMode !== "forward") {
    study.design.baselineMode = "past"
  }
  if (study.question === undefined) study.question = null
  if (!study.graph?.nodes) refreshGraph(study)
  else {
    const builtins = (study.graph.groups ?? []).some((group) => isBuiltinGroup(group))
    ensureDefaultGroups(study.graph, builtins ? new Set(study.graph.nodes.map((node) => node.id)) : undefined)
  }
  for (const team of study.teams) ensureTeamRoles(team)
  for (const node of study.graph.nodes) {
    if (node.kind === "use" && node.title.startsWith(LEGACY_USE_PREFIX)) node.title = node.title.slice(LEGACY_USE_PREFIX.length)
  }
  return study
}

type Handle = { db: DB; save: (db: DB) => void }

const open = cache(async (): Promise<Handle> => {
  noStore()
  try {
    const session = await currentSession()
    if (session?.role === "guest") {
      const sid = session.sid
      return { db: loadGuest(sid), save: (db) => saveGuest(sid, db) }
    }
  } catch {
    /* Called outside a request. Use the shared demo. */
  }
  return { db: readDb(), save: writeDb }
})

export async function listStudies(): Promise<Study[]> {
  const { db } = await open()
  const company = normalizeWorkspace(db.workspace ?? buildDemoWorkspace(undefined, demoStudies(db))).company
  const studies = db.studies.map((study) => normalizeStudy(study, company))
  const demos = studies.filter((study) => study.demo).sort((a, b) => DEMO_ORDER.indexOf(a.id) - DEMO_ORDER.indexOf(b.id))
  const own = studies.filter((study) => !study.demo).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return [...demos, ...own]
}

export async function getStudy(id: string): Promise<Study | null> {
  const { db } = await open()
  const study = db.studies.find((item) => item.id === id) ?? null
  if (!study) return null
  const company = normalizeWorkspace(db.workspace ?? buildDemoWorkspace(undefined, demoStudies(db))).company
  return normalizeStudy(study, company)
}

export const SAMPLE_READ_ONLY = "Sample data is read-only. Changes here are not saved."

/** Sample studies are read-only, except in a guest's private copy of the sample. */
export async function isReadOnlySample(study: Study): Promise<boolean> {
  if (!study.demo) return false
  try {
    const session = await currentSession()
    return session?.role !== "guest"
  } catch {
    return true
  }
}

export async function saveStudy(study: Study): Promise<void> {
  if (await isReadOnlySample(study)) {
    const { db } = await open()
    const fresh = buildAppDemos().find((item) => item.id === study.id)
    const index = db.studies.findIndex((item) => item.id === study.id)
    if (fresh && index >= 0) db.studies[index] = fresh
    return
  }
  const { db, save } = await open()
  const index = db.studies.findIndex((item) => item.id === study.id)
  if (index === -1) db.studies.push(study)
  else db.studies[index] = study
  save(db)
}

export async function removeStudy(id: string): Promise<void> {
  const { db, save } = await open()
  db.studies = db.studies.filter((study) => study.id !== id)
  save(db)
}

export async function resetDemos(): Promise<void> {
  try {
    const session = await currentSession()
    if (session?.role === "guest") {
      resetGuest(session.sid)
      return
    }
  } catch {
    /* Shared reset below. */
  }
  const db = readDb()
  const own = db.studies.filter((study) => !study.demo && !DROP_STUDY_IDS.has(study.id))
  const demos = buildAppDemos()
  writeDb({ version: VERSION, studies: [...demos, ...own], workspace: buildDemoWorkspace(db.workspace, demos) })
}

export async function getWorkspace(): Promise<Workspace> {
  const { db, save } = await open()
  if (!db.workspace?.investments?.length) {
    db.workspace = buildDemoWorkspace(db.workspace, demoStudies(db))
    save(db)
  }
  return normalizeWorkspace(db.workspace)
}

export async function saveWorkspace(workspace: Workspace): Promise<void> {
  const { db, save } = await open()
  db.workspace = workspace
  save(db)
}

/** The company feed. Guest sessions are not searched, so a guest link cannot be minted here. */
export function workspaceForCalendarToken(token: string): Workspace | null {
  if (token.length < 32) return null
  const workspace = normalizeWorkspace(readDb().workspace)
  return workspace.calendarToken === token ? workspace : null
}
