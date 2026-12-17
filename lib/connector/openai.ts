import { addDays, mondayOf } from "../dates"
import type { FactRow } from "../ingest"
import type { AdapterOutput, ConnectionSettings, Discovered, LiveAdapter, Project, SyncWindow } from "./adapter"
import { ConnectorError, type Http } from "./http"

/*
 * OpenAI API platform, through an organization admin key.
 * Spend: daily cost by project, summed per week, saved as token spend.
 * Usage: people who made requests, counted per week and team from per-user daily usage. User IDs are
 * counted in memory and never stored. Projects map to roster teams; an unmatched project's cost is saved as
 * company-wide and its people are not counted.
 */

const BASE = "https://api.openai.com/v1/organization"


export interface OpenAICostRow {
  day: string
  projectId: string | null
  amount: number
}

export interface OpenAIUsageRow {
  day: string
  projectId: string | null
  userId: string | null
  requests: number
}

export interface OpenAIRaw {
  costs: OpenAICostRow[]
  usage: OpenAIUsageRow[]
}

type Page = { data?: unknown; has_more?: unknown; next_page?: unknown; last_id?: unknown }
type Bucket = { start_time?: unknown; results?: unknown }

const unix = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000)
const dayOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10)

function auth(key: string) {
  return { authorization: `Bearer ${key}` }
}

function asPage(value: unknown): Page {
  if (!value || typeof value !== "object" || !Array.isArray((value as Page).data)) {
    throw new ConnectorError("bad_response", "OpenAI sent an answer HarrierStone couldn't read.")
  }
  return value as Page
}

async function listProjects(key: string, http: Http): Promise<Project[]> {
  const projects: Project[] = []
  let after: string | null = null
  for (let guard = 0; guard < 50; guard++) {
    const url = new URL(`${BASE}/projects`)
    url.searchParams.set("limit", "100")
    url.searchParams.set("include_archived", "true")
    if (after) url.searchParams.set("after", after)
    const page = asPage(await http.getJson(url.toString(), auth(key)))
    for (const item of page.data as { id?: unknown; name?: unknown }[]) {
      if (typeof item.id === "string") projects.push({ id: item.id, name: typeof item.name === "string" && item.name ? item.name : item.id })
    }
    if (page.has_more !== true || typeof page.last_id !== "string") break
    after = page.last_id
  }
  return projects
}

/** Every bucket of a usage or cost report over the window, following next_page. */
async function buckets(key: string, http: Http, path: string, window: SyncWindow, groupBy: string[], limit: number): Promise<Bucket[]> {
  const out: Bucket[] = []
  let pageToken: string | null = null
  for (let guard = 0; guard < 100; guard++) {
    const url = new URL(`${BASE}/${path}`)
    url.searchParams.set("start_time", String(unix(window.from)))
    url.searchParams.set("end_time", String(unix(window.to)))
    url.searchParams.set("bucket_width", "1d")
    url.searchParams.set("limit", String(limit))
    for (const group of groupBy) url.searchParams.append("group_by", group)
    if (pageToken) url.searchParams.set("page", pageToken)
    const page = asPage(await http.getJson(url.toString(), auth(key)))
    out.push(...(page.data as Bucket[]))
    if (page.has_more !== true || typeof page.next_page !== "string" || !page.next_page) break
    pageToken = page.next_page
  }
  return out
}

function results(bucket: Bucket): Record<string, unknown>[] {
  return Array.isArray(bucket.results) ? (bucket.results as Record<string, unknown>[]) : []
}

const text = (value: unknown) => (typeof value === "string" && value ? value : null)
const number = (value: unknown) => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}

export function readCosts(pages: Bucket[]): OpenAICostRow[] {
  return pages.flatMap((bucket) => {
    const start = number(bucket.start_time)
    return results(bucket).map((row) => {
      const amount = row.amount as { value?: unknown } | undefined
      return { day: dayOf(start), projectId: text(row.project_id), amount: number(amount?.value) }
    })
  })
}

export function readUsage(pages: Bucket[]): OpenAIUsageRow[] {
  return pages.flatMap((bucket) => {
    const start = number(bucket.start_time)
    return results(bucket).map((row) => ({
      day: dayOf(start),
      projectId: text(row.project_id),
      userId: text(row.user_id),
      requests: number(row.num_model_requests),
    }))
  })
}

export function mapOpenAI(raw: OpenAIRaw, settings: ConnectionSettings, window: SyncWindow): AdapterOutput {
  const tool = settings.tool.trim() || openaiAdapter.defaultTool
  const teamOf = (projectId: string | null) => (projectId ? settings.teamByProject[projectId]?.trim() || null : null)
  const inWindow = (day: string) => day >= window.from && day < window.to
  const unmatched = new Set<string>()

  const spend = new Map<string, number>()
  for (const row of raw.costs) {
    if (!inWindow(row.day) || row.amount === 0) continue
    const team = teamOf(row.projectId)
    if (!team && row.projectId) unmatched.add(row.projectId)
    const key = `${mondayOf(row.day)}|${team ?? ""}`
    spend.set(key, (spend.get(key) ?? 0) + row.amount)
  }

  const people = new Map<string, Set<string>>()
  for (const row of raw.usage) {
    if (!inWindow(row.day) || row.requests <= 0 || !row.userId) continue
    const team = teamOf(row.projectId)
    if (!team) {
      if (row.projectId) unmatched.add(row.projectId)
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
      `${unmatched.size} project${unmatched.size === 1 ? " isn't" : "s aren't"} matched to a team yet. Their cost is saved as company-wide, and their people aren't counted.`,
    )
  }
  return { facts: { spend: spendFacts, usage: usageFacts }, rowsRead: raw.costs.length + raw.usage.length, notes }
}

export const openaiAdapter: LiveAdapter<OpenAIRaw> = {
  id: "openai-api",
  name: "OpenAI API",
  vendor: "OpenAI",
  method: "admin-key",
  keyName: "OpenAI admin key",
  setup: [
    "An organization owner opens platform.openai.com, then Settings, then Admin keys.",
    "Create a new admin key and copy it. OpenAI shows it only once.",
  ],
  permissions: [
    "Reads the organization's projects, daily costs and daily usage per person.",
    "Can't read prompts, replies or files, and changes nothing in OpenAI.",
  ],
  writes: ["spend", "usage"],
  defaultTool: "OpenAI API",
  groupNoun: { one: "project", many: "projects" },
  matchNote: "A company-wide project's cost counts for the whole company, and its people aren't counted as any team's users.",
  wrongKey(key) {
    if (key.startsWith("sk-ant-")) return "That's an Anthropic key. Paste an OpenAI admin key."
    if (/^sk-(proj|svcacct)-/.test(key)) return "That's an OpenAI project key. Paste an admin key from Settings, then Admin keys."
    return null
  },
  async test(key, http): Promise<{ label: string; discovered: Discovered }> {
    const projects = await listProjects(key, http)
    // A cost request for one day proves the key can read costs, which project listing alone does not.
    const today = new Date().toISOString().slice(0, 10)
    await buckets(key, http, "costs", { from: addDays(today, -1), to: today }, [], 1)
    return { label: `OpenAI organization, ${projects.length} project${projects.length === 1 ? "" : "s"}`, discovered: { projects } }
  },
  async fetch(key, window, http): Promise<OpenAIRaw> {
    const costs = readCosts(await buckets(key, http, "costs", window, ["project_id"], 180))
    const usage = readUsage(await buckets(key, http, "usage/completions", window, ["project_id", "user_id"], 31))
    return { costs, usage }
  },
  map: mapOpenAI,
}

