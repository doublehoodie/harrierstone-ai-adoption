import { addDays, mondayOf, shortDate } from "../dates"
import type { FactRow } from "../ingest"
import type { AdapterOutput, ConnectionSettings, Discovered, LiveAdapter, Project, SyncWindow } from "./adapter"
import { ConnectorError, type Http } from "./http"
import { ANTHROPIC_VERSION } from "./anthropic"

/*
 * Claude Enterprise (claude.ai), through an Analytics key the Primary Owner creates with read:analytics.
 * Usage: people active in claude.ai (chat, Claude Code, Cowork and the rest) per week, from the Analytics
 * API's users report rolled up over each week and grouped by claude.ai group. Groups map to roster teams.
 * The report has only counts per group, so no person's ID or email is read for team counts.
 * Groups can overlap, so a person in two groups matched to two teams counts in both.
 * No spend: Enterprise seats are priced by contract, which is entered separately.
 */

const BASE = "https://api.anthropic.com/v1/organizations/analytics/users"
const EARLIEST = "2026-01-01"

export interface GroupWeek {
  week: string
  groupId: string
  groupName: string
  people: number
}

export interface ClaudeEnterpriseRaw {
  groups: GroupWeek[]
  /** People active company-wide in the latest full week fetched, for the sync log. */
  latest: { week: string; people: number } | null
}

type Row = Record<string, unknown>
type Page = { data?: unknown; next_page?: unknown }

const text = (value: unknown) => (typeof value === "string" && value ? value : null)
const number = (value: unknown) => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}

/** Any recorded activity: a positive count anywhere in the row's metrics. */
export function activity(row: Row): number {
  let total = number(row.web_search_count)
  const walk = (value: unknown) => {
    if (typeof value === "number") total += value > 0 ? value : 0
    else if (value && typeof value === "object") for (const inner of Object.values(value)) walk(inner)
  }
  for (const [name, value] of Object.entries(row)) if (name.endsWith("_metrics")) walk(value)
  return total
}

async function rows(key: string, http: Http, from: string, to: string, grouped: boolean): Promise<Row[]> {
  const out: Row[] = []
  let page: string | null = null
  for (let guard = 0; guard < 100; guard++) {
    const url = new URL(BASE)
    url.searchParams.set("starting_date", from)
    url.searchParams.set("ending_date", to)
    url.searchParams.set("limit", "1000")
    if (grouped) url.searchParams.append("group_by[]", "rbac_group_id")
    if (page) url.searchParams.set("page", page)
    const answer = (await http.getJson(url.toString(), { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION })) as Page
    if (!answer || typeof answer !== "object" || !Array.isArray(answer.data)) {
      throw new ConnectorError("bad_response", "Anthropic sent an answer HarrierStone couldn't read.")
    }
    out.push(...(answer.data as Row[]))
    if (!text(answer.next_page)) break
    page = answer.next_page as string
  }
  return out
}

/** People per group in one grouped report. A row with no activity counts as nobody. */
export function readGroups(week: string, data: Row[]): GroupWeek[] {
  return data.flatMap((row) => {
    const groupId = text(row.rbac_group_id)
    if (!groupId) return []
    const people = activity(row) > 0 ? number(row.distinct_user_count) : 0
    return [{ week, groupId, groupName: text(row.rbac_group_name) ?? groupId, people }]
  })
}

/** Weeks of the window that the API has (from January 1, 2026), each Monday to the next, cut at `to`. */
export function weeksOf(window: SyncWindow): { week: string; from: string; to: string }[] {
  const out: { week: string; from: string; to: string }[] = []
  for (let week = mondayOf(window.from); week < window.to; week = addDays(week, 7)) {
    const from = week < EARLIEST ? EARLIEST : week
    const end = addDays(week, 7)
    const to = end < window.to ? end : window.to
    if (from < to) out.push({ week, from, to })
  }
  return out
}

export function mapClaudeEnterprise(raw: ClaudeEnterpriseRaw, settings: ConnectionSettings, window: SyncWindow): AdapterOutput {
  const tool = settings.tool.trim() || claudeEnterpriseAdapter.defaultTool
  const unmatched = new Set<string>()
  const byTeam = new Map<string, number>()
  for (const row of raw.groups) {
    if (row.week < mondayOf(window.from) || row.week >= window.to) continue
    const team = settings.teamByProject[row.groupId]?.trim()
    if (!team) {
      if (row.people > 0) unmatched.add(row.groupId)
      continue
    }
    const key = `${row.week}|${team}`
    byTeam.set(key, (byTeam.get(key) ?? 0) + row.people)
  }
  const usage: FactRow[] = [...byTeam].map(([key, people]) => {
    const [week, team] = key.split("|")
    return { week, team, metric: "usage.active_users", tool, value: people, n: people }
  })
  const notes: string[] = []
  if (raw.latest) notes.push(`${raw.latest.people} people used Claude in the week of ${shortDate(raw.latest.week)}, across the company.`)
  if (unmatched.size > 0) {
    notes.push(`${unmatched.size} group${unmatched.size === 1 ? " isn't" : "s aren't"} matched to a team yet, so their people aren't counted for any team.`)
  }
  if (raw.groups.length === 0) notes.push("The organization has no claude.ai groups, so people can't be counted per team. Make groups that match your teams in claude.ai.")
  return { facts: { usage }, rowsRead: raw.groups.length, notes }
}

export const claudeEnterpriseAdapter: LiveAdapter<ClaudeEnterpriseRaw> = {
  id: "claude",
  name: "Claude Enterprise",
  vendor: "Anthropic",
  method: "admin-key",
  keyName: "Claude Analytics key",
  setup: [
    "The Primary Owner opens claude.ai, then Admin settings, then API access.",
    "Turn on Analytics API, then create a key with the read:analytics scope and copy it. It's shown only once.",
  ],
  permissions: [
    "Reads how many people were active in claude.ai each week, in each claude.ai group.",
    "Can't read conversations, files or projects, and changes nothing in claude.ai.",
  ],
  writes: ["usage"],
  defaultTool: "Claude",
  groupNoun: { one: "group", many: "groups" },
  // One request a week: a first sync of 26 weeks runs in parts, so each stays well inside Vercel's 60 seconds.
  maxWeeksPerRun: 13,
  matchNote: "People in a group left company-wide aren't counted as any team's users. Someone in two matched groups counts in both teams.",
  wrongKey(key) {
    if (key.startsWith("sk-ant-api")) return "That's a regular API key. Paste the Analytics key the Primary Owner made in claude.ai."
    if (key.startsWith("sk-admin-") || key.startsWith("sk-proj-")) return "That's an OpenAI key. Paste the Analytics key the Primary Owner made in claude.ai."
    return null
  },
  async test(key, http): Promise<{ label: string; discovered: Discovered }> {
    const today = new Date().toISOString().slice(0, 10)
    const recent = await rows(key, http, addDays(today, -31), addDays(today, -1), true)
    const seen = new Map<string, string>()
    for (const row of recent) {
      const id = text(row.rbac_group_id)
      if (id) seen.set(id, text(row.rbac_group_name) ?? id)
    }
    const projects: Project[] = [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
    return { label: `Claude Enterprise organization, ${projects.length} group${projects.length === 1 ? "" : "s"}`, discovered: { projects } }
  },
  async fetch(key, window, http): Promise<ClaudeEnterpriseRaw> {
    const weeks = weeksOf(window)
    const groups: GroupWeek[] = []
    for (const part of weeks) groups.push(...readGroups(part.week, await rows(key, http, part.from, part.to, true)))
    // The company-wide count for the log: the last whole week fetched.
    const full = weeks.filter((part) => part.to === addDays(part.week, 7)).at(-1)
    let latest: ClaudeEnterpriseRaw["latest"] = null
    if (full) {
      const everyone = await rows(key, http, full.from, full.to, false)
      latest = { week: full.week, people: everyone.filter((row) => activity(row) > 0).length }
    }
    return { groups, latest }
  },
  map: mapClaudeEnterprise,
}
