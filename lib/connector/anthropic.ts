import { addDays, mondayOf } from "../dates"
import type { FactRow } from "../ingest"
import type { AdapterOutput, ConnectionSettings, Discovered, LiveAdapter, Project, SyncWindow } from "./adapter"
import { ConnectorError, type Http } from "./http"

/*
 * Anthropic API (Claude Console organizations), through an Admin API key.
 * Built on the Usage and Cost Analytics API (beta), which replaced the legacy usage_report and cost_report.
 * Spend: daily cost per workspace, summed per week, saved as token spend. Amounts arrive in cents.
 * Usage: people (user actors) who made requests, counted per week and team. Requests made with API keys or
 * service accounts aren't people and aren't counted. User IDs are counted in memory and never stored.
 * Workspaces map to roster teams; an unmatched workspace's cost is saved company-wide.
 */

const BASE = "https://api.anthropic.com/v1/organizations"
export const ANTHROPIC_VERSION = "2026-10-21"
export const ANTHROPIC_ANALYTICS_BETA = "analytics-usage-cost-2026-08-24"
/** The analytics API answers at most 31 days per request and nothing before this date. */
const MAX_DAYS = 31
const EARLIEST = "2026-01-01"
/** The default workspace has no ID in reports. */
export const DEFAULT_WORKSPACE = "default"

export interface AnthropicCostRow {
  day: string
  workspaceId: string
  cents: number
}

export interface AnthropicUsageRow {
  day: string
  workspaceId: string
  userId: string | null
  requests: number
}

export interface AnthropicRaw {
  costs: AnthropicCostRow[]
  usage: AnthropicUsageRow[]
}

type Page = { data?: unknown; has_more?: unknown; next_page?: unknown }
type Row = Record<string, unknown>

function headers(key: string, beta: boolean): Record<string, string> {
  return { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION, ...(beta ? { "anthropic-beta": ANTHROPIC_ANALYTICS_BETA } : {}) }
}

function asPage(value: unknown, vendor = "Anthropic"): Page {
  if (!value || typeof value !== "object" || !Array.isArray((value as Page).data)) {
    throw new ConnectorError("bad_response", `${vendor} sent an answer HarrierStone couldn't read.`)
  }
  return value as Page
}

const text = (value: unknown) => (typeof value === "string" && value ? value : null)
const number = (value: unknown) => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}
const group = (row: Row) => (row.group && typeof row.group === "object" ? (row.group as Row) : {})

/** Every row of an analytics report, following next_page while has_more. */
async function report(key: string, http: Http, path: string, params: [string, string][]): Promise<Row[]> {
  const out: Row[] = []
  let page: string | null = null
  for (let guard = 0; guard < 100; guard++) {
    const url = new URL(`${BASE}/${path}`)
    for (const [name, value] of params) url.searchParams.append(name, value)
    url.searchParams.set("limit", "1000")
    if (page) url.searchParams.set("page", page)
    const answer = asPage(await http.getJson(url.toString(), headers(key, true)))
    out.push(...(answer.data as Row[]))
    if (answer.has_more !== true || !text(answer.next_page)) break
    page = answer.next_page as string
  }
  return out
}

/** The window split into requests of at most 31 days, clipped to the first day the API has. */
export function chunks(window: SyncWindow): SyncWindow[] {
  const out: SyncWindow[] = []
  let from = window.from < EARLIEST ? EARLIEST : window.from
  while (from < window.to) {
    const end = addDays(from, MAX_DAYS)
    const to = end < window.to ? end : window.to
    out.push({ from, to })
    from = to
  }
  return out
}

const range = (part: SyncWindow): [string, string][] => [
  ["starting_at", `${part.from}T00:00:00Z`],
  ["ending_at", `${part.to}T00:00:00Z`],
  ["time_bucket_width", "1d"],
]

export function readCosts(rows: Row[]): AnthropicCostRow[] {
  return rows.flatMap((row) => {
    const day = text(row.starting_at)?.slice(0, 10)
    const cost = (row.cost ?? {}) as Row
    if (!day) return []
    if (text(cost.currency) && cost.currency !== "USD") {
      throw new ConnectorError("bad_response", "Anthropic reported cost in a currency other than US dollars, which HarrierStone can't use yet.")
    }
    return [{ day, workspaceId: text(group(row).workspace_id) ?? DEFAULT_WORKSPACE, cents: number(cost.amount) }]
  })
}

export function readUsage(rows: Row[]): AnthropicUsageRow[] {
  return rows.flatMap((row) => {
    const day = text(row.starting_at)?.slice(0, 10)
    if (!day) return []
    const g = group(row)
    const actor = (g.actor && typeof g.actor === "object" ? g.actor : {}) as Row
    const person = actor.type === "user_actor" ? text(actor.user_id) : null
    const usage = (row.usage ?? {}) as Row
    return [{ day, workspaceId: text(g.workspace_id) ?? DEFAULT_WORKSPACE, userId: person, requests: number(usage.requests) }]
  })
}

async function listWorkspaces(key: string, http: Http): Promise<Project[]> {
  const workspaces: Project[] = [{ id: DEFAULT_WORKSPACE, name: "Default workspace" }]
  let after: string | null = null
  for (let guard = 0; guard < 50; guard++) {
    const url = new URL(`${BASE}/workspaces`)
    url.searchParams.set("limit", "100")
    url.searchParams.set("include_archived", "true")
    if (after) url.searchParams.set("after_id", after)
    const page = asPage(await http.getJson(url.toString(), headers(key, false))) as Page & { last_id?: unknown }
    for (const item of page.data as Row[]) {
      const id = text(item.id)
      if (id) workspaces.push({ id, name: text(item.name) ?? id })
    }
    if (page.has_more !== true || !text(page.last_id)) break
    after = page.last_id as string
  }
  return workspaces
}

export function mapAnthropic(raw: AnthropicRaw, settings: ConnectionSettings, window: SyncWindow): AdapterOutput {
  const tool = settings.tool.trim() || anthropicAdapter.defaultTool
  const teamOf = (workspaceId: string) => settings.teamByProject[workspaceId]?.trim() || null
  const inWindow = (day: string) => day >= window.from && day < window.to
  const unmatched = new Set<string>()

  const spend = new Map<string, number>()
  for (const row of raw.costs) {
    if (!inWindow(row.day) || row.cents === 0) continue
    const team = teamOf(row.workspaceId)
    if (!team) unmatched.add(row.workspaceId)
    const key = `${mondayOf(row.day)}|${team ?? ""}`
    spend.set(key, (spend.get(key) ?? 0) + row.cents / 100)
  }

  const people = new Map<string, Set<string>>()
  let keyOnly = 0
  for (const row of raw.usage) {
    if (!inWindow(row.day) || row.requests <= 0) continue
    if (!row.userId) {
      keyOnly++
      continue
    }
    const team = teamOf(row.workspaceId)
    if (!team) {
      unmatched.add(row.workspaceId)
      continue
    }
    const key = `${mondayOf(row.day)}|${team}`
    const set = people.get(key) ?? new Set<string>()
    set.add(row.userId)
    people.set(key, set)
  }

  const spendFacts: FactRow[] = [...spend].map(([key, value]) => {
    const [week, team] = key.split("|")
    return { week, team, metric: "spend.tokens", tool, value: Math.round(value * 100) / 100, n: null }
  })
  const usageFacts: FactRow[] = [...people].map(([key, users]) => {
    const [week, team] = key.split("|")
    return { week, team, metric: "usage.active_users", tool, value: users.size, n: users.size }
  })
  const notes: string[] = []
  if (unmatched.size > 0) {
    notes.push(
      `${unmatched.size} workspace${unmatched.size === 1 ? " isn't" : "s aren't"} matched to a team yet. Their cost is saved as company-wide, and their people aren't counted.`,
    )
  }
  if (keyOnly > 0 && people.size === 0) {
    notes.push("Requests came through API keys rather than signed-in people, so active people can't be counted. Cost is still saved.")
  }
  return { facts: { spend: spendFacts, usage: usageFacts }, rowsRead: raw.costs.length + raw.usage.length, notes }
}

export const anthropicAdapter: LiveAdapter<AnthropicRaw> = {
  id: "anthropic-api",
  name: "Anthropic API",
  vendor: "Anthropic",
  method: "admin-key",
  keyName: "Anthropic Admin API key",
  setup: [
    "An organization admin opens platform.claude.com, then Settings, then Admin keys.",
    "Create a new Admin API key and copy it. The Claude Console shows it only once.",
  ],
  permissions: [
    "Reads the organization's workspaces, daily cost per workspace and daily requests per person.",
    "Can't read prompts, replies or files, and changes nothing in the Claude Console.",
  ],
  writes: ["spend", "usage"],
  defaultTool: "Anthropic API",
  groupNoun: { one: "workspace", many: "workspaces" },
  matchNote: "A company-wide workspace's cost counts for the whole company, and its people aren't counted as any team's users.",
  wrongKey(key) {
    if (key.startsWith("sk-ant-admin")) return null
    if (key.startsWith("sk-ant-api")) return "That's a regular API key. Paste an Admin API key from Settings, then Admin keys."
    if (key.startsWith("sk-")) return "That isn't an Anthropic Admin API key. They start with sk-ant-admin."
    return null
  },
  async test(key, http): Promise<{ label: string; discovered: Discovered }> {
    const projects = await listWorkspaces(key, http)
    // One day of cost proves the key can read the analytics API, which listing workspaces alone does not.
    const today = new Date().toISOString().slice(0, 10)
    await report(key, http, "analytics/cost", range({ from: addDays(today, -2), to: addDays(today, -1) }))
    const named = projects.length - 1
    return { label: `Claude Console organization, ${named} workspace${named === 1 ? "" : "s"} plus the default`, discovered: { projects } }
  },
  async fetch(key, window, http): Promise<AnthropicRaw> {
    const costs: AnthropicCostRow[] = []
    const usage: AnthropicUsageRow[] = []
    for (const part of chunks(window)) {
      costs.push(...readCosts(await report(key, http, "analytics/cost", [...range(part), ["group_by[]", "workspace_id"]])))
      usage.push(
        ...readUsage(await report(key, http, "analytics/usage", [...range(part), ["group_by[]", "workspace_id"], ["group_by[]", "actor"]])),
      )
    }
    return { costs, usage }
  },
  map: mapAnthropic,
}
