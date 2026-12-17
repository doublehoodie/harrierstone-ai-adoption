import type { Source } from "../db/schema"
import { CHECKIN_QUESTIONS } from "./checkin"
import { normalizeHeader } from "./csv"
import { addDays, mondayOf, shortDate } from "./dates"
import { FUNCTION_LABEL } from "./templates"
import type { FunctionId } from "./types"

/*
 * File ingestion: templates, column mapping and checks for each source.
 * Pure functions only, so tests run them directly. Reading the bytes of a CSV or Excel file is in read-table.ts.
 *
 * A file becomes weekly facts: one row per week, team, metric and tool, holding team totals only.
 * The roster is the exception: it replaces the company's team list instead.
 */

export type FieldKind = "date" | "team" | "text" | "number" | "count" | "share" | "money" | "person" | "function" | "category"

export interface FieldSpec {
  key: string
  label: string
  required: boolean
  kind: FieldKind
  /** Header names this field is guessed from, already normalized. */
  aliases: string[]
  help: string
}

export interface SourceSpec {
  source: Source
  label: string
  /** One sentence on what the file holds. */
  summary: string
  fields: FieldSpec[]
}

const WEEK: FieldSpec = {
  key: "week",
  label: "Week",
  required: true,
  kind: "date",
  aliases: ["week", "week_start", "week_of", "period", "date", "day"],
  help: "Any date in the week, such as 2026-11-02 or 11/2/2026. It is stored as that week's Monday.",
}

const TEAM: FieldSpec = {
  key: "team",
  label: "Team",
  required: true,
  kind: "team",
  aliases: ["team", "team_name", "department", "group", "org", "queue"],
  help: "A team name from your roster.",
}

const TOOL: FieldSpec = {
  key: "tool",
  label: "Tool",
  required: false,
  kind: "text",
  aliases: ["tool", "product", "app", "application", "vendor"],
  help: "The tool the row is about, such as Cursor. Leave it out when the file covers one tool for every study.",
}

export const SOURCE_SPECS: Record<Source, SourceSpec> = {
  usage: {
    source: "usage",
    label: "Usage",
    summary: "Weekly use of a tool by team: active users, sessions and breadth.",
    fields: [
      WEEK,
      TEAM,
      TOOL,
      {
        key: "active_users",
        label: "Active users",
        required: false,
        kind: "count",
        aliases: ["active_users", "weekly_active_users", "wau", "active", "users"],
        help: "People who used the tool that week. Needed unless each row is one person.",
      },
      {
        key: "sessions_per_user",
        label: "Sessions per user",
        required: false,
        kind: "number",
        aliases: ["sessions_per_user", "uses_per_user", "sessions", "messages", "requests"],
        help: "Average sessions per active user that week. When each row is one person, that person's sessions.",
      },
      {
        key: "breadth",
        label: "Breadth",
        required: false,
        kind: "share",
        aliases: ["breadth", "feature_breadth", "task_breadth"],
        help: "Share of tasks or features used, from 0 to 1, or as a percent such as 45%.",
      },
      {
        key: "person",
        label: "Person (rolled up)",
        required: false,
        kind: "person",
        aliases: [],
        help: "Map this only when each row is one person. Rows are counted into team totals and the column is never stored.",
      },
    ],
  },
  outcomes: {
    source: "outcomes",
    label: "Outcomes",
    summary: "Weekly results by team for a metric one of your studies measures.",
    fields: [
      WEEK,
      TEAM,
      {
        key: "metric",
        label: "Metric",
        required: true,
        kind: "text",
        aliases: ["metric", "metric_id", "measure", "kpi"],
        help: "The metric's name or ID, as it appears in a study.",
      },
      { key: "value", label: "Value", required: true, kind: "number", aliases: ["value", "result", "amount", "score"], help: "The team's value for that week." },
      {
        key: "n",
        label: "People counted",
        required: false,
        kind: "count",
        aliases: ["n", "people", "sample", "respondents", "headcount", "count"],
        help: "How many people the value covers. Leave it out to use the team's headcount.",
      },
    ],
  },
  spend: {
    source: "spend",
    label: "Spend",
    summary: "What a tool cost, by week or month: seats, tokens and other charges.",
    fields: [
      { ...WEEK, label: "Week or month", aliases: ["week", "month", "period", "date", "invoice_date", "billing_date"], help: "A date, or a month such as 2026-11. A month is stored on its first Monday." },
      { ...TOOL, required: true, help: "The tool the charge is for, such as Cursor." },
      {
        key: "category",
        label: "Category",
        required: false,
        kind: "category",
        aliases: ["category", "type", "kind", "line_item"],
        help: "Seats, tokens or other. Leave it out when every row is seats.",
      },
      { key: "amount", label: "Amount (US dollars)", required: true, kind: "money", aliases: ["amount", "spend", "cost", "total", "usd"], help: "The charge in US dollars, such as 1200 or $1,200.00." },
      { ...TEAM, required: false, help: "A team from your roster, when the charge belongs to one team. Leave it out for company-wide charges." },
    ],
  },
  roster: {
    source: "roster",
    label: "Roster",
    summary: "Your teams, their function and headcount. Saving it replaces the company's team list.",
    fields: [
      { ...TEAM, kind: "text", help: "The team's name. Other files must use the same names." },
      {
        key: "function",
        label: "Function",
        required: false,
        kind: "function",
        aliases: ["function", "business_function", "division"],
        help: `One of ${Object.values(FUNCTION_LABEL).join(", ")}. Needed for teams that are new to your roster.`,
      },
      { key: "title", label: "Job title", required: false, kind: "text", aliases: ["title", "job_title", "role", "job"], help: "A title in the team. Use one row per title to split a team's headcount." },
      { key: "headcount", label: "Headcount", required: true, kind: "count", aliases: ["headcount", "people", "employees", "count", "n"], help: "People in the team, or with that title in the team." },
    ],
  },
  checkins: {
    source: "checkins",
    label: "Check-in import",
    summary: "Check-in replies collected outside HarrierStone, as team totals.",
    fields: [
      WEEK,
      TEAM,
      { key: "invited", label: "Invited", required: true, kind: "count", aliases: ["invited", "sent", "recipients"], help: "People asked to reply that week." },
      { key: "replies", label: "Replies", required: true, kind: "count", aliases: ["replies", "responses", "responded", "completed"], help: "People who replied." },
      ...CHECKIN_QUESTIONS.map(
        (question): FieldSpec => ({
          key: `q${question.number}`,
          label: `Question ${question.number} average`,
          required: false,
          kind: "number",
          aliases: [`q${question.number}`, `question_${question.number}`, `item_${question.number}`, `q${question.number}_average`],
          help: `The team's average answer from 1 (strongly disagree) to 5 (strongly agree), as answered: "${question.text}"${question.reverse ? " Don't reverse it. HarrierStone does." : ""}`,
        }),
      ),
    ],
  },
}

export const SOURCE_ORDER: Source[] = ["roster", "usage", "outcomes", "spend", "checkins"]

/** Header columns that name a person. Outside a person mapping they are left out. */
const PERSON_HEADERS = new Set([
  "email",
  "email_address",
  "user_email",
  "name",
  "full_name",
  "first_name",
  "last_name",
  "employee_id",
  "employeeid",
  "user_id",
  "userid",
  "user",
  "employee",
  "public_id",
])

/** Columns that name a person: the mapped person column, and any column with a name-like header. Never shown back. */
export function personColumns(headers: string[], mapping: Mapping): number[] {
  return headers.flatMap((header, index) => (PERSON_HEADERS.has(headerKey(header)) || header === mapping.person ? [index] : []))
}

/** A file read into memory. Row numbers in messages count the header as row 1. */
export interface RawTable {
  headers: string[]
  rows: string[][]
}

/** Field key to the header it reads from (as written in the file). */
export type Mapping = Record<string, string | null>

export interface FactRow {
  week: string
  team: string
  metric: string
  tool: string
  value: number
  n: number | null
}

export interface RosterRow {
  name: string
  functionId: FunctionId | null
  headcount: number
  roleTitle: string | null
}

export interface RowError {
  row: number
  message: string
}

export interface CheckContext {
  /** Team names in the company's roster. */
  teams: string[]
  /** Metrics the company's studies measure. */
  metrics: { id: string; name: string }[]
  /** Teams already in the roster, with their function, so a roster file may leave function out for them. */
  rosterFunctions?: Record<string, FunctionId>
  today: string
}

export interface CheckResult {
  facts: FactRow[]
  roster: RosterRow[]
  errors: RowError[]
  /** Errors past the first 50 are counted, not listed. */
  moreErrors: number
  warnings: string[]
  rowsRead: number
  /** True when rows were people and got rolled up. The original file is then not kept. */
  personLevel: boolean
  /** Weeks in the file, with how many values each holds. */
  weeks: { week: string; values: number }[]
}

const MAX_LISTED_ERRORS = 50

export function headerKey(value: string): string {
  return normalizeHeader(value)
}

/**
 * Picks a header for each field: the saved mapping where its headers are still in the file, otherwise by name.
 * Each header is used once.
 */
export function guessMapping(source: Source, headers: string[], saved?: Mapping | null): Mapping {
  const spec = SOURCE_SPECS[source]
  const byKey = new Map(headers.map((header) => [headerKey(header), header]))
  const used = new Set<string>()
  const mapping: Mapping = {}
  for (const field of spec.fields) {
    const remembered = saved?.[field.key]
    if (remembered && headers.includes(remembered) && !used.has(remembered)) {
      mapping[field.key] = remembered
      used.add(remembered)
      continue
    }
    if (saved && field.key in saved && saved[field.key] === null) {
      mapping[field.key] = null
      continue
    }
    const found = field.aliases.map((alias) => byKey.get(alias)).find((header) => header && !used.has(header)) ?? null
    mapping[field.key] = found
    if (found) used.add(found)
  }
  // A usage export with one row per person (an email column, no active users) is rolled up by the email column.
  if (source === "usage" && !saved && !mapping.active_users && !mapping.person) {
    const person = headers.find((header) => PERSON_HEADERS.has(headerKey(header)) && !used.has(header))
    if (person) mapping.person = person
  }
  return mapping
}

/** Only fields of this source, only headers in the file, and each header once. */
export function cleanMapping(source: Source, headers: string[], input: Mapping): Mapping {
  const used = new Set<string>()
  const mapping: Mapping = {}
  for (const field of SOURCE_SPECS[source].fields) {
    const header = input[field.key]
    if (header && headers.includes(header) && !used.has(header)) {
      mapping[field.key] = header
      used.add(header)
    } else mapping[field.key] = null
  }
  return mapping
}

/** Turns a date cell into a Monday. Accepts 2026-11-02, 11/2/2026, 2026-11 and 2026-11-02T00:00:00. */
export function weekOf(value: string, monthAllowed: boolean): string | null {
  const trimmed = value.trim()
  let iso: string | null = null
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/)
  const usMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  const monthMatch = trimmed.match(/^(\d{4})-(\d{1,2})$/)
  if (isoMatch) iso = `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`
  else if (usMatch) iso = `${usMatch[3]}-${usMatch[1].padStart(2, "0")}-${usMatch[2].padStart(2, "0")}`
  else if (monthMatch && monthAllowed) {
    const first = `${monthMatch[1]}-${monthMatch[2].padStart(2, "0")}-01`
    if (!realDate(first)) return null
    const monday = mondayOf(first)
    return monday < first ? addDays(monday, 7) : monday
  }
  if (!iso || !realDate(iso)) return null
  return mondayOf(iso)
}

function realDate(iso: string): boolean {
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso
}

type Parsed = { ok: true; value: number } | { ok: false; message: string }

function parseNumber(raw: string, kind: FieldKind, label: string): Parsed {
  const trimmed = raw.trim()
  const percent = trimmed.endsWith("%")
  const cleaned = trimmed.replace(/[$,%\s]/g, "")
  const value = Number(cleaned)
  if (cleaned === "" || !Number.isFinite(value)) return { ok: false, message: `${label} is "${raw}", which isn't a number.` }
  if (kind === "share") {
    const share = percent ? value / 100 : value
    if (share < 0 || share > 1) {
      return { ok: false, message: percent ? `${label} is ${raw}. Use a percent from 0% to 100%.` : `${label} is ${raw}. Write it as a share from 0 to 1, such as 0.45, or as 45%.` }
    }
    return { ok: true, value: share }
  }
  if (percent) return { ok: false, message: `${label} is ${raw}. Write it without a percent sign.` }
  if ((kind === "count" || kind === "money") && value < 0) return { ok: false, message: `${label} is ${raw}. It can't be negative.` }
  if (kind === "count" && !Number.isInteger(value)) return { ok: false, message: `${label} is ${raw}. Use a whole number of people.` }
  return { ok: true, value }
}

const FUNCTION_BY_NAME = new Map<string, FunctionId>(
  (Object.entries(FUNCTION_LABEL) as [FunctionId, string][]).flatMap(([id, label]) => [
    [id, id],
    [label.toLowerCase(), id],
    [headerKey(label), id],
  ]),
)
FUNCTION_BY_NAME.set("support", "support")
FUNCTION_BY_NAME.set("customer_support", "support")
FUNCTION_BY_NAME.set("operations", "procurement")
FUNCTION_BY_NAME.set("human_resources", "hr")
FUNCTION_BY_NAME.set("people", "hr")

function categoryOf(raw: string): "seats" | "tokens" | "other" | null {
  const value = raw.trim().toLowerCase()
  if (!value) return "seats"
  if (/seat|licen|subscription|per user/.test(value)) return "seats"
  if (/token|api|model|usage|credit|compute/.test(value)) return "tokens"
  if (/other|fee|support|service|training|setup/.test(value)) return "other"
  return null
}

/**
 * Checks a file against its mapping and turns it into facts (or roster rows).
 * Every problem comes back with its row number. Nothing is saved here.
 */
export function checkTable(source: Source, table: RawTable, input: Mapping, ctx: CheckContext): CheckResult {
  const spec = SOURCE_SPECS[source]
  const mapping = cleanMapping(source, table.headers, input)
  const errors: RowError[] = []
  const warnings: string[] = []
  const addError = (row: number, message: string) => errors.push({ row, message })
  const index = new Map(table.headers.map((header, position) => [header, position]))
  const cell = (row: string[], key: string) => {
    const header = mapping[key]
    if (!header) return ""
    return (row[index.get(header) ?? -1] ?? "").trim()
  }

  const personLevel = source === "usage" && Boolean(mapping.person)
  const missing = spec.fields.filter((field) => field.required && !mapping[field.key])
  if (source === "usage" && !mapping.active_users && !personLevel) {
    missing.push(spec.fields.find((field) => field.key === "active_users")!)
  }
  if (missing.length > 0) {
    const personHint = source === "usage" && !mapping.active_users && !personLevel ? " If each row is one person, choose the column that names them for Person instead." : ""
    return empty(table, [{ row: 1, message: `Choose a column for ${missing.map((field) => field.label).join(", ")}.${personHint}` }], warnings)
  }
  if (table.rows.length === 0) return empty(table, [{ row: 2, message: "The file has a header row but no data rows." }], warnings)

  const leftOut = table.headers.filter((header) => PERSON_HEADERS.has(headerKey(header)) && header !== mapping.person)
  if (leftOut.length > 0) warnings.push(`Left out ${leftOut.join(", ")}. Names and other personal details are never stored.`)

  const teamByKey = new Map(ctx.teams.map((name) => [name.trim().toLowerCase(), name]))
  const needsTeams = spec.fields.some((field) => field.kind === "team" && (field.required || mapping[field.key]))
  if (needsTeams && teamByKey.size === 0) {
    return empty(table, [{ row: 1, message: "Your roster has no teams yet. Upload your roster first, then this file." }], warnings)
  }
  const metricByKey = new Map<string, string>()
  for (const metric of ctx.metrics) {
    metricByKey.set(metric.id.toLowerCase(), metric.id)
    metricByKey.set(metric.name.trim().toLowerCase(), metric.id)
  }
  const lastWeek = mondayOf(addDays(ctx.today, 0))

  const facts = new Map<string, FactRow & { row: number }>()
  const roster = new Map<string, { name: string; functionId: FunctionId | null; titles: Map<string, { title: string; headcount: number; row: number }>; rows: number[] }>()
  const people = new Map<string, { week: string; team: string; tool: string; people: Set<string>; sessions: number[]; breadth: number[] }>()
  let summed = 0
  let movedToMonday = false

  const addFact = (row: number, fact: FactRow, label: string, sum = false) => {
    const key = `${fact.week}|${fact.team.toLowerCase()}|${fact.metric}|${fact.tool.toLowerCase()}`
    const prior = facts.get(key)
    if (prior && sum) {
      prior.value += fact.value
      summed++
      return
    }
    if (prior) {
      addError(row, `Same ${label} as row ${prior.row}. Keep one of them.`)
      return
    }
    facts.set(key, { ...fact, row })
  }

  table.rows.forEach((raw, position) => {
    const row = position + 2
    const rowErrors: string[] = []
    const number = (key: string): number | null => {
      const field = spec.fields.find((item) => item.key === key)!
      const text = cell(raw, key)
      if (!text) {
        if (field.required) rowErrors.push(`${field.label} is empty.`)
        return null
      }
      const parsed = parseNumber(text, field.kind, field.label)
      if (!parsed.ok) {
        rowErrors.push(parsed.message)
        return null
      }
      return parsed.value
    }

    let week = ""
    if (spec.fields.some((field) => field.key === "week")) {
      const text = cell(raw, "week")
      const parsed = text ? weekOf(text, source === "spend") : null
      if (!text) rowErrors.push("The date is empty.")
      else if (!parsed) rowErrors.push(`"${text}" isn't a date. Use a date such as 2026-11-02 or 11/2/2026${source === "spend" ? ", or a month such as 2026-11" : ""}.`)
      else if (parsed > lastWeek) rowErrors.push(`${text} is in the future.`)
      else {
        week = parsed
        if (!/^\d{4}-\d{1,2}$/.test(text) && weekOf(text, false) !== text.slice(0, 10)) movedToMonday = true
      }
    }

    let team = ""
    const teamField = spec.fields.find((field) => field.key === "team")!
    const teamText = cell(raw, "team")
    if (source === "roster") {
      if (!teamText) rowErrors.push("The team name is empty.")
      team = teamText
    } else if (teamText) {
      const known = teamByKey.get(teamText.toLowerCase())
      if (!known) rowErrors.push(`"${teamText}" isn't a team in your roster. Fix the name, or add the team to your roster first.`)
      else team = known
    } else if (teamField.required) rowErrors.push("The team is empty.")

    const tool = cell(raw, "tool")
    if (source === "spend" && !tool) rowErrors.push("The tool is empty.")

    if (source === "usage") {
      if (personLevel) {
        const person = cell(raw, "person")
        const sessions = number("sessions_per_user")
        const breadth = number("breadth")
        if (!person) rowErrors.push("The person column is empty.")
        if (rowErrors.length === 0) {
          const key = `${week}|${team.toLowerCase()}|${tool.toLowerCase()}`
          const group = people.get(key) ?? { week, team, tool, people: new Set<string>(), sessions: [], breadth: [] }
          if (group.people.has(person.toLowerCase())) rowErrors.push("This person already has a row for this week and team.")
          else {
            group.people.add(person.toLowerCase())
            if (sessions != null) group.sessions.push(sessions)
            if (breadth != null) group.breadth.push(breadth)
            people.set(key, group)
          }
        }
      } else {
        const active = number("active_users")
        const sessions = number("sessions_per_user")
        const breadth = number("breadth")
        if (rowErrors.length === 0) {
          const label = "week, team and tool"
          if (active != null) addFact(row, { week, team, tool, metric: "usage.active_users", value: active, n: active }, label)
          if (sessions != null) addFact(row, { week, team, tool, metric: "usage.sessions_per_user", value: sessions, n: active }, label)
          if (breadth != null) addFact(row, { week, team, tool, metric: "usage.breadth", value: breadth, n: active }, label)
        }
      }
    }

    if (source === "outcomes") {
      const metricText = cell(raw, "metric")
      const metric = metricByKey.get(metricText.toLowerCase())
      if (!metricText) rowErrors.push("The metric is empty.")
      else if (!metric) rowErrors.push(`"${metricText}" isn't a metric in any of your studies. Check the spelling, or add the metric to a study first.`)
      const value = number("value")
      const n = number("n")
      if (rowErrors.length === 0 && metric && value != null) addFact(row, { week, team, tool: "", metric, value, n }, "week, team and metric")
    }

    if (source === "spend") {
      const categoryText = cell(raw, "category")
      const category = categoryOf(categoryText)
      if (!category) rowErrors.push(`Category "${categoryText}" isn't seats, tokens or other.`)
      const amount = number("amount")
      if (rowErrors.length === 0 && category && amount != null) {
        addFact(row, { week, team, tool, metric: `spend.${category}`, value: amount, n: null }, "week, tool, category and team", true)
      }
    }

    if (source === "checkins") {
      const invited = number("invited")
      const replies = number("replies")
      if (invited != null && replies != null && replies > invited) rowErrors.push(`Replies (${replies}) are more than people invited (${invited}).`)
      const scores = CHECKIN_QUESTIONS.map(({ number: item }) => {
        const value = number(`q${item}`)
        if (value != null && (value < 1 || value > 5)) rowErrors.push(`Question ${item} average is ${value}. Use a number from 1 to 5.`)
        return value
      })
      if (rowErrors.length === 0 && invited != null && replies != null) {
        const label = "week and team"
        addFact(row, { week, team, tool: "", metric: "checkin.invited", value: invited, n: invited }, label)
        addFact(row, { week, team, tool: "", metric: "checkin.replies", value: replies, n: replies }, label)
        scores.forEach((value, item) => {
          if (value != null) addFact(row, { week, team, tool: "", metric: `checkin.q${item + 1}`, value, n: replies }, label)
        })
      }
    }

    if (source === "roster") {
      const headcount = number("headcount")
      const functionText = cell(raw, "function")
      const functionId = functionText ? FUNCTION_BY_NAME.get(functionText.toLowerCase()) ?? FUNCTION_BY_NAME.get(headerKey(functionText)) ?? null : null
      if (functionText && !functionId) rowErrors.push(`Function "${functionText}" isn't one of ${Object.values(FUNCTION_LABEL).join(", ")}.`)
      const title = cell(raw, "title")
      if (rowErrors.length === 0 && headcount != null) {
        const key = team.toLowerCase()
        const entry = roster.get(key) ?? { name: team, functionId: null, titles: new Map<string, { title: string; headcount: number; row: number }>(), rows: [] }
        const prior = entry.titles.get(title.toLowerCase())
        if (functionId && entry.functionId && functionId !== entry.functionId) {
          rowErrors.push(`${team} is listed under ${FUNCTION_LABEL[entry.functionId]} in row ${entry.rows[0]} and ${FUNCTION_LABEL[functionId]} here. Use one function per team.`)
        } else if (prior) {
          rowErrors.push(`Same team and title as row ${prior.row}. Keep one of them.`)
        } else {
          entry.functionId = entry.functionId ?? functionId
          entry.titles.set(title.toLowerCase(), { title, headcount, row })
          entry.rows.push(row)
          roster.set(key, entry)
        }
      }
    }

    for (const message of rowErrors) addError(row, message)
  })

  for (const group of people.values()) {
    const active = group.people.size
    const base = { week: group.week, team: group.team, tool: group.tool, n: active }
    facts.set(`${group.week}|${group.team}|usage.active_users|${group.tool}`, { ...base, metric: "usage.active_users", value: active, row: 0 })
    if (group.sessions.length > 0) {
      facts.set(`${group.week}|${group.team}|usage.sessions_per_user|${group.tool}`, { ...base, metric: "usage.sessions_per_user", value: mean(group.sessions), row: 0 })
    }
    if (group.breadth.length > 0) {
      facts.set(`${group.week}|${group.team}|usage.breadth|${group.tool}`, { ...base, metric: "usage.breadth", value: mean(group.breadth), row: 0 })
    }
  }
  if (personLevel && people.size > 0) warnings.push("Each row was one person. They were counted into team totals, and the original file is not kept.")
  if (summed > 0) warnings.push(`${summed} ${summed === 1 ? "row was" : "rows were"} added to another row with the same week, tool, category and team.`)
  if (movedToMonday) warnings.push("Dates are stored as the Monday of their week.")

  const rosterRows: RosterRow[] = []
  if (source === "roster") {
    for (const entry of roster.values()) {
      const functionId = entry.functionId ?? ctx.rosterFunctions?.[entry.name.toLowerCase()] ?? null
      if (!functionId) {
        addError(entry.rows[0], `${entry.name} is new to your roster, so it needs a function (${Object.values(FUNCTION_LABEL).join(", ")}).`)
        continue
      }
      const titles = [...entry.titles.values()]
      const headcount = titles.reduce((sum, item) => sum + item.headcount, 0)
      const largest = titles.filter((item) => item.title).sort((a, b) => b.headcount - a.headcount)[0]
      rosterRows.push({ name: entry.name, functionId, headcount, roleTitle: largest?.title ?? null })
    }
    const dropped = ctx.teams.filter((name) => !roster.has(name.toLowerCase()))
    if (rosterRows.length > 0 && dropped.length > 0) {
      warnings.push(`${dropped.length === 1 ? "This team is" : "These teams are"} not in the file and will leave your roster: ${dropped.join(", ")}.`)
    }
  }

  errors.sort((a, b) => a.row - b.row)
  const factList = [...facts.values()].map(({ row: _row, ...fact }) => fact)
  const weekCounts = new Map<string, number>()
  for (const fact of factList) weekCounts.set(fact.week, (weekCounts.get(fact.week) ?? 0) + 1)
  return {
    facts: errors.length > 0 ? [] : factList,
    roster: errors.length > 0 ? [] : rosterRows,
    errors: errors.slice(0, MAX_LISTED_ERRORS),
    moreErrors: Math.max(0, errors.length - MAX_LISTED_ERRORS),
    warnings,
    rowsRead: table.rows.length,
    personLevel,
    weeks: [...weekCounts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, values]) => ({ week, values })),
  }
}

function empty(table: RawTable, errors: RowError[], warnings: string[]): CheckResult {
  return { facts: [], roster: [], errors, moreErrors: 0, warnings, rowsRead: table.rows.length, personLevel: false, weeks: [] }
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/** One sentence per earlier upload whose values this file would replace. */
export function replacementNotes(
  incoming: FactRow[],
  current: { week: string; team: string; metric: string; tool: string; uploadId: string; fileName: string; createdAt: string }[],
): string[] {
  const keys = new Set(incoming.map((fact) => `${fact.week}|${fact.team.toLowerCase()}|${fact.metric}|${fact.tool.toLowerCase()}`))
  const byUpload = new Map<string, { count: number; fileName: string; createdAt: string }>()
  for (const fact of current) {
    if (!keys.has(`${fact.week}|${fact.team.toLowerCase()}|${fact.metric}|${fact.tool.toLowerCase()}`)) continue
    const entry = byUpload.get(fact.uploadId) ?? { count: 0, fileName: fact.fileName, createdAt: fact.createdAt }
    entry.count++
    byUpload.set(fact.uploadId, entry)
  }
  return [...byUpload.values()].map(
    (entry) => `Replaces ${entry.count} ${entry.count === 1 ? "value" : "values"} from ${entry.fileName}, uploaded ${shortDate(entry.createdAt)}. Rolling this file back brings them back.`,
  )
}

/** The template's header row, for the CSV and Excel downloads. */
export function templateHeaders(source: Source): string[] {
  return SOURCE_SPECS[source].fields.filter((field) => field.kind !== "person").map((field) => field.aliases[0] ?? field.key)
}

export function templateCsv(source: Source): string {
  return `${templateHeaders(source).join(",")}\n`
}

export function isSource(value: string): value is Source {
  return value in SOURCE_SPECS
}
