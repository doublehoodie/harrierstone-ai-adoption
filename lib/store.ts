import "server-only"
import { cookies } from "next/headers"
import { cache } from "react"
import { unstable_noStore as noStore } from "next/cache"
import { buildDemoWorkspace } from "./always-on-demo"
import { defaultThreshold, ensureDefaultGroups, isBuiltinGroup, refreshGraph } from "./chain"
import { bindLiveSources, overlayConnections, storedConnections } from "./connector/overlay"
import { liveConnections, openInvites } from "./connector/store"
import { currentFacts } from "./data-repo"
import { database } from "./db"
import { applyFacts } from "./facts"
import { ensureTeamRoles } from "./org"
import { can, deniedMessage, type Capability } from "./permissions"
import {
  SAMPLE_COMPANY_ID,
  SAMPLE_COMPANY_NAME,
  addAssistantTokens as addTokens,
  recordAudit,
  assistantTokens,
  calendarWorkspace,
  deleteStudyRow,
  memberCompanies,
  pausedCompanyNames,
  readStudies,
  readStudy,
  readWorkspace,
  runAs,
  seedSample,
  writeStudy,
  writeWorkspace,
  type Actor,
  type Role,
  type Tx,
} from "./repo"
import { currentViewer, type Viewer } from "./session"
import { buildAppDemos } from "./synthetic"
import type { Study } from "./types"
import { defaultWorkspace, normalizeWorkspace, type Workspace } from "./workspace"

/*
 * Studies and workspaces live in Supabase Postgres, one company per account.
 * Every call runs as the request's user, so row-level security decides what it can read and write.
 *
 * A signed-in member works in one of their companies at a time (the hs_company cookie picks which),
 * with the role they hold there, and can switch to viewing the Sample company.
 * A guest or visitor has no user, so it reads the Sample company only.
 */

const DEMO_ORDER = ["meridian", "brightline", "halcyon", "lumen"]

/** Set while a member is viewing the Sample company instead of their own. */
export const SAMPLE_VIEW_COOKIE = "hs_view"
/** Which of a member's companies they are working in. */
export const COMPANY_COOKIE = "hs_company"

export const SAMPLE_READ_ONLY = "Sample data is read-only. Changes here are not saved."

export class SampleReadOnlyError extends Error {
  constructor() {
    super(SAMPLE_READ_ONLY)
    this.name = "SampleReadOnlyError"
  }
}

export interface CompanyChoice {
  id: string
  name: string
  role: Role
}

export interface Access {
  viewer: Viewer | null
  /** The companies this member belongs to. Empty for guests and visitors. */
  companies: CompanyChoice[]
  companyId: string
  sample: boolean
  /** The member's role in the company in view. Null on the Sample company, for guests and for visitors. */
  role: Role | null
  /** The member's companies that HarrierStone has paused. They are hidden; this says why. */
  paused: string[]
}

interface Context extends Access {
  actor: Actor
  /** Who assistant tokens are counted against: the company, or one guest visit. */
  actorKey: string
}

const context = cache(async (): Promise<Context> => {
  noStore()
  const viewer = await currentViewer()
  if (viewer?.kind === "member") {
    const actor = { userId: viewer.userId }
    const [companies, paused] = await runAs(database(), actor, (tx) => Promise.all([memberCompanies(tx), pausedCompanyNames(tx)]))
    const jar = await cookies()
    const chosen = companies.find((company) => company.id === jar.get(COMPANY_COOKIE)?.value) ?? companies[0]
    if (!chosen || jar.get(SAMPLE_VIEW_COOKIE)?.value === "sample") {
      return { viewer, companies, actor, companyId: SAMPLE_COMPANY_ID, sample: true, role: null, actorKey: `user:${viewer.userId}`, paused }
    }
    return { viewer, companies, actor, companyId: chosen.id, sample: false, role: chosen.role, actorKey: "company", paused }
  }
  const actorKey = viewer?.kind === "guest" ? `guest:${viewer.sid}` : "visitor"
  return { viewer, companies: [], actor: { userId: null }, companyId: SAMPLE_COMPANY_ID, sample: true, role: null, actorKey, paused: [] }
})

/** Who is asking, which company is in view, and their role there. */
export async function currentAccess(): Promise<Access> {
  const { viewer, companies, companyId, sample, role, paused } = await context()
  return { viewer, companies, companyId, sample, role, paused }
}

/**
 * The check at the top of every server action that changes something.
 * Returns the refusal to send back, or null when the change may go ahead.
 */
export async function guard(capability: Capability): Promise<{ ok: false; error: string } | null> {
  const ctx = await context()
  if (ctx.sample) return { ok: false, error: SAMPLE_READ_ONLY }
  if (!can(ctx.role, capability)) return { ok: false, error: deniedMessage(ctx.role) }
  return null
}

/** True when the request may do this. For hiding controls; actions still call guard. */
/** Whether to show a control. On the Sample company everything shows; the action answers with the read-only notice. */
export async function shows(capability: Capability): Promise<boolean> {
  const { sample, role } = await context()
  return sample || can(role, capability)
}

export async function allowed(capability: Capability): Promise<boolean> {
  return (await guard(capability)) === null
}

/**
 * Appends to the company's audit log as the signed-in member. Does nothing on the Sample company or without a member.
 * A failure is logged, not thrown: the change it describes has already been saved.
 */
export async function audit(action: string, target: string | null, detail: Record<string, unknown> = {}): Promise<void> {
  const ctx = await context()
  if (ctx.sample || !ctx.actor.userId) return
  try {
    await runAs(database(), ctx.actor, (tx) => recordAudit(tx, ctx.companyId, action, target, detail))
  } catch (error) {
    console.error("Audit entry not saved", action, error)
  }
}

/** Runs work as the signed-in member in the company in view, under row-level security. */
export async function asMember<T>(work: (tx: Tx, companyId: string) => Promise<T>): Promise<T> {
  const ctx = await context()
  return runAs(database(), ctx.actor, (tx) => work(tx, ctx.companyId))
}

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
    if (!ctx.sample) {
      const [live, invites] = await Promise.all([liveConnections(tx, ctx.companyId), openInvites(tx, ctx.companyId)])
      workspace.connections = overlayConnections(workspace.connections, live, invites)
    }
    return { ...workspace, sample: ctx.sample, kestrelTokensUsed: tokens }
  })
}

export async function saveWorkspace(workspace: Workspace): Promise<void> {
  await run(async (tx, ctx) => {
    if (ctx.sample) throw new SampleReadOnlyError()
    await writeWorkspace(tx, ctx.companyId, { ...workspace, connections: storedConnections(workspace.connections) })
  })
}

/** A client company's uploaded weekly facts. The Sample company keeps its measurements inside each study. */
async function factsInForce(tx: Tx, ctx: Context) {
  return ctx.sample ? [] : currentFacts(tx, ctx.companyId)
}

export async function listStudies(): Promise<Study[]> {
  const workspace = await getWorkspace()
  const [studies, facts] = await run((tx, ctx) => Promise.all([readStudies(tx, ctx.companyId), factsInForce(tx, ctx)]))
  const normalized = studies.map((study) => bound(applyFacts(normalizeStudy(study, workspace.company), facts), workspace))
  const demos = normalized.filter((study) => study.demo).sort((a, b) => DEMO_ORDER.indexOf(a.id) - DEMO_ORDER.indexOf(b.id))
  const own = normalized.filter((study) => !study.demo).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return [...demos, ...own]
}

export async function getStudy(id: string): Promise<Study | null> {
  const [study, facts] = await run((tx, ctx) => Promise.all([readStudy(tx, ctx.companyId, id), factsInForce(tx, ctx)]))
  if (!study) return null
  const workspace = await getWorkspace()
  return bound(applyFacts(normalizeStudy(study, workspace.company), facts), workspace)
}

/** A client company's blocks follow its real connections. Sample studies keep their catalog sources. */
function bound(study: Study, workspace: Workspace): Study {
  return workspace.sample || study.demo ? study : bindLiveSources(study, workspace.connections)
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
 * Uses the admin connection. Callers must check the viewer is a platform admin first.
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

const VIEW_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 }

/** Switches a member between their company and the Sample company. */
export async function setSampleView(sample: boolean): Promise<void> {
  const jar = await cookies()
  if (sample) jar.set(SAMPLE_VIEW_COOKIE, "sample", VIEW_COOKIE_OPTIONS)
  else jar.delete(SAMPLE_VIEW_COOKIE)
}

/** Works in another of the member's companies. Refused for a company they do not belong to. */
export async function setActiveCompany(companyId: string): Promise<boolean> {
  const ctx = await context()
  if (!ctx.companies.some((company) => company.id === companyId)) return false
  const jar = await cookies()
  jar.set(COMPANY_COOKIE, companyId, VIEW_COOKIE_OPTIONS)
  jar.delete(SAMPLE_VIEW_COOKIE)
  return true
}
