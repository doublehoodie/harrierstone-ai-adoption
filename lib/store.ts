import "server-only"
import { cookies } from "next/headers"
import { cache } from "react"
import { unstable_noStore as noStore } from "next/cache"
import { buildDemoWorkspace } from "./always-on-demo"
import { defaultThreshold, ensureDefaultGroups, isBuiltinGroup, refreshGraph } from "./chain"
import { database } from "./db"
import { ensureTeamRoles } from "./org"
import {
  SAMPLE_COMPANY_ID,
  SAMPLE_COMPANY_NAME,
  addAssistantTokens as addTokens,
  assistantTokens,
  calendarWorkspace,
  deleteStudyRow,
  memberCompanies,
  readStudies,
  readStudy,
  readWorkspace,
  runAs,
  seedSample,
  writeStudy,
  writeWorkspace,
  type Actor,
  type Tx,
} from "./repo"
import { currentSession } from "./session"
import { buildAppDemos } from "./synthetic"
import type { Study } from "./types"
import { defaultWorkspace, normalizeWorkspace, type Workspace } from "./workspace"

/*
 * Studies and workspaces live in Supabase Postgres, one company per account.
 * Every call runs as the request's user, so row-level security decides what it can read and write.
 *
 * Until real sign-in (Stage 2):
 *   a founder session acts as FOUNDER_USER_ID, a member of the founder's company,
 *   and can switch to viewing the Sample company;
 *   a guest or visitor has no user, so it reads the Sample company only.
 */

const DEMO_ORDER = ["meridian", "brightline", "halcyon", "lumen"]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Set while a founder is viewing the Sample company instead of their own. */
export const SAMPLE_VIEW_COOKIE = "hs_view"

export const SAMPLE_READ_ONLY = "Sample data is read-only. Changes here are not saved."

export class SampleReadOnlyError extends Error {
  constructor() {
    super(SAMPLE_READ_ONLY)
    this.name = "SampleReadOnlyError"
  }
}

interface Context {
  actor: Actor
  companyId: string
  sample: boolean
  /** Who assistant tokens are counted against: the company, or one guest visit. */
  actorKey: string
}

function founderUserId(): string {
  const id = process.env.FOUNDER_USER_ID?.trim()
  if (!id || !UUID.test(id)) throw new Error("FOUNDER_USER_ID is not set. Run npm run db:company and add the ID it prints.")
  return id
}

const context = cache(async (): Promise<Context> => {
  noStore()
  const session = await currentSession()
  if (session?.role === "founder") {
    const actor = { userId: founderUserId() }
    const jar = await cookies()
    if (jar.get(SAMPLE_VIEW_COOKIE)?.value === "sample") {
      return { actor, companyId: SAMPLE_COMPANY_ID, sample: true, actorKey: "company" }
    }
    const [company] = await runAs(database(), actor, (tx) => memberCompanies(tx))
    if (!company) throw new Error("This account has no company yet. Run npm run db:company.")
    return { actor, companyId: company.id, sample: false, actorKey: "company" }
  }
  const actorKey = session?.role === "guest" ? `guest:${session.sid}` : "visitor"
  return { actor: { userId: null }, companyId: SAMPLE_COMPANY_ID, sample: true, actorKey }
})

async function run<T>(work: (tx: Tx, ctx: Context) => Promise<T>): Promise<T> {
  const ctx = await context()
  return runAs(database(), ctx.actor, (tx) => work(tx, ctx))
}

const LEGACY_USE_PREFIX = "Use · "

/** The company is the account's. A value stored on an older study is ignored. */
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

export async function getWorkspace(): Promise<Workspace> {
  return run(async (tx, ctx) => {
    const [stored, tokens] = await Promise.all([readWorkspace(tx, ctx.companyId), assistantTokens(tx, ctx.companyId, ctx.actorKey)])
    const workspace = stored ? normalizeWorkspace(stored) : defaultWorkspace()
    return { ...workspace, sample: ctx.sample, kestrelTokensUsed: tokens }
  })
}

export async function saveWorkspace(workspace: Workspace): Promise<void> {
  await run(async (tx, ctx) => {
    if (ctx.sample) throw new SampleReadOnlyError()
    await writeWorkspace(tx, ctx.companyId, workspace)
  })
}

export async function listStudies(): Promise<Study[]> {
  const workspace = await getWorkspace()
  const studies = await run((tx, ctx) => readStudies(tx, ctx.companyId))
  const normalized = studies.map((study) => normalizeStudy(study, workspace.company))
  const demos = normalized.filter((study) => study.demo).sort((a, b) => DEMO_ORDER.indexOf(a.id) - DEMO_ORDER.indexOf(b.id))
  const own = normalized.filter((study) => !study.demo).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return [...demos, ...own]
}

export async function getStudy(id: string): Promise<Study | null> {
  const study = await run((tx, ctx) => readStudy(tx, ctx.companyId, id))
  if (!study) return null
  const workspace = await getWorkspace()
  return normalizeStudy(study, workspace.company)
}

/** True while the request is looking at the Sample company, which nobody can change. */
export async function viewingSample(): Promise<boolean> {
  return (await context()).sample
}

export async function isReadOnlySample(study: Study): Promise<boolean> {
  return study.demo || (await viewingSample())
}

export async function saveStudy(study: Study): Promise<void> {
  await run(async (tx, ctx) => {
    if (ctx.sample) throw new SampleReadOnlyError()
    await writeStudy(tx, ctx.companyId, study)
  })
}

export async function removeStudy(id: string): Promise<void> {
  await run(async (tx, ctx) => {
    if (ctx.sample) throw new SampleReadOnlyError()
    await deleteStudyRow(tx, ctx.companyId, id)
  })
}

/** Adds assistant tokens for this company or guest visit, and returns the new total. */
export async function addAssistantTokens(tokens: number): Promise<number> {
  return run((tx, ctx) => addTokens(tx, ctx.companyId, ctx.actorKey, tokens))
}

/**
 * Rebuilds the Sample company from the generator, so its dates follow today.
 * Uses the admin connection. Callers must check the session is a founder's first.
 */
export async function resetDemos(): Promise<void> {
  const studies = buildAppDemos()
  const workspace = buildDemoWorkspace({ company: SAMPLE_COMPANY_NAME }, studies)
  await seedSample(database(), studies, workspace, SAMPLE_COMPANY_NAME)
}

/** The private calendar feed. Found by its token alone, through a guarded database function. */
export async function workspaceForCalendarToken(token: string): Promise<Workspace | null> {
  if (token.length < 32) return null
  const stored = await runAs(database(), { userId: null }, (tx) => calendarWorkspace(tx, token))
  return stored ? normalizeWorkspace(stored) : null
}

/** Switches a founder between their company and the Sample company. */
export async function setSampleView(sample: boolean): Promise<void> {
  const jar = await cookies()
  if (sample) jar.set(SAMPLE_VIEW_COOKIE, "sample", { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" })
  else jar.delete(SAMPLE_VIEW_COOKIE)
}
