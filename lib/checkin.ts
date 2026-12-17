import { addDays, mondayOf } from "./dates"
import { parseCsv } from "./csv"
import type { FactRow } from "./ingest"
import type { Arm, ChainNode, PulseItem, Study, Team } from "./types"

/*
 * The employee check-in: the questions, who is asked which, when each wave goes out, and how replies become
 * team totals. Approved December 17, 2026 (docs/BUILD_PLAN.md, "Decisions made along the way").
 * Nothing here touches the database or sends email.
 */

export const CHECKIN_INTRO = "Thinking about the past two weeks:"

export const SCALE_LABELS = ["Strongly disagree", "Disagree", "Neither agree nor disagree", "Agree", "Strongly agree"] as const

export interface CheckInQuestion {
  /** 1 to 8. Stored as checkin.q1 to checkin.q8. */
  number: number
  id: string
  /** The name in results. For a reversed question it names the good end, since its average is flipped. */
  construct: string
  /** [tool] is filled in when the question is shown. */
  text: string
  /** Everyone at every wave, or only the group that gets the tool, after go-live. */
  audience: "everyone" | "tool"
  /** Agreeing is the bad end. Averages are shown as 6 minus the raw average, so higher is always better. */
  reverse: boolean
  /** The condition block this question answers, when it does. */
  conditionId?: "manager" | "time"
  source: string
}

export const CHECKIN_QUESTIONS: readonly CheckInQuestion[] = [
  {
    number: 1,
    id: "quality",
    construct: "Quality",
    text: "The work I finished met the standard of quality I hold myself to.",
    audience: "everyone",
    reverse: false,
    source: "HarrierStone",
  },
  {
    number: 2,
    id: "unnecessary",
    construct: "Little unnecessary work",
    text: "I had to carry out tasks at work that were unnecessary, or could be done easier if things were better organized.",
    audience: "everyone",
    reverse: true,
    source: "Matthews, Pineault and Hong (2022), unnecessary illegitimate tasks",
  },
  {
    number: 3,
    id: "load",
    construct: "Effort fits the work",
    text: "My work took more mental effort than it needed to.",
    audience: "everyone",
    reverse: true,
    source: "HarrierStone",
  },
  {
    number: 4,
    id: "autonomy",
    construct: "Autonomy",
    text: "I had real discretion over how I did my work.",
    audience: "everyone",
    reverse: false,
    source: "HarrierStone",
  },
  {
    number: 5,
    id: "useful",
    construct: "Usefulness",
    text: "Using [tool] improves my job performance.",
    audience: "tool",
    reverse: false,
    source: "Davis (1989), perceived usefulness",
  },
  {
    number: 6,
    id: "confidence",
    construct: "Confidence",
    text: "I'm confident in my ability to use [tool] for my core tasks.",
    audience: "tool",
    reverse: false,
    source: "HarrierStone",
  },
  {
    number: 7,
    id: "manager",
    construct: "Manager support",
    text: "My manager has supported my use of [tool].",
    audience: "tool",
    reverse: false,
    conditionId: "manager",
    source: "Adapted from UTAUT, Venkatesh et al. (2003)",
  },
  {
    number: 8,
    id: "time",
    construct: "Time to learn",
    text: "I've had the time I need at work to learn [tool].",
    audience: "tool",
    reverse: false,
    conditionId: "time",
    source: "Adapted from UTAUT, Venkatesh et al. (2003)",
  },
]

/** The questions that become experience scores. Questions 7 and 8 feed the condition blocks instead. */
export const PULSE_ITEMS: PulseItem[] = CHECKIN_QUESTIONS.filter((question) => !question.conditionId).map((question) => ({
  id: question.id,
  construct: question.construct,
  text: question.text,
  ...(question.reverse ? { reverse: true } : {}),
}))

export function fillTool(text: string, tool: string): string {
  return text.replaceAll("[tool]", tool.trim() || "the tool")
}

export type WaveSlot = "baseline" | "mid" | "final"
export type WaveKind = "baseline" | "followup"

/** Questions one person is asked: the tool questions only reach the group that has the tool, after go-live. */
export function questionsFor(kind: WaveKind, arm: Arm): CheckInQuestion[] {
  const toolQuestions = kind === "followup" && arm === "treatment"
  return CHECKIN_QUESTIONS.filter((question) => question.audience === "everyone" || toolQuestions)
}

/** Days a wave takes replies. */
export const REPLY_DAYS = 14
/** Email addresses are deleted this many days after the last wave closes. */
export const KEEP_RECIPIENTS_DAYS = 30
export const MAX_RECIPIENTS = 5000

export interface PlannedWave {
  slot: WaveSlot
  kind: WaveKind
  sendOn: string
  closesOn: string
  remindOn: string | null
  /** The Monday of the send week. Results are filed under it. */
  week: string
}

export function experienceNode(study: Study): ChainNode | undefined {
  return study.graph?.nodes.find((node) => node.kind === "experience")
}

/** Groups the check-in can reach: assigned groups at or over the privacy floor, or every such group when none is assigned. */
export function checkInGroups(study: Study): Team[] {
  const eligible = study.teams.filter((team) => team.headcount >= study.privacyFloor)
  const assigned = eligible.filter((team) => team.arm === "treatment" || team.arm === "control")
  return assigned.length > 0 ? assigned : eligible
}

/** The groups chosen on the Experience block, or every group the check-in can reach. */
export function audienceGroups(study: Study, node: ChainNode | undefined = experienceNode(study)): Team[] {
  const groups = checkInGroups(study)
  if (!node?.audienceTeamIds) return groups
  const chosen = new Set(node.audienceTeamIds)
  return groups.filter((group) => chosen.has(group.id))
}

/** A group that isn't assigned is asked as if it has the tool, the same as a study with no comparison group. */
export function armOf(team: Team): Arm {
  return team.arm === "control" ? "control" : "treatment"
}

/** Baseline before go-live, then the last measurement week, with a mid-point when the block asks for one. */
export function planWaves(study: Study, node: ChainNode | undefined = experienceNode(study)): PlannedWave[] {
  const rollout = study.design.rolloutDate
  const posts = Math.max(1, study.design.plannedPostWeeks)
  const reminder = node?.reminderDays ?? 3
  const wave = (slot: WaveSlot, sendOn: string): PlannedWave => ({
    slot,
    kind: slot === "baseline" ? "baseline" : "followup",
    sendOn,
    closesOn: addDays(sendOn, REPLY_DAYS),
    remindOn: reminder > 0 && reminder < REPLY_DAYS ? addDays(sendOn, reminder) : null,
    week: mondayOf(sendOn),
  })
  const waves = [wave("baseline", node?.baselineSendOn || addDays(rollout, -7))]
  const last = addDays(rollout, (posts - 1) * 7)
  if (node?.followUpWeek === "mid") {
    const mid = addDays(rollout, Math.max(1, Math.round((posts - 1) / 2)) * 7)
    if (mid < last) waves.push(wave("mid", mid))
  }
  waves.push(wave("final", last))
  return waves
}

export const SLOT_LABEL: Record<WaveSlot, string> = { baseline: "Baseline", mid: "Mid-point", final: "Follow-up" }

export interface RecipientRow {
  email: string
  teamId: string
}

/** The same rule as invitations. Kept here so this file stays safe to load in the browser. */
function validEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254
}

const EMAIL_HEADERS = ["email", "email_address", "work_email", "e_mail", "mail"]
const TEAM_HEADERS = ["team", "group", "team_name", "department"]

/** Reads the recipient list: one row per person, with an email column and a team column. */
export function parseRecipients(csv: string, study: Study, node?: ChainNode): { rows: RecipientRow[]; errors: string[]; warnings: string[] } {
  const table = parseCsv(csv)
  const emailKey = EMAIL_HEADERS.find((key) => table.headers.includes(key))
  const teamKey = TEAM_HEADERS.find((key) => table.headers.includes(key))
  if (!emailKey || !teamKey) {
    return { rows: [], errors: ["The file needs two columns: email and team."], warnings: [] }
  }
  const groups = audienceGroups(study, node)
  const byName = new Map(groups.map((team) => [team.name.trim().toLowerCase(), team]))
  const known = new Map(study.teams.map((team) => [team.name.trim().toLowerCase(), team]))
  const seen = new Set<string>()
  const rows: RecipientRow[] = []
  const errors: string[] = []
  const skipped = new Map<string, number>()
  let duplicates = 0
  table.rows.forEach((row, index) => {
    const line = index + 2
    const email = (row[emailKey] ?? "").trim().toLowerCase()
    const teamName = (row[teamKey] ?? "").trim()
    if (!email && !teamName) return
    if (!validEmailAddress(email)) {
      errors.push(`Row ${line}: "${email || "(blank)"}" isn't an email address.`)
      return
    }
    const team = byName.get(teamName.toLowerCase())
    if (!team) {
      if (known.has(teamName.toLowerCase())) skipped.set(teamName, (skipped.get(teamName) ?? 0) + 1)
      else errors.push(`Row ${line}: "${teamName || "(blank)"}" isn't a group in this study.`)
      return
    }
    if (seen.has(email)) {
      duplicates += 1
      return
    }
    seen.add(email)
    rows.push({ email, teamId: team.id })
  })
  const warnings: string[] = []
  for (const [name, count] of skipped) {
    warnings.push(`${count} ${count === 1 ? "person" : "people"} in ${name} left out. That group doesn't receive the check-in.`)
  }
  if (duplicates > 0) warnings.push(`${duplicates} repeated ${duplicates === 1 ? "address was" : "addresses were"} kept once.`)
  if (rows.length > MAX_RECIPIENTS) {
    return { rows: [], errors: [`The list has ${rows.length} people. The most a study can send to is ${MAX_RECIPIENTS}.`], warnings }
  }
  return { rows, errors, warnings }
}

export interface WaveAnswer {
  teamId: string
  question: number
  value: number
}

export interface WaveTeamCount {
  teamId: string
  invited: number
  replied: number
}

/**
 * One closed wave as weekly facts, per group: how many were asked, how many replied, and each question's raw average.
 * An average from fewer people than the privacy floor is never saved.
 */
export function waveFacts(input: {
  week: string
  tool: string
  teams: Team[]
  counts: WaveTeamCount[]
  answers: WaveAnswer[]
  floor: number
}): { facts: FactRow[]; hidden: number } {
  const names = new Map(input.teams.map((team) => [team.id, team.name]))
  const facts: FactRow[] = []
  let hidden = 0
  for (const count of input.counts) {
    const team = names.get(count.teamId)
    if (!team || count.invited === 0) continue
    const base = { week: input.week, team, tool: input.tool }
    facts.push({ ...base, metric: "checkin.invited", value: count.invited, n: count.invited })
    facts.push({ ...base, metric: "checkin.replies", value: count.replied, n: count.replied })
    for (const question of CHECKIN_QUESTIONS) {
      const values = input.answers.filter((answer) => answer.teamId === count.teamId && answer.question === question.number).map((answer) => answer.value)
      if (values.length === 0) continue
      if (values.length < input.floor) {
        hidden += 1
        continue
      }
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length
      facts.push({ ...base, metric: `checkin.q${question.number}`, value: Math.round(mean * 1000) / 1000, n: values.length })
    }
  }
  return { facts, hidden }
}

/** A reply: question number to an answer from 1 to 5. Skipped questions are left out. */
export function cleanAnswers(form: Record<string, string | undefined>, asked: CheckInQuestion[]): { question: number; value: number }[] {
  const out: { question: number; value: number }[] = []
  for (const question of asked) {
    const raw = form[`q${question.number}`]
    if (raw == null || raw === "" || raw === "skip") continue
    const value = Number(raw)
    if (Number.isInteger(value) && value >= 1 && value <= 5) out.push({ question: question.number, value })
  }
  return out
}

/** What the Experience block shows about sending. Counts only, never an address. */
export interface CheckInPanel {
  /** Email is set up on this server. */
  mailReady: boolean
  /** Addresses can be stored (the encryption key is set). */
  storeReady: boolean
  recipients: { teamId: string; people: number }[]
  stopped: number
  waves: {
    slot: WaveSlot
    sentAt: string
    closesAt: string
    invited: number
    emailed: number
    replied: number
    resultsSaved: boolean
    byTeam: { teamId: string; invited: number; replied: number }[]
  }[]
}
