import { addDays, daysBetween, mondayOf, todayISO, weeksFrom } from "./dates"
import { gaussian, hashSeed, mulberry32 } from "./rng"
import { refreshGraph } from "./chain"
import { upsertCostLine } from "./cost-value"
import { installOrg } from "./org"
import { getTemplate } from "./templates"
import { SECTION_IDS, type Arm, type FunctionId, type InvestmentKind, type Origin, type SegmentId, type Study, type TemplateMetric } from "./types"
import { blankStudy } from "./study"

export interface RosterRow {
  title: string
  team: string
  headcount: number
  arm?: Arm | "unassigned"
}

export const ROSTERS: Record<FunctionId, RosterRow[]> = {
  engineering: [
    { title: "Software Engineer", team: "Platform", headcount: 28 },
    { title: "Engineering Manager", team: "Platform", headcount: 4 },
    { title: "QA Engineer", team: "Platform", headcount: 3 },
    { title: "Developer Advocate", team: "Platform", headcount: 1 },
    { title: "Software Engineer", team: "Product", headcount: 22 },
    { title: "Engineering Manager", team: "Product", headcount: 3 },
    { title: "QA Engineer", team: "Product", headcount: 2 },
    { title: "Developer Advocate", team: "Product", headcount: 1 },
    { title: "Data Engineer", team: "Data", headcount: 12 },
    { title: "Engineering Manager", team: "Data", headcount: 1 },
    { title: "QA Engineer", team: "Data", headcount: 2 },
    { title: "Developer Advocate", team: "Data", headcount: 1 },
    { title: "Mobile Engineer", team: "Mobile", headcount: 15 },
    { title: "Engineering Manager", team: "Mobile", headcount: 2 },
    { title: "QA Engineer", team: "Mobile", headcount: 1 },
    { title: "Security Engineer", team: "Security", headcount: 10 },
    { title: "Engineering Manager", team: "Security", headcount: 1 },
    { title: "QA Engineer", team: "Security", headcount: 1 },
    { title: "Site Reliability Engineer", team: "Reliability", headcount: 11 },
    { title: "Engineering Manager", team: "Reliability", headcount: 1 },
    { title: "QA Engineer", team: "Reliability", headcount: 1 },
    { title: "Developer Advocate", team: "Reliability", headcount: 1 },
  ],
  support: [
    { title: "Customer Support Specialist", team: "Billing", headcount: 20 },
    { title: "Support Lead", team: "Billing", headcount: 4 },
    { title: "Customer Support Specialist", team: "Orders", headcount: 16 },
    { title: "Support Lead", team: "Orders", headcount: 4 },
    { title: "Customer Support Specialist", team: "Trust", headcount: 12 },
    { title: "Support Lead", team: "Trust", headcount: 4 },
    { title: "Customer Support Specialist", team: "Logistics", headcount: 14 },
    { title: "Support Lead", team: "Logistics", headcount: 4 },
  ],
  hr: [
    { title: "Recruiter", team: "Recruiting", headcount: 7 },
    { title: "HR Manager", team: "Recruiting", headcount: 2 },
    { title: "Compensation Specialist", team: "Total rewards", headcount: 6 },
    { title: "HR Manager", team: "Total rewards", headcount: 2 },
    { title: "People Operations", team: "People ops", headcount: 5 },
    { title: "HR Manager", team: "People ops", headcount: 2 },
    { title: "Training Specialist", team: "Learning", headcount: 4 },
    { title: "HR Manager", team: "Learning", headcount: 2 },
  ],
  sales: [
    { title: "Account Executive", team: "East", headcount: 24 },
    { title: "Sales Manager", team: "East", headcount: 4 },
    { title: "Account Executive", team: "West", headcount: 22 },
    { title: "Sales Manager", team: "West", headcount: 4 },
    { title: "Account Executive", team: "Central", headcount: 20 },
    { title: "Sales Manager", team: "Central", headcount: 4 },
    { title: "Account Executive", team: "Public sector", headcount: 18 },
    { title: "Sales Manager", team: "Public sector", headcount: 4 },
  ],
  finance: [
    { title: "Accountant", team: "Close", headcount: 10 },
    { title: "Bookkeeper", team: "Close", headcount: 4 },
    { title: "Financial Analyst", team: "FP&A", headcount: 8 },
    { title: "Accountant", team: "FP&A", headcount: 3 },
    { title: "Bookkeeper", team: "Payables", headcount: 12 },
    { title: "Accountant", team: "Payables", headcount: 4 },
    { title: "Accountant", team: "Revenue", headcount: 8 },
    { title: "Financial Analyst", team: "Revenue", headcount: 4 },
  ],
  marketing: [
    { title: "Product Marketing", team: "Product marketing", headcount: 9 },
    { title: "Marketing Manager", team: "Product marketing", headcount: 3 },
    { title: "Demand Gen", team: "Demand", headcount: 12 },
    { title: "Marketing Manager", team: "Demand", headcount: 3 },
    { title: "Content Marketing", team: "Content", headcount: 7 },
    { title: "Marketing Manager", team: "Content", headcount: 3 },
    { title: "Marketing Manager", team: "Brand", headcount: 5 },
    { title: "Content Marketing", team: "Brand", headcount: 3 },
  ],
  it: [
    { title: "IT Support", team: "Service desk", headcount: 12 },
    { title: "IT Manager", team: "Service desk", headcount: 2 },
    { title: "IT Support", team: "Infrastructure", headcount: 8 },
    { title: "IT Manager", team: "Infrastructure", headcount: 2 },
  ],
  legal: [
    { title: "Lawyer", team: "Commercial", headcount: 8 },
    { title: "Paralegal", team: "Commercial", headcount: 4 },
    { title: "Lawyer", team: "Employment", headcount: 6 },
    { title: "Paralegal", team: "Employment", headcount: 3 },
  ],
  procurement: [
    { title: "Buyer", team: "Sourcing", headcount: 8 },
    { title: "Procurement Manager", team: "Sourcing", headcount: 2 },
    { title: "Buyer", team: "Operations", headcount: 7 },
    { title: "Procurement Manager", team: "Operations", headcount: 2 },
  ],
}

const ARM_PLAN: Record<FunctionId, Record<string, Arm>> = {
  engineering: { Platform: "treatment", Product: "treatment", Data: "treatment", Mobile: "control", Security: "control", Reliability: "control" },
  support: { Billing: "treatment", Orders: "treatment", Trust: "control", Logistics: "control" },
  hr: { Recruiting: "treatment", "Total rewards": "treatment", "People ops": "control", Learning: "control" },
  sales: { East: "treatment", West: "treatment", Central: "control", "Public sector": "control" },
  finance: { Close: "treatment", "FP&A": "treatment", Payables: "control", Revenue: "control" },
  marketing: { "Product marketing": "treatment", Demand: "treatment", Content: "control", Brand: "control" },
  it: { "Service desk": "treatment", Infrastructure: "control" },
  legal: { Commercial: "treatment", Employment: "control" },
  procurement: { Sourcing: "treatment", Operations: "control" },
}

export function loadSampleOrg(study: Study): void {
  installOrg(study, ROSTERS[study.functionId], "synthetic")
  refreshGraph(study)
}

export function fillBaseline(study: Study): void {
  const template = getTemplate(study.functionId)
  const preStart = addDays(study.design.rolloutDate, -8 * 7)
  const periods = weeksFrom(preStart, 8)
  const kept = study.outcomes.filter((point) => point.period >= study.design.rolloutDate)
  const next = [...kept]
  for (const metric of template.metrics) {
    if (!study.metrics.some((item) => item.id === metric.id)) continue
    for (const team of study.teams) {
      if (team.headcount < study.privacyFloor) continue
      periods.forEach((period, index) => {
        next.push({
          period,
          teamId: team.id,
          metricId: metric.id,
          value: roundMetric(metric, draw(metric.demo.baseline, metric.demo.noise, `${study.id}:${team.id}:${metric.id}:pre:${index}`)),
          n: team.headcount,
        })
      })
    }
  }
  study.outcomes = next
  study.origin.outcomes = "synthetic"
}

export function fillMeasurement(study: Study, weeks?: number): void {
  const count = weeks ?? (study.design.plannedPostWeeks || 8)
  const template = getTemplate(study.functionId)
  const periods = weeksFrom(study.design.rolloutDate, count)
  const kept = study.outcomes.filter((point) => point.period < study.design.rolloutDate)
  const next = [...kept]
  for (const metric of template.metrics) {
    if (!study.metrics.some((item) => item.id === metric.id)) continue
    for (const team of study.teams) {
      if (team.arm === "unassigned" || team.headcount < study.privacyFloor) continue
      const shift = team.arm === "treatment" ? metric.demo.treatShift : metric.demo.controlShift
      periods.forEach((period, index) => {
        next.push({
          period,
          teamId: team.id,
          metricId: metric.id,
          value: roundMetric(metric, draw(metric.demo.baseline + shift, metric.demo.noise, `${study.id}:${team.id}:${metric.id}:post:${index}`)),
          n: team.headcount,
        })
      })
    }
  }
  study.outcomes = next
  study.origin.outcomes = "synthetic"
  writeUsage(study, periods)
  writeAgent(study, periods)
  writeBands(study)
  if (count >= (study.design.plannedPostWeeks || count)) {
    writePulse(study, "followup", periods[periods.length - 1] ?? study.design.rolloutDate)
  }
}

const REPLY_RATE = [0, 0, 0.18, 0.33, 0.47]
const USE_CENTER = new Map<string, number>()

function usageRate(studyId: string, teamId: string, index: number): number {
  const jitter = gaussian(mulberry32(hashSeed(`${teamId}:use:${index}`)))
  const center = USE_CENTER.get(studyId) ?? 0.7
  return Math.min(0.95, Math.max(0.05, center + jitter * 0.04))
}

export function repliesFor(day: number, invited: number): number {
  return Math.round(invited * (REPLY_RATE[day] ?? 0))
}

export function seatSnapshot(study: Study, index: number): { active: number; seats: number } | null {
  if (study.investmentKind === "agent" || study.investmentKind === "training") return null
  let active = 0
  let seats = 0
  for (const team of study.teams) {
    if (team.arm !== "treatment") continue
    const rate = usageRate(study.id, team.id, index)
    active += Math.round(team.headcount * rate)
    seats += team.headcount
  }
  if (seats === 0) return null
  return { active, seats }
}

export function appendPostWeek(study: Study, index: number): void {
  const period = addDays(study.design.rolloutDate, index * 7)
  if (study.outcomes.some((point) => point.period === period)) return
  const template = getTemplate(study.functionId)
  for (const metric of template.metrics) {
    if (!study.metrics.some((item) => item.id === metric.id)) continue
    for (const team of study.teams) {
      if (team.arm === "unassigned" || team.headcount < study.privacyFloor) continue
      const shift = team.arm === "treatment" ? metric.demo.treatShift : metric.demo.controlShift
      study.outcomes.push({
        period,
        teamId: team.id,
        metricId: metric.id,
        value: roundMetric(metric, draw(metric.demo.baseline + shift, metric.demo.noise, `${study.id}:${team.id}:${metric.id}:post:${index}`)),
        n: team.headcount,
      })
    }
  }
  appendUsageWeek(study, period, index)
  appendAgentWeek(study, period)
  study.origin.outcomes = "synthetic"
}

function appendUsageWeek(study: Study, period: string, index: number): void {
  if (study.investmentKind === "agent" || study.investmentKind === "training") return
  const monthly = study.functionId === "sales" ? 65 : 39
  study.usage = study.usage.filter((point) => point.period !== period)
  for (const team of study.teams) {
    if (team.arm !== "treatment") continue
    const jitter = gaussian(mulberry32(hashSeed(`${team.id}:use:${index}`)))
    const rate = usageRate(study.id, team.id, index)
    study.usage.push({
      period,
      teamId: team.id,
      activeUsers: Math.round(team.headcount * rate),
      sessionsPerUser: Math.round((8 + jitter) * 10) / 10,
      breadth: Math.round(Math.min(0.9, Math.max(0.2, 0.52 + jitter * 0.05)) * 100) / 100,
      seatCost: Math.round(team.headcount * monthly * (12 / 52)),
      tokenCost: Math.round(team.headcount * 2.1),
    })
  }
  study.origin.usage = "synthetic"
}

function appendAgentWeek(study: Study, period: string): void {
  if (study.investmentKind !== "agent" && study.investmentKind !== "mixed") return
  const metric = study.metrics.find((item) => item.costDenominator)
  if (!metric) return
  const teams = study.teams.filter((team) => team.arm === "treatment")
  if (teams.length === 0) return
  study.agents = study.agents.filter((point) => point.period !== period)
  for (const team of teams) {
    study.agents.push({
      period,
      agent: study.tool || "Agent",
      teamId: team.id,
      spend: Math.round(1400 / teams.length),
      units: team.headcount * 8,
      metricId: metric.id,
    })
  }
}

/** File the next weekday of an open measurement week. The fifth filing closes that week onto the chart. */
export function fileNextDay(study: Study): string {
  const open = study.openWeek
  if (!open) return "This rollout is not waiting on another file."
  if (open.day >= 4) {
    rememberCheckIn(study, open.period, open.invited, open.replies)
    appendPostWeek(study, open.index)
    const next = open.index + 1
    if (next >= study.design.plannedPostWeeks) {
      study.openWeek = undefined
      return "That outcome file closed the last planned week. The decision can be read."
    }
    study.openWeek = {
      period: addDays(study.design.rolloutDate, next * 7),
      index: next,
      day: 0,
      invited: open.invited,
      replies: 0,
    }
    return "That outcome file closed the week. It is now on the chart. The next week has not started arriving."
  }
  open.day += 1
  open.replies = repliesFor(open.day, open.invited)
  if (open.day >= 2 && open.invited > 0) {
    writePulse(study, "followup", addDays(open.period, 1), open.replies / open.invited)
  }
  if (open.day === 1) return "Monday's seat file is in."
  if (open.day === 2) return "The check-in went out to the first wave."
  if (open.day === 3) return "More check-in replies came in."
  return "Replies are still arriving. The outcome file has not closed the week."
}

function rememberCheckIn(study: Study, period: string, invited: number, replies: number): void {
  if (invited < study.privacyFloor || replies <= 0) return
  const rows = study.checkIns ?? []
  study.checkIns = [...rows.filter((row) => row.period !== period), { period, invited, replies }]
}

function writeCheckIns(study: Study, responseRate: number, closedPostWeeks: number): void {
  const floor = study.privacyFloor
  const baselineInvited = study.teams
    .filter((team) => (team.arm === "treatment" || team.arm === "control") && team.headcount >= floor)
    .reduce((sum, team) => sum + team.headcount, 0)
  const wave = study.teams
    .filter((team) => team.arm === "treatment" && team.headcount >= floor)
    .reduce((sum, team) => sum + team.headcount, 0)
  study.checkIns = []
  if (baselineInvited >= floor) {
    study.checkIns.push({
      period: addDays(study.design.rolloutDate, -7),
      invited: baselineInvited,
      replies: Math.round(baselineInvited * responseRate),
    })
  }
  for (let index = 0; index < closedPostWeeks; index += 1) {
    if (wave < floor) continue
    const replies = Math.min(wave, Math.round(wave * responseRate * (0.9 + (index % 3) * 0.04)))
    study.checkIns.push({
      period: addDays(study.design.rolloutDate, index * 7),
      invited: wave,
      replies,
    })
  }
}

export function writePulse(
  study: Study,
  kind: "baseline" | "followup",
  sentAt: string,
  rate = 0.58,
  channel?: "email" | "slack",
): void {
  const template = getTemplate(study.functionId)
  let counted = study.teams.filter((team) => team.arm === "treatment" || team.arm === "control")
  let pooled = false
  if (counted.reduce((sum, team) => sum + team.headcount, 0) === 0) {
    counted = study.teams
      .filter((team) => team.headcount >= study.privacyFloor)
      .map((team) => ({ ...team, arm: "treatment" as const }))
    pooled = true
  }
  const invited = counted.reduce((sum, team) => sum + team.headcount, 0)
  if (invited === 0) return
  const responses = Math.round(invited * rate)
  const chosen = channel ?? (study.investmentKind === "agent" ? "slack" : "email")
  const scores = []
  const suppressed = []
  for (const item of template.pulse) {
    for (const arm of ["treatment", "control"] as const) {
      const head = counted.filter((team) => team.arm === arm).reduce((sum, team) => sum + team.headcount, 0)
      const n = Math.round(responses * (head / invited))
      const base = item.construct === "Cognitive load" ? 3.5 : 3.45
      const bump = arm === "treatment" && kind === "followup" ? (item.construct === "Cognitive load" ? -0.3 : 0.25) : 0
      if (n < study.privacyFloor) {
        if (n > 0) suppressed.push({ arm, construct: item.construct, n })
        continue
      }
      scores.push({ arm, construct: item.construct, mean: Math.round((base + bump) * 100) / 100, n })
    }
  }
  study.pulses = study.pulses.filter((wave) => wave.kind !== kind)
  const tool = study.tool.trim() || "the tool"
  study.pulses.push({
    id: `${kind}-${study.id}`,
    kind,
    channel: chosen,
    sentAt,
    invited,
    responses,
    items: template.pulse.map((item) => ({ ...item, text: item.text.replaceAll("[tool]", tool) })),
    scores,
    suppressed,
    note: pooled ? "Groups were not assigned yet, so this wave is everyone in the study, not a rollout-versus-comparison split." : undefined,
  })
  study.origin.pulse = "synthetic"
  study.pulseSkipped = false
}

function writeUsage(study: Study, periods: string[]): void {
  if (study.investmentKind === "agent" || study.investmentKind === "training") {
    study.usage = []
    if (study.investmentKind === "training" && study.otherSpend === 0) {
      const head = study.teams.filter((team) => team.arm === "treatment").reduce((sum, team) => sum + team.headcount, 0)
      study.otherSpend = head * 500
    }
    return
  }
  const monthly = study.functionId === "sales" ? 65 : 39
  study.usage = []
  for (const team of study.teams) {
    if (team.arm !== "treatment") continue
    periods.forEach((period, index) => {
      const jitter = gaussian(mulberry32(hashSeed(`${team.id}:use:${index}`)))
      const rate = usageRate(study.id, team.id, index)
      study.usage.push({
        period,
        teamId: team.id,
        activeUsers: Math.round(team.headcount * rate),
        sessionsPerUser: Math.round((8 + jitter) * 10) / 10,
        breadth: Math.round(Math.min(0.9, Math.max(0.2, 0.52 + jitter * 0.05)) * 100) / 100,
        seatCost: Math.round(team.headcount * monthly * (12 / 52)),
        tokenCost: Math.round(team.headcount * 2.1),
      })
    })
  }
  study.origin.usage = "synthetic"
}

function writeAgent(study: Study, periods: string[]): void {
  study.agents = []
  if (study.investmentKind !== "agent" && study.investmentKind !== "mixed") return
  const metric = study.metrics.find((item) => item.costDenominator)
  if (!metric) return
  const teams = study.teams.filter((team) => team.arm === "treatment")
  if (teams.length === 0) return
  periods.forEach((period) => {
    teams.forEach((team) => {
      study.agents.push({
        period,
        agent: study.tool || "Agent",
        teamId: team.id,
        spend: Math.round(1400 / teams.length),
        units: team.headcount * 8,
        metricId: metric.id,
      })
    })
  })
  study.origin.usage = "synthetic"
}

function writeBands(study: Study): void {
  if (study.investmentKind === "agent" || study.investmentKind === "training") {
    study.bands = []
    return
  }
  const primary = getTemplate(study.functionId).metrics.find((metric) => metric.id === study.primaryMetricId)
  const shift = primary?.demo.treatShift ?? 0
  const plan: { segment: SegmentId; share: number; sessions: number; breadth: number; portion: number }[] = [
    { segment: "light", share: 0.34, sessions: 2.1, breadth: 0.22, portion: 0.15 },
    { segment: "selective", share: 0.4, sessions: 7.5, breadth: 0.48, portion: 0.4 },
    { segment: "embedded", share: 0.26, sessions: 14, breadth: 0.74, portion: 1 },
  ]
  study.bands = []
  for (const team of study.teams) {
    if (team.arm !== "treatment") continue
    for (const band of plan) {
      const n = Math.round(team.headcount * band.share)
      if (n < study.privacyFloor) continue
      study.bands.push({
        teamId: team.id,
        segment: band.segment,
        n,
        sessionsPerUser: band.sessions,
        breadth: band.breadth,
        primaryDelta: Math.round(shift * band.portion * 10) / 10,
      })
    }
  }
}

function draw(mean: number, noise: number, seedText: string): number {
  return mean + gaussian(mulberry32(hashSeed(seedText))) * noise
}

/** A demo draw with the template's noise and rounding. */
export function drawDemoMetric(metric: TemplateMetric, mean: number, seedText: string): number {
  return roundMetric(metric, draw(mean, metric.demo.noise, seedText))
}

function weekOffset(study: Study, weekStart: string): number {
  return Math.round(daysBetween(study.design.rolloutDate, weekStart) / 7)
}

/**
 * The value the sample generator gives a study team in any week, with the same seed the
 * study's stored rows use. Weeks the study stores return exactly the stored value.
 */
export function demoOutcomeValue(study: Study, teamId: string, metricId: string, weekStart: string): number | null {
  const stored = study.outcomes.find((row) => row.period === weekStart && row.teamId === teamId && row.metricId === metricId)
  if (stored) return stored.value
  const metric = getTemplate(study.functionId).metrics.find((item) => item.id === metricId)
  const team = study.teams.find((item) => item.id === teamId)
  if (!metric || !team) return null
  const offset = weekOffset(study, weekStart)
  if (offset < 0) return drawDemoMetric(metric, metric.demo.baseline, `${study.id}:${team.id}:${metric.id}:pre:${offset + 8}`)
  const shift = team.arm === "treatment" ? metric.demo.treatShift : team.arm === "control" ? metric.demo.controlShift : 0
  return drawDemoMetric(metric, metric.demo.baseline + shift, `${study.id}:${team.id}:${metric.id}:post:${offset}`)
}

/**
 * Team use of the study's tool in a week, 0–1, or null before rollout and for teams that wait.
 * Seats: active people over headcount. Agent: units handled over eligible work items.
 */
export function demoUseShare(study: Study, teamId: string, weekStart: string): number | null {
  const team = study.teams.find((item) => item.id === teamId)
  if (!team || team.arm !== "treatment") return null
  const offset = weekOffset(study, weekStart)
  if (offset < 0 || team.headcount <= 0) return null
  if (study.investmentKind === "agent") {
    const denominator = study.metrics.find((item) => item.costDenominator)
    if (!denominator) return null
    const volume = demoOutcomeValue(study, teamId, denominator.id, weekStart)
    if (volume == null || volume <= 0) return null
    const eligible = denominator.perPerson ? volume * team.headcount : volume
    const stored = study.agents.find((row) => row.period === weekStart && row.teamId === teamId)
    const units = stored?.units ?? team.headcount * 8
    return Math.round(Math.min(1, units / eligible) * 1000) / 1000
  }
  if (study.investmentKind === "training") return null
  const stored = study.usage.find((row) => row.period === weekStart && row.teamId === teamId)
  const active = stored?.activeUsers ?? Math.round(team.headcount * usageRate(study.id, team.id, offset))
  return Math.round((active / team.headcount) * 1000) / 1000
}

function roundMetric(metric: TemplateMetric, value: number): number {
  const safe = metric.unit === "share" ? Math.min(1, Math.max(0, value)) : Math.max(0, value)
  if (metric.unit === "share") return Math.round(safe * 1000) / 1000
  if (metric.unit === "score") return Math.round(safe * 100) / 100
  if (Math.abs(safe) >= 100) return Math.round(safe)
  return Math.round(safe * 100) / 100
}

interface DemoInput {
  id: string
  company: string
  name: string
  functionId: FunctionId
  investmentKind: InvestmentKind
  tool: string
  summary: string
  population: string
  owner: string
  rolloutDate: string
  expandIntoControl: boolean
  extraRoles?: { title: string; headcount: number }[]
  responseRate: number
  /** Measurement weeks to store now. Omit to fill the whole planned window. */
  postWeeks?: number
  /** Center of weekly seat use. Defaults to 0.7. */
  useRate?: number
  seats?: number
  annualCost?: number
  portfolioInvestmentId?: string
  /** A rate the sample study's owner already supplied. */
  valueRate?: { amount: number; unit: string; source: string; owner: string }
  ownerDecision?: { choice: "keep" | "expand" | "cut" | "change" | "extend"; reason: string }
  goal?: { label: string; value?: number }
}

function buildDemo(input: DemoInput): Study {
  const study = blankStudy({
    company: input.company,
    name: input.name,
    functionId: input.functionId,
    investmentKind: input.investmentKind,
    tool: input.tool,
    summary: input.summary,
    population: input.population,
    owner: input.owner,
    rolloutDate: input.rolloutDate,
  })
  study.id = input.id
  study.demo = true
  study.design.expandIntoControl = input.expandIntoControl
  study.design.plannedPostWeeks = 10
  study.design.plannedBaselineWeeks = 4
  study.design.baselineMode = "past"
  study.question = "work_metric"
  installOrg(
    study,
    ROSTERS[input.functionId].map((row) => ({ ...row, headcount: row.headcount })),
    "synthetic",
  )
  const arms = ARM_PLAN[input.functionId]
  for (const team of study.teams) team.arm = arms[team.name] ?? "unassigned"
  for (const role of study.roles) role.reviewed = true
  study.metricsLocked = true
  study.registeredAt = addDays(input.rolloutDate, -21)
  study.design.locked = true
  study.design.lockedAt = addDays(input.rolloutDate, -14)
  study.design.retrospective = false
  study.noticePlanned = true
  study.sections = Object.fromEntries(SECTION_IDS.map((id) => [id, "done"]))
  const weeks = input.postWeeks ?? study.design.plannedPostWeeks
  if (input.useRate != null) USE_CENTER.set(study.id, input.useRate)
  fillBaseline(study)
  fillMeasurement(study, weeks)
  writeCheckIns(study, input.responseRate, weeks)
  writePulse(study, "baseline", addDays(input.rolloutDate, -7), input.responseRate)
  if (weeks >= study.design.plannedPostWeeks) {
    writePulse(study, "followup", addDays(input.rolloutDate, (study.design.plannedPostWeeks - 1) * 7), input.responseRate)
  } else {
    const invited = study.teams.filter((team) => team.arm === "treatment").reduce((sum, team) => sum + team.headcount, 0)
    const period = addDays(input.rolloutDate, weeks * 7)
    const day = Math.max(0, Math.min(4, daysBetween(period, todayISO())))
    study.openWeek = { period, index: weeks, day, invited, replies: repliesFor(day, invited) }
    if (day >= 2 && invited > 0) writePulse(study, "followup", addDays(period, 1), study.openWeek.replies / invited)
  }
  study.useThreshold.confirmed = true
  study.design.barConfirmed = true
  study.design.costComparisonConfirmed = true
  if (input.portfolioInvestmentId) study.portfolioInvestmentId = input.portfolioInvestmentId
  if (input.goal) study.goal = input.goal
  refreshGraph(study)
  const investment = study.graph.nodes.find((node) => node.kind === "investment")
  if (investment) {
    if (input.seats != null) investment.seats = input.seats
    if (input.annualCost != null && input.annualCost > 0) {
      upsertCostLine(investment, input.investmentKind === "agent" ? "usage" : "licenses", input.annualCost, input.investmentKind === "agent" ? "billing" : undefined)
    }
  }
  if (input.valueRate) {
    const value =
      study.graph.nodes.find((node) => node.kind === "value" && node.metricId === study.primaryMetricId) ??
      study.graph.nodes.find((node) => node.kind === "value")
    if (value) {
      const rate = input.valueRate
      value.title = `$${rate.amount} per ${rate.unit}`
      value.conversion = {
        kind: "rate",
        amount: rate.amount,
        unit: rate.unit,
        source: rate.source,
        date: (study.design.lockedAt ?? study.design.rolloutDate).slice(0, 10),
        owner: rate.owner,
        isDefault: false,
        approval: "approved",
        overrides: [],
      }
    }
  }
  if (input.ownerDecision && weeks >= study.design.plannedPostWeeks) {
    study.ownerDecision = {
      choice: input.ownerDecision.choice,
      reason: input.ownerDecision.reason,
      by: input.owner,
      at: addDays(input.rolloutDate, study.design.plannedPostWeeks * 7),
    }
  }
  study.postLiveChanges = []
  return study
}

/** The sample company every portfolio-linked study belongs to. */
export const DEMO_COMPANY = "My company"

/** Sample studies the app loads. Studies from other companies are test fixtures only. */
export function buildAppDemos(): Study[] {
  return buildDemos().filter((study) => study.company === DEMO_COMPANY)
}

export function buildDemos(): Study[] {
  const liveMonday = mondayOf(todayISO())
  const endedRollout = addDays(liveMonday, -16 * 7)
  return [
    buildDemo({
      id: "meridian",
      company: DEMO_COMPANY,
      name: "Cursor for platform engineering",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      summary: "Platform, product, and data engineering are in the first wave. Mobile, security, and reliability are held back. Ten weeks were planned. This week is still being filed.",
      population: "Platform engineering",
      owner: "VP Engineering",
      rolloutDate: addDays(liveMonday, -4 * 7),
      expandIntoControl: true,
      responseRate: 0.62,
      postWeeks: 4,
      seats: 80,
      annualCost: 192_000,
      portfolioInvestmentId: "inv-cursor",
      useRate: 0.78,
      valueRate: {
        amount: 95,
        unit: "hour",
        source: "Finance loaded cost for Platform engineers",
        owner: "VP Engineering",
      },
      goal: { label: "Cover annual seat cost from time saved", value: 192_000 },
    }),
    buildDemo({
      id: "northwind",
      company: "Northwind Robotics",
      name: "GitHub Copilot for product engineering",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "GitHub Copilot",
      summary: "Seat rollout to platform, product, and data engineering. Mobile, security, and reliability stayed on the existing workflow.",
      population: "Product engineering",
      owner: "VP Engineering",
      rolloutDate: "2026-08-17",
      expandIntoControl: true,
      responseRate: 0.64,
      seats: 80,
      annualCost: 192_000,
      valueRate: {
        amount: 95,
        unit: "hour",
        source: "Finance loaded cost",
        owner: "VP Engineering",
      },
      ownerDecision: {
        choice: "expand",
        reason: "Cycle time cleared the bar — expand into the waiting teams.",
      },
    }),
    buildDemo({
      id: "brightline",
      company: DEMO_COMPANY,
      name: "Tier-1 resolution agent",
      functionId: "support",
      investmentKind: "agent",
      tool: "Resolve",
      summary: "An agent closes routine billing and orders tickets. Trust and logistics are specialist desks and are not candidates for it.",
      population: "Customer support",
      owner: "Head of Support",
      rolloutDate: endedRollout,
      expandIntoControl: false,
      responseRate: 0.71,
      seats: 1,
      annualCost: 96_000,
      portfolioInvestmentId: "inv-resolve",
      valueRate: {
        amount: 28,
        unit: "ticket",
        source: "Support ops cost per ticket handled",
        owner: "Head of Support",
      },
      ownerDecision: {
        choice: "keep",
        reason: "Keep running while we fix handoff quality — use never cleared the bar.",
      },
      goal: { label: "Cover agent cost within two quarters", value: 96_000 },
    }),
    buildDemo({
      id: "halcyon",
      company: DEMO_COMPANY,
      name: "ChatGPT Enterprise for recruiting and total rewards",
      functionId: "hr",
      investmentKind: "seats",
      tool: "ChatGPT Enterprise",
      summary: "A small pilot for recruiting and total rewards. People ops and learning are the comparison. The groups are small and the outcome is noisy.",
      population: "People team",
      owner: "CHRO",
      rolloutDate: endedRollout,
      expandIntoControl: true,
      responseRate: 0.34,
      seats: 17,
      annualCost: 12_240,
      portfolioInvestmentId: "inv-chatgpt-hr",
      useRate: 0.55,
      valueRate: {
        amount: 72,
        unit: "hour",
        source: "HR loaded cost for recruiting roles",
        owner: "CHRO",
      },
      ownerDecision: {
        choice: "extend",
        reason: "Sample is too thin to judge — extend measurement another quarter.",
      },
      goal: { label: "Show time saved covers seat cost", value: 12_240 },
    }),
    buildDemo({
      id: "lumen",
      company: DEMO_COMPANY,
      name: "Sales writing assistant",
      functionId: "sales",
      investmentKind: "seats",
      tool: "Sales writing assistant",
      summary: "A writing assistant for East and West. Central and public sector are the comparison. The question was whether win rate moved.",
      population: "Quota-carrying sales",
      owner: "VP Sales",
      rolloutDate: endedRollout,
      expandIntoControl: true,
      responseRate: 0.52,
      seats: 54,
      annualCost: 42_120,
      portfolioInvestmentId: "inv-sales-writing",
      useRate: 0.82,
      valueRate: {
        amount: 180,
        unit: "deal-hour",
        source: "Sales ops time value for AE writing",
        owner: "VP Sales",
      },
      ownerDecision: {
        choice: "cut",
        reason: "Sellers used it, but win rate never cleared the bar — cut the rollout.",
      },
      goal: { label: "Lift win rate enough to cover seat cost", value: 42_120 },
    }),
    buildDemo({
      id: "keel",
      company: "Keel",
      name: "Review assistant for product engineering",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Keel Review",
      summary: "Platform, product, and data engineering used a review assistant. Finance priced an hour saved at $0.25, which does not cover the seat spend.",
      population: "Product engineering",
      owner: "VP Engineering",
      rolloutDate: "2026-08-17",
      expandIntoControl: true,
      responseRate: 0.61,
      seats: 80,
      annualCost: 192_000,
      valueRate: { amount: 0.25, unit: "hour", source: "Finance note", owner: "VP Finance" },
      ownerDecision: {
        choice: "cut",
        reason: "Time moved, but the rate does not cover seat cost.",
      },
    }),
  ]
}
