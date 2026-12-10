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

const VERSION = 16
const DEMO_ORDER = ["meridian", "brightline", "halcyon", "lumen"]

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
    fs.writeFileSync(file, JSON.stringify(db))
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
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as DB
    if (!parsed || parsed.version !== VERSION || !Array.isArray(parsed.studies)) {
      const user = Array.isArray(parsed?.studies) ? parsed.studies.filter((study) => !study.demo) : []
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

export async function saveStudy(study: Study): Promise<void> {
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
  const own = db.studies.filter((study) => !study.demo)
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
