import { addDays, mondayOf, todayISO } from "./dates"
import { definitionDraft, makeStreamWeeks } from "./always-on"
import type { BenchmarkPeer, PortfolioInvestment, Workspace, WorkspaceTeam } from "./workspace"
import { DEFAULT_RENEWAL_LEAD_DAYS, DEFAULT_STREAM_RETENTION_WEEKS, defaultWorkspace } from "./workspace"

const ONET_SWE = "15-1252.00"
const ONET_RECRUITER = "13-1071.00"
const ONET_SUPPORT = "43-4051.00"

function teams(): WorkspaceTeam[] {
  return [
    { id: "team-platform", name: "Platform", headcount: 36, roleTitle: "Software Engineer", onetCode: ONET_SWE },
    { id: "team-product", name: "Product", headcount: 28, roleTitle: "Software Engineer", onetCode: ONET_SWE },
    { id: "team-data", name: "Data", headcount: 16, roleTitle: "Data Engineer", onetCode: "15-1243.00" },
    { id: "team-mobile", name: "Mobile", headcount: 18, roleTitle: "Mobile Engineer", onetCode: ONET_SWE },
    { id: "team-security", name: "Security", headcount: 12, roleTitle: "Security Engineer", onetCode: "15-1212.00" },
    { id: "team-reliability", name: "Reliability", headcount: 14, roleTitle: "Site Reliability Engineer", onetCode: "15-1244.00" },
    { id: "team-recruiting", name: "Recruiting", headcount: 22, roleTitle: "Recruiter", onetCode: ONET_RECRUITER },
    { id: "team-talent", name: "Talent ops", headcount: 14, roleTitle: "Recruiter", onetCode: ONET_RECRUITER },
    { id: "team-support-a", name: "Support A", headcount: 40, roleTitle: "Customer Service Rep", onetCode: ONET_SUPPORT },
    { id: "team-support-b", name: "Support B", headcount: 32, roleTitle: "Customer Service Rep", onetCode: ONET_SUPPORT },
  ]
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

function investments(today: string): PortfolioInvestment[] {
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
      teamIds: ["team-platform", "team-product", "team-data"],
      useShare: 0.69,
      useThreshold: 0.5,
      spendYtd: 128_000,
      studyId: "meridian",
    },
    {
      id: "inv-copilot",
      name: "GitHub Copilot",
      tool: "GitHub Copilot",
      vendor: "Microsoft",
      kind: "seats",
      functionId: "engineering",
      seats: 120,
      costAnnual: 228_000,
      renewalDate: addDays(today, 140),
      owner: "VP Engineering",
      teamIds: ["team-platform", "team-product", "team-mobile"],
      useShare: 0.54,
      useThreshold: 0.5,
      spendYtd: 150_000,
      studyId: "northwind",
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
      owner: "VP Support",
      teamIds: ["team-support-a", "team-support-b"],
      useShare: 0.61,
      useThreshold: 0.5,
      spendYtd: 70_000,
      studyId: "brightline",
    },
    {
      id: "inv-chatgpt-hr",
      name: "ChatGPT for recruiting",
      tool: "ChatGPT Enterprise",
      vendor: "OpenAI",
      kind: "seats",
      functionId: "hr",
      seats: 40,
      costAnnual: 48_000,
      renewalDate: addDays(today, 45),
      owner: "CHRO",
      teamIds: ["team-recruiting", "team-talent"],
      useShare: 0.42,
      useThreshold: 0.5,
      spendYtd: 32_000,
      studyId: "halcyon",
    },
    {
      id: "inv-claude",
      name: "Claude for data science",
      tool: "Claude",
      vendor: "Anthropic",
      kind: "seats",
      functionId: "engineering",
      seats: 24,
      costAnnual: 36_000,
      renewalDate: addDays(today, 30),
      owner: "Head of Data",
      teamIds: ["team-data"],
      useShare: 0.58,
      useThreshold: 0.5,
      spendYtd: 22_000,
      studyId: null,
    },
    {
      id: "inv-gemini",
      name: "Gemini for Workspace",
      tool: "Gemini",
      vendor: "Google",
      kind: "seats",
      functionId: "marketing",
      seats: 60,
      costAnnual: 42_000,
      renewalDate: addDays(today, 250),
      owner: "CMO",
      teamIds: ["team-talent"],
      useShare: 0.33,
      useThreshold: 0.5,
      spendYtd: 18_000,
      studyId: null,
    },
    {
      id: "inv-training",
      name: "AI literacy training",
      tool: "Internal AI academy",
      vendor: "Internal",
      kind: "training",
      functionId: "hr",
      seats: 200,
      costAnnual: 75_000,
      renewalDate: addDays(today, 320),
      owner: "L&D lead",
      teamIds: ["team-recruiting", "team-support-a"],
      useShare: null,
      useThreshold: 0.5,
      spendYtd: 75_000,
      studyId: null,
    },
    {
      id: "inv-mixed",
      name: "Support assist + seats",
      tool: "Assist",
      vendor: "Zendesk AI",
      kind: "mixed",
      functionId: "support",
      seats: 50,
      costAnnual: 110_000,
      renewalDate: addDays(today, 100),
      owner: "VP Support",
      teamIds: ["team-support-a", "team-support-b"],
      useShare: 0.47,
      useThreshold: 0.5,
      spendYtd: 88_000,
      studyId: "lumen",
    },
  ]
}

/** Sample always-on workspace: portfolio, streams, and labeled sample peers. */
export function buildDemoWorkspace(existing?: Partial<Workspace>): Workspace {
  const today = todayISO()
  const start = addDays(mondayOf(today), -20 * 7)
  const defStart = addDays(start, -90)
  const roster = teams()

  const engDef = definitionDraft({
    metricId: "eng.cycle_time",
    name: "PR cycle time",
    unit: "hours",
    direction: "lower_better",
    effectiveFrom: defStart,
    note: "Median hours from PR open to merge",
  })
  const hrDef = definitionDraft({
    metricId: "hr.time_to_fill",
    name: "Time to fill",
    unit: "days",
    direction: "lower_better",
    effectiveFrom: defStart,
  })
  const supportDef = definitionDraft({
    metricId: "sup.resolution",
    name: "Time to resolution",
    unit: "hours",
    direction: "lower_better",
    effectiveFrom: defStart,
  })

  const engTeams = ["team-platform", "team-product", "team-data"]
  const hrTeams = ["team-recruiting", "team-talent"]
  const supportTeams = ["team-support-a", "team-support-b"]

  const base = defaultWorkspace()
  return {
    ...base,
    ...normalizePartial(existing),
    name: existing?.name?.trim() || "Meridian workspace",
    renewalLeadDays: existing?.renewalLeadDays ?? DEFAULT_RENEWAL_LEAD_DAYS,
    teams: roster,
    investments: investments(today),
    benchmarkPeers: samplePeers(),
    contributeBenchmarks: true,
    streams: [
      {
        id: "stream-eng",
        name: "Engineering outcomes",
        functionId: "engineering",
        teamIds: engTeams,
        metricIds: ["eng.cycle_time"],
        definitions: [engDef],
        retentionWeeks: DEFAULT_STREAM_RETENTION_WEEKS,
        weeks: makeStreamWeeks({
          teamIds: engTeams,
          metricId: "eng.cycle_time",
          definitionVersionId: engDef.versionId,
          start,
          count: 20,
          baseline: 46,
          noise: 0.4,
          useShare: 0.55,
        }),
      },
      {
        id: "stream-hr",
        name: "Recruiting outcomes",
        functionId: "hr",
        teamIds: hrTeams,
        metricIds: ["hr.time_to_fill"],
        definitions: [hrDef],
        retentionWeeks: DEFAULT_STREAM_RETENTION_WEEKS,
        weeks: makeStreamWeeks({
          teamIds: hrTeams,
          metricId: "hr.time_to_fill",
          definitionVersionId: hrDef.versionId,
          start,
          count: 16,
          baseline: 38,
          noise: 0.6,
          useShare: 0.4,
        }),
      },
      {
        id: "stream-support",
        name: "Support outcomes",
        functionId: "support",
        teamIds: supportTeams,
        metricIds: ["sup.resolution"],
        definitions: [supportDef],
        retentionWeeks: DEFAULT_STREAM_RETENTION_WEEKS,
        weeks: makeStreamWeeks({
          teamIds: supportTeams,
          metricId: "sup.resolution",
          definitionVersionId: supportDef.versionId,
          start,
          count: 16,
          baseline: 18,
          noise: 0.4,
          useShare: 0.5,
        }),
      },
    ],
    kestrelTokensUsed: existing?.kestrelTokensUsed ?? 0,
    privacyFloor: existing?.privacyFloor ?? 5,
    practicalEffectPct: existing?.practicalEffectPct ?? 10,
    connections: existing?.connections ?? {},
  }
}

function normalizePartial(value: Partial<Workspace> | undefined): Partial<Workspace> {
  if (!value) return {}
  return {
    name: value.name,
    privacyFloor: value.privacyFloor,
    practicalEffectPct: value.practicalEffectPct,
    connections: value.connections,
    kestrelTokensUsed: value.kestrelTokensUsed,
    renewalLeadDays: value.renewalLeadDays,
  }
}
