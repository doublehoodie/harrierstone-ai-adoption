import { addDays, daysBetween, mondayOf, todayISO, weeksFrom } from "./dates"
import { definitionDraft } from "./always-on"
import { mapTitle } from "./ontology"
import { gaussian, hashSeed, mulberry32 } from "./rng"
import { slug } from "./study"
import { DEMO_COMPANY, ROSTERS, buildAppDemos, demoOutcomeValue, demoUseShare, drawDemoMetric } from "./synthetic"
import { FUNCTION_LABEL, getTemplate } from "./templates"
import type { FunctionId, Study, TemplateMetric } from "./types"
import type {
  BaselineStream,
  BenchmarkPeer,
  PortfolioInvestment,
  StreamUseWeek,
  StreamWeek,
  Workspace,
  WorkspaceTeam,
} from "./workspace"
import { DEFAULT_RENEWAL_LEAD_DAYS, DEFAULT_STREAM_RETENTION_WEEKS, defaultWorkspace } from "./workspace"

/** Weeks of history every sample stream carries, ending with the last full week. */
export const DEMO_STREAM_WEEKS = 26

const ONET_SWE = "15-1252.00"
const FUNCTIONS: FunctionId[] = ["engineering", "support", "hr", "sales", "marketing", "finance"]

function teamId(name: string): string {
  return `team-${slug(name)}`
}

function teams(): WorkspaceTeam[] {
  const byId = new Map<string, WorkspaceTeam>()
  for (const functionId of FUNCTIONS) {
    for (const row of ROSTERS[functionId]) {
      const id = teamId(row.team)
      const existing = byId.get(id)
      if (existing) {
        existing.headcount += row.headcount
        continue
      }
      byId.set(id, {
        id,
        name: row.team,
        headcount: row.headcount,
        functionId,
        roleTitle: row.title,
        onetCode: mapTitle(row.title)?.code ?? null,
      })
    }
  }
  return [...byId.values()]
}

function samplePeers(): BenchmarkPeer[] {
  const base = [
    { key: "peer-a", did: -8.2, low: -10.1, high: -6.4 },
    { key: "peer-b", did: -6.5, low: -9.0, high: -4.1 },
    { key: "peer-c", did: -11.0, low: -13.2, high: -8.5 },
    { key: "peer-d", did: -5.1, low: -7.4, high: -2.8 },
    { key: "peer-e", did: -9.4, low: -11.8, high: -7.0 },
    { key: "peer-f", did: -7.2, low: -9.5, high: -4.9 },
  ]
  return base.map((row, index) => ({
    id: `bench-eng-cycle-${index}`,
    demo: true as const,
    metricId: "eng.cycle_time",
    onetCode: ONET_SWE,
    companyKey: row.key,
    did: row.did,
    ciLow: row.low,
    ciHigh: row.high,
    groupMinHeadcount: 12,
  }))
}

function withRenewal(
  row: Omit<PortfolioInvestment, "billing" | "renewsEveryMonths" | "endsOn" | "noticeDays" | "autoRenews" | "archived">,
): PortfolioInvestment {
  return {
    ...row,
    billing: { amount: row.costAnnual, basis: "total", period: "year" },
    renewsEveryMonths: 12,
    endsOn: null,
    noticeDays: null,
    autoRenews: true,
    archived: false,
  }
}

function investments(today: string, lastWeek: string, studies: Study[]): PortfolioInvestment[] {
  const live = (studyId: string, fallback: string) => studies.find((study) => study.id === studyId)?.design.rolloutDate ?? fallback
  const ids = (...names: string[]) => names.map(teamId)
  return [
    {
      id: "inv-cursor",
      name: "Cursor for platform engineering",
      tool: "Cursor",
      vendor: "Anysphere",
      kind: "seats",
      functionId: "engineering",
      seats: 80,
      costAnnual: 192_000,
      renewalDate: addDays(today, 60),
      owner: "VP Engineering",
      goLiveDate: live("meridian", addDays(lastWeek, -3 * 7)),
      rolloutTeamIds: ids("Platform", "Product", "Data"),
      waitingTeamIds: ids("Mobile", "Security", "Reliability"),
      useThreshold: 0.5,
      spendYtd: 128_000,
      studyId: "meridian",
    },
    {
      id: "inv-resolve",
      name: "Tier-1 resolution agent",
      tool: "Resolve",
      vendor: "Resolve AI",
      kind: "agent",
      functionId: "support",
      seats: 0,
      costAnnual: 96_000,
      renewalDate: addDays(today, 200),
      owner: "Head of Support",
      goLiveDate: live("brightline", addDays(lastWeek, -15 * 7)),
      rolloutTeamIds: ids("Billing", "Orders"),
      waitingTeamIds: ids("Trust", "Logistics"),
      useThreshold: 0.5,
      spendYtd: 70_000,
      studyId: "brightline",
    },
    {
      id: "inv-chatgpt-hr",
      name: "ChatGPT Enterprise for recruiting and total rewards",
      tool: "ChatGPT Enterprise",
      vendor: "OpenAI",
      kind: "seats",
      functionId: "hr",
      seats: 17,
      costAnnual: 12_240,
      renewalDate: addDays(today, 45),
      owner: "CHRO",
      goLiveDate: live("halcyon", addDays(lastWeek, -15 * 7)),
      rolloutTeamIds: ids("Recruiting", "Total rewards"),
      waitingTeamIds: ids("People ops", "Learning"),
      useThreshold: 0.5,
      spendYtd: 9_200,
      studyId: "halcyon",
    },
    {
      id: "inv-sales-writing",
      name: "Sales writing assistant",
      tool: "Sales writing assistant",
      vendor: "Writer",
      kind: "seats",
      functionId: "sales",
      seats: 54,
      costAnnual: 42_120,
      renewalDate: addDays(today, 100),
      owner: "VP Sales",
      goLiveDate: live("lumen", addDays(lastWeek, -15 * 7)),
      rolloutTeamIds: ids("East", "West"),
      waitingTeamIds: ids("Central", "Public sector"),
      useThreshold: 0.5,
      spendYtd: 31_600,
      studyId: "lumen",
    },
    {
      id: "inv-claude",
      name: "Claude for marketing",
      tool: "Claude",
      vendor: "Anthropic",
      kind: "seats",
      functionId: "marketing",
      seats: 27,
      costAnnual: 9_720,
      renewalDate: addDays(today, 30),
      owner: "CMO",
      goLiveDate: addDays(lastWeek, -11 * 7),
      rolloutTeamIds: ids("Product marketing", "Demand"),
      waitingTeamIds: ids("Content", "Brand"),
      useThreshold: 0.5,
      spendYtd: 7_300,
      studyId: null,
    },
    {
      id: "inv-gemini",
      name: "Gemini for finance and ops",
      tool: "Gemini",
      vendor: "Google",
      kind: "seats",
      functionId: "finance",
      seats: 28,
      costAnnual: 10_080,
      renewalDate: addDays(today, 250),
      owner: "VP Finance",
      goLiveDate: addDays(lastWeek, -7 * 7),
      rolloutTeamIds: ids("Payables", "Revenue"),
      waitingTeamIds: ids("Close", "FP&A"),
      useThreshold: 0.5,
      spendYtd: 4_200,
      studyId: null,
    },
    {
      id: "inv-training",
      name: "AI literacy training",
      tool: "AI literacy training",
      vendor: "Internal",
      kind: "training",
      functionId: "hr",
      seats: 33,
      costAnnual: 16_500,
      renewalDate: addDays(today, 320),
      owner: "L&D lead",
      goLiveDate: addDays(lastWeek, -9 * 7),
      rolloutTeamIds: ids("Billing", "Recruiting"),
      waitingTeamIds: [],
      useThreshold: 0.5,
      spendYtd: 16_500,
      studyId: null,
    },
  ].map((row) =>
    withRenewal(row as Omit<PortfolioInvestment, "billing" | "renewsEveryMonths" | "endsOn" | "noticeDays" | "autoRenews" | "archived">),
  )
}

function seeded(text: string): number {
  return mulberry32(hashSeed(text))()
}

function jitter(text: string): number {
  return gaussian(mulberry32(hashSeed(text)))
}

/** Tools nobody has studied move only a little after go-live. */
function unstudiedValue(metric: TemplateMetric, investment: PortfolioInvestment | null, team: string, weekStart: string): number {
  const seed = `ws:${team}:${metric.id}:${weekStart}`
  if (!investment || !investment.rolloutTeamIds.includes(team) || weekStart < investment.goLiveDate) {
    return drawDemoMetric(metric, metric.demo.baseline, seed)
  }
  const weeksLive = Math.round(daysBetween(investment.goLiveDate, weekStart) / 7)
  const ramp = Math.min(1, (weeksLive + 1) / 6)
  return drawDemoMetric(metric, metric.demo.baseline + metric.demo.treatShift * 0.2 * ramp, seed)
}

/** Use for an investment no study covers: seats ramp to a team-specific level; training completion climbs. */
function unstudiedUse(investment: PortfolioInvestment, team: string, weekStart: string): number {
  const weeksLive = Math.round(daysBetween(investment.goLiveDate, weekStart) / 7)
  const level = seeded(`${investment.id}:${team}:level`)
  const wobble = jitter(`${investment.id}:${team}:use:${weekStart}`)
  const share =
    investment.kind === "training"
      ? (1 - Math.exp(-(weeksLive + 1) / (2.5 + level * 2))) * (0.78 + level * 0.15) + wobble * 0.01
      : (0.36 + level * 0.3) * Math.min(1, (weeksLive + 1) / 4) + wobble * 0.035
  return Math.round(Math.min(0.95, Math.max(0.02, share)) * 1000) / 1000
}

function buildStream(input: {
  functionId: FunctionId
  roster: WorkspaceTeam[]
  investments: PortfolioInvestment[]
  studies: Study[]
  weeks: string[]
  definitionStart: string
}): BaselineStream {
  const template = getTemplate(input.functionId)
  const members = input.roster.filter((team) => team.functionId === input.functionId)
  const memberIds = new Set(members.map((team) => team.id))
  const owner = input.investments.find((item) => item.kind !== "training" && item.functionId === input.functionId) ?? null
  const ownerStudy = owner?.studyId ? input.studies.find((study) => study.id === owner.studyId) ?? null : null
  const definitions = template.metrics.map((metric) =>
    definitionDraft({
      metricId: metric.id,
      name: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      effectiveFrom: input.definitionStart,
      note: metric.description,
    }),
  )

  const weeks: StreamWeek[] = []
  for (const weekStart of input.weeks) {
    for (const team of members) {
      for (const [index, metric] of template.metrics.entries()) {
        const value = ownerStudy
          ? demoOutcomeValue(ownerStudy, team.id, metric.id, weekStart)
          : unstudiedValue(metric, owner, team.id, weekStart)
        if (value == null) continue
        weeks.push({
          weekStart,
          teamId: team.id,
          metricId: metric.id,
          definitionVersionId: definitions[index].versionId,
          value,
          recordedAt: `${addDays(weekStart, 7)}T06:00:00.000Z`,
        })
      }
    }
  }

  const use: StreamUseWeek[] = []
  for (const investment of input.investments) {
    const study = investment.studyId ? input.studies.find((item) => item.id === investment.studyId) ?? null : null
    for (const team of investment.rolloutTeamIds) {
      if (!memberIds.has(team)) continue
      for (const weekStart of input.weeks) {
        if (weekStart < investment.goLiveDate) continue
        const share = study ? demoUseShare(study, team, weekStart) : unstudiedUse(investment, team, weekStart)
        if (share == null) continue
        use.push({ weekStart, teamId: team, investmentId: investment.id, share })
      }
    }
  }

  return {
    id: `stream-${input.functionId}`,
    name: `${FUNCTION_LABEL[input.functionId]} outcomes`,
    functionId: input.functionId,
    teamIds: members.map((team) => team.id),
    metricIds: template.metrics.map((metric) => metric.id),
    definitions,
    weeks,
    use,
    retentionWeeks: DEFAULT_STREAM_RETENTION_WEEKS,
  }
}

/**
 * Sample always-on workspace for the demo company: one tool per team, and one stream per
 * function built from the same draws as the demo studies, so a team and week agree everywhere.
 */
export function buildDemoWorkspace(existing?: Partial<Workspace>, studies: Study[] = buildAppDemos()): Workspace {
  const today = todayISO()
  const lastWeek = addDays(mondayOf(today), -7)
  const weeks = weeksFrom(addDays(lastWeek, -(DEMO_STREAM_WEEKS - 1) * 7), DEMO_STREAM_WEEKS)
  const roster = teams()
  const portfolio = investments(today, lastWeek, studies)
  const definitionStart = addDays(weeks[0], -90)

  const base = defaultWorkspace()
  return {
    ...base,
    ...normalizePartial(existing),
    company: keptCompany(existing?.company),
    sample: true,
    renewalLeadDays: existing?.renewalLeadDays ?? DEFAULT_RENEWAL_LEAD_DAYS,
    timeZone: existing?.timeZone && existing.timeZone.length > 0 ? existing.timeZone : base.timeZone,
    calendarToken: existing?.calendarToken ?? null,
    teams: roster,
    investments: portfolio,
    benchmarkPeers: samplePeers(),
    contributeBenchmarks: true,
    streams: FUNCTIONS.map((functionId) =>
      buildStream({ functionId, roster, investments: portfolio, studies, weeks, definitionStart }),
    ),
    kestrelTokensUsed: existing?.kestrelTokensUsed ?? 0,
    privacyFloor: existing?.privacyFloor ?? 5,
    practicalEffectPct: existing?.practicalEffectPct ?? 10,
    connections: existing?.connections ?? {},
    templates: existing?.templates ?? [],
    templateCategories: existing?.templateCategories ?? [],
    customTemplates: existing?.customTemplates ?? [],
    templateLabels: existing?.templateLabels ?? {},
  }
}

/** Old placeholder names from earlier sample data do not count as a company the user chose. */
const LEGACY_COMPANIES = new Set(["Meridian", "Your company"])

function keptCompany(value: string | undefined): string {
  const company = value?.trim()
  return company && !LEGACY_COMPANIES.has(company) ? company : DEMO_COMPANY
}

function normalizePartial(value: Partial<Workspace> | undefined): Partial<Workspace> {
  if (!value) return {}
  return {
    privacyFloor: value.privacyFloor,
    practicalEffectPct: value.practicalEffectPct,
    connections: value.connections,
    kestrelTokensUsed: value.kestrelTokensUsed,
    renewalLeadDays: value.renewalLeadDays,
  }
}
