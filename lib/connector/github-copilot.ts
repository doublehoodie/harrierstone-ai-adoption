import { addDays, mondayOf, shortDate } from "../dates"
import type { FactRow } from "../ingest"
import type { AdapterOutput, ConnectionSettings, Discovered, LiveAdapter, Project, SyncWindow } from "./adapter"
import { GITHUB_API, githubAppConfig, githubHeaders, installationToken, readInstallation, uninstall, type GithubAppConfig } from "./github-app"
import { ConnectorError, type Http } from "./http"

/*
 * GitHub Copilot, through the HarrierStone GitHub App installed on the client's organization. The "key" stored
 * for this connection is the installation ID; each sync signs its own token.
 * Usage: people active in Copilot per week, per roster team. GitHub publishes no per-team report, so each day's
 * per-person report (users-1-day) is joined with that day's team membership report (user-teams-1-day), as
 * GitHub's own docs describe. Both come as signed links to newline-delimited JSON files.
 * GitHub teams map to roster teams; someone in two matched teams counts in both. GitHub leaves teams with fewer
 * than five Copilot users out of the team report, so their people count for no team. Person IDs are used only
 * to count distinct people inside one sync and aren't saved.
 * No spend: Copilot seats are priced by contract, entered under GitHub Copilot seats.
 */

/** GitHub's daily reports start here. */
const EARLIEST = "2025-10-10"
/** Days fetched at once. Each day is two report requests and their downloads. */
const PARALLEL_DAYS = 4

export interface CopilotDay {
  day: string
  /** People with any Copilot activity that day, by GitHub user ID. */
  active: string[]
  /** GitHub team slugs per person, for that day. */
  teams: Record<string, string[]>
}

export interface CopilotRaw {
  days: CopilotDay[]
  /** Days GitHub had no report for yet. */
  missing: string[]
}

type Row = Record<string, unknown>

const POLICY_OFF =
  "GitHub's Copilot usage metrics policy is off for this organization, so it has no Copilot usage report. The organization needs Copilot Business or Enterprise, and an owner turns the policy on in the organization's Copilot policies. If the organization belongs to an enterprise, an enterprise owner turns it on there."

/** Any activity: a positive count, or any feature marked used. */
export function activeRow(row: Row): boolean {
  for (const name of ["user_initiated_interaction_count", "code_generation_activity_count", "code_acceptance_activity_count"]) {
    const value = Number(row[name])
    if (Number.isFinite(value) && value > 0) return true
  }
  return Object.entries(row).some(([name, value]) => name.startsWith("used_") && value === true)
}

/** Newline-delimited JSON, skipping blank or broken lines. */
export function readLines(text: string): Row[] {
  const out: Row[] = []
  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const value = JSON.parse(trimmed)
      if (value && typeof value === "object" && !Array.isArray(value)) out.push(value as Row)
    } catch {
      // A broken line is skipped; the rest of the file still counts.
    }
  }
  return out
}

const id = (value: unknown) => (typeof value === "number" || (typeof value === "string" && value) ? String(value) : null)

/** One day's two reports, joined. */
export function readDay(day: string, users: Row[], teamRows: Row[]): CopilotDay {
  const active = new Set<string>()
  for (const row of users) {
    const user = id(row.user_id)
    if (user && activeRow(row)) active.add(user)
  }
  const teams: Record<string, string[]> = {}
  for (const row of teamRows) {
    const user = id(row.user_id)
    const slug = typeof row.slug === "string" && row.slug ? row.slug : null
    if (!user || !slug) continue
    const list = (teams[user] ??= [])
    if (!list.includes(slug)) list.push(slug)
  }
  return { day, active: [...active], teams }
}

/** Days of the window that GitHub can have a report for: from October 10, 2025, up to yesterday. */
export function daysOf(window: SyncWindow, today: string): string[] {
  const out: string[] = []
  const end = window.to < today ? window.to : today
  for (let day = window.from < EARLIEST ? EARLIEST : window.from; day < end; day = addDays(day, 1)) out.push(day)
  return out
}

function permissionMessage(error: ConnectorError): ConnectorError {
  // GitHub refuses with the permission header even when the permission is granted and the policy is off.
  if (error.vendorMessage && /policy must be enabled/i.test(error.vendorMessage)) return new ConnectorError("permission", POLICY_OFF, 403)
  const needed = error.neededPermission ? ` It needs: ${error.neededPermission}.` : ""
  return new ConnectorError(
    "permission",
    `GitHub says the HarrierStone app can't read this. An organization owner should accept the app's requested permissions in the organization's GitHub App settings.${needed}`,
    403,
  )
}

/** One report: its download links, then each file. Null when GitHub has none for that day. */
async function report(http: Http, token: string, org: string, name: string, day: string): Promise<Row[] | null> {
  let answer: unknown
  try {
    answer = await http.getJson(`${GITHUB_API}/orgs/${encodeURIComponent(org)}/copilot/metrics/reports/${name}?day=${day}`, githubHeaders(token))
  } catch (error) {
    if (error instanceof ConnectorError && (error.status === 404 || error.status === 204)) return null
    if (error instanceof ConnectorError && error.kind === "permission") throw permissionMessage(error)
    throw error
  }
  const links = (answer as { download_links?: unknown })?.download_links
  if (!Array.isArray(links)) throw new ConnectorError("bad_response", "GitHub sent an answer HarrierStone couldn't read.")
  const rows: Row[] = []
  for (const link of links) {
    if (typeof link !== "string" || !link.startsWith("https://")) continue
    // The links are signed: they carry their own access, so no token goes with them.
    rows.push(...readLines(await http.getText(link, {})))
  }
  return rows
}

function config(): GithubAppConfig {
  const found = githubAppConfig()
  if (!found) throw new ConnectorError("vendor", "HarrierStone's GitHub App isn't set up on this server yet. HarrierStone has been told.")
  return found
}

async function organization(app: GithubAppConfig, http: Http, installationId: string): Promise<{ org: string; token: string }> {
  const installation = await readInstallation(app, http, installationId, Date.now())
  if (installation.suspended) {
    throw new ConnectorError("auth", "The HarrierStone app is suspended in this GitHub organization. An owner can unsuspend it in the organization's GitHub App settings.")
  }
  if (installation.accountType && installation.accountType !== "Organization") {
    throw new ConnectorError("permission", "The HarrierStone app is installed on a personal GitHub account. Install it on the organization that has Copilot.")
  }
  return { org: installation.account, token: await installationToken(app, http, installationId, Date.now()) }
}

export function mapCopilot(raw: CopilotRaw, settings: ConnectionSettings, window: SyncWindow): AdapterOutput {
  const tool = settings.tool.trim() || githubCopilotAdapter.defaultTool
  const byTeam = new Map<string, Set<string>>()
  const everyone = new Map<string, Set<string>>()
  const noTeam = new Map<string, Set<string>>()
  const daysByWeek = new Map<string, number>()
  const unmatched = new Set<string>()
  for (const day of raw.days) {
    if (day.day < window.from || day.day >= window.to) continue
    const week = mondayOf(day.day)
    daysByWeek.set(week, (daysByWeek.get(week) ?? 0) + 1)
    // A matched team in the report that week gets a value, even when nobody in it used Copilot.
    for (const slugs of Object.values(day.teams)) {
      for (const slug of slugs) {
        const team = settings.teamByProject[slug]?.trim()
        if (team && !byTeam.has(`${week}|${team}`)) byTeam.set(`${week}|${team}`, new Set())
      }
    }
    for (const user of day.active) {
      if (!everyone.has(week)) everyone.set(week, new Set())
      everyone.get(week)!.add(user)
      const slugs = day.teams[user] ?? []
      if (slugs.length === 0) {
        if (!noTeam.has(week)) noTeam.set(week, new Set())
        noTeam.get(week)!.add(user)
      }
      for (const slug of slugs) {
        const team = settings.teamByProject[slug]?.trim()
        if (!team) {
          unmatched.add(slug)
          continue
        }
        byTeam.get(`${week}|${team}`)!.add(user)
      }
    }
  }
  const usage: FactRow[] = [...byTeam].map(([key, people]) => {
    const [week, team] = key.split("|")
    return { week, team, metric: "usage.active_users", tool, value: people.size, n: people.size }
  })
  const notes: string[] = []
  const weeks = [...daysByWeek].sort(([a], [b]) => a.localeCompare(b))
  const latest = weeks.filter(([, days]) => days === 7).at(-1)?.[0] ?? weeks.at(-1)?.[0]
  if (latest) {
    const people = everyone.get(latest)?.size ?? 0
    notes.push(`${people} ${people === 1 ? "person" : "people"} used GitHub Copilot in the week of ${shortDate(latest)}, across the organization.`)
    const loose = noTeam.get(latest)?.size ?? 0
    if (loose > 0) {
      notes.push(
        `${loose} of them ${loose === 1 ? "wasn't" : "weren't"} in a team GitHub reports, so they count for no team. GitHub leaves out teams with fewer than 5 Copilot users.`,
      )
    }
  }
  if (unmatched.size > 0) {
    notes.push(`${unmatched.size} GitHub team${unmatched.size === 1 ? " isn't" : "s aren't"} matched to a roster team yet, so their people aren't counted for that team.`)
  }
  if (raw.missing.length > 0) {
    const last = [...raw.missing].sort().at(-1)!
    notes.push(`GitHub had no report for ${raw.missing.length} day${raw.missing.length === 1 ? "" : "s"}, the latest ${shortDate(last)}. GitHub publishes each day's report a day or two late; the next sync fetches the last week again.`)
  }
  const rowsRead = raw.days.reduce((sum, day) => sum + day.active.length + Object.keys(day.teams).length, 0)
  return { facts: { usage }, rowsRead, notes }
}

export const githubCopilotAdapter: LiveAdapter<CopilotRaw> = {
  id: "github-copilot",
  name: "GitHub Copilot",
  vendor: "GitHub",
  method: "app-install",
  keyName: "GitHub App installation",
  setup: [
    "An organization owner clicks Install on GitHub and picks the organization that has Copilot.",
    "GitHub lists the permissions below, then asks the owner to authorize HarrierStone. That confirms they manage the organization.",
    "If the organization belongs to an enterprise, the enterprise's Copilot usage metrics policy must be on.",
  ],
  permissions: [
    "Organization Copilot metrics, read-only: each day's Copilot activity, counted per team.",
    "Members, read-only: the organization's teams, to match them to your roster.",
    "Can't read code, repositories or messages, and changes nothing on GitHub. Disconnecting removes the app from the organization.",
  ],
  writes: ["usage"],
  defaultTool: "GitHub Copilot",
  groupNoun: { one: "GitHub team", many: "GitHub teams" },
  // Each day is about four requests: a first sync of 26 weeks runs in parts of four weeks.
  maxWeeksPerRun: 4,
  matchNote: "People in a GitHub team left company-wide aren't counted as any team's users. Someone in two matched teams counts in both.",
  async test(installationId, http): Promise<{ label: string; discovered: Discovered }> {
    const app = config()
    const { org, token } = await organization(app, http, installationId)
    try {
      await http.getJson(`${GITHUB_API}/orgs/${encodeURIComponent(org)}/copilot/metrics/reports/organization-28-day/latest`, githubHeaders(token))
    } catch (error) {
      if (error instanceof ConnectorError && error.status === 404) throw new ConnectorError("permission", POLICY_OFF, 404)
      if (error instanceof ConnectorError && error.kind === "permission") throw permissionMessage(error)
      throw error
    }
    const projects: Project[] = []
    for (let page = 1; page <= 20; page++) {
      let answer: unknown
      try {
        answer = await http.getJson(`${GITHUB_API}/orgs/${encodeURIComponent(org)}/teams?per_page=100&page=${page}`, githubHeaders(token))
      } catch (error) {
        if (error instanceof ConnectorError && error.kind === "permission") throw permissionMessage(error)
        throw error
      }
      const teams = Array.isArray(answer) ? (answer as Row[]) : []
      for (const team of teams) {
        if (typeof team.slug === "string" && team.slug) projects.push({ id: team.slug, name: typeof team.name === "string" && team.name ? team.name : team.slug })
      }
      if (teams.length < 100) break
    }
    projects.sort((a, b) => a.name.localeCompare(b.name))
    return { label: `GitHub organization ${org}, ${projects.length} team${projects.length === 1 ? "" : "s"}`, discovered: { projects } }
  },
  async fetch(installationId, window, http): Promise<CopilotRaw> {
    const app = config()
    const { org, token } = await organization(app, http, installationId)
    const days = daysOf(window, new Date().toISOString().slice(0, 10))
    const out: CopilotDay[] = []
    const missing: string[] = []
    for (let start = 0; start < days.length; start += PARALLEL_DAYS) {
      const batch = days.slice(start, start + PARALLEL_DAYS)
      const answers = await Promise.all(
        batch.map(async (day) => {
          const users = await report(http, token, org, "users-1-day", day)
          const teams = users ? await report(http, token, org, "user-teams-1-day", day) : null
          return { day, users, teams }
        }),
      )
      for (const answer of answers) {
        if (!answer.users) missing.push(answer.day)
        else out.push(readDay(answer.day, answer.users, answer.teams ?? []))
      }
    }
    if (out.length === 0 && missing.length > 0 && missing.some((day) => day < addDays(new Date().toISOString().slice(0, 10), -4))) {
      throw new ConnectorError("permission", POLICY_OFF, 404)
    }
    return { days: out, missing }
  },
  map: mapCopilot,
  async disconnect(installationId, http) {
    const app = githubAppConfig()
    if (app) await uninstall(app, http, installationId, Date.now())
  },
}
