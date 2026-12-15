import type { ChainNodeKind, Direction, FunctionId, InvestmentKind, Metric, StudyQuestion, UseThreshold } from "./types"

export const DEFAULT_COMPANY = "My company"
export const DEFAULT_RENEWAL_LEAD_DAYS = 90
export const DEFAULT_STREAM_RETENTION_WEEKS = 52
export const BENCHMARK_MIN_COMPANIES = 5

export interface SeatContract {
  pricePerSeatMonth: number
  seats: number
  startDate: string
  renewalDate: string
  fileName: string | null
}

export interface WarehouseLink {
  account: string
  role: string
  table: string
}

export interface Connection {
  connected: boolean
  connectedAt: string | null
  address: string | null
  /** Admin who was asked to finish the connection. */
  waitingFor: string | null
  waitingEmail: string | null
  contract: SeatContract | null
  warehouse: WarehouseLink | null
}

export interface WorkspaceTeam {
  id: string
  name: string
  headcount: number
  functionId: FunctionId
  roleTitle?: string
  onetCode?: string | null
}

export interface MetricDefinitionVersion {
  versionId: string
  metricId: string
  name: string
  unit: string
  direction: Direction
  /** ISO date this version became effective. */
  effectiveFrom: string
  note?: string
}

export interface StreamWeek {
  weekStart: string
  teamId: string
  metricId: string
  definitionVersionId: string
  value: number
  recordedAt: string
}

/**
 * Team-level use of one investment in one week, 0–1. Seats: share of people active.
 * Agent: share of eligible work items it handled. Training: share who completed it.
 */
export interface StreamUseWeek {
  weekStart: string
  teamId: string
  investmentId: string
  share: number
}

export interface BaselineStream {
  id: string
  name: string
  functionId: FunctionId
  teamIds: string[]
  metricIds: string[]
  definitions: MetricDefinitionVersion[]
  weeks: StreamWeek[]
  use: StreamUseWeek[]
  retentionWeeks: number
}

export interface PortfolioInvestment {
  id: string
  name: string
  tool: string
  vendor: string
  kind: InvestmentKind
  functionId: FunctionId
  seats: number
  /** Annual contract cost in dollars. */
  costAnnual: number
  renewalDate: string
  owner: string
  goLiveDate: string
  /** Teams that got the tool first. Training: the teams that were trained. */
  rolloutTeamIds: string[]
  /** Teams held back. They have no use on file. */
  waitingTeamIds: string[]
  useThreshold: number
  spendYtd: number
  studyId: string | null
}

export function investmentTeamIds(investment: PortfolioInvestment): string[] {
  return [...investment.rolloutTeamIds, ...investment.waitingTeamIds]
}

/** Anonymized peer effect for benchmarks. Demo peers are always sample data. */
export interface BenchmarkPeer {
  id: string
  /** Always true in this preview — never mix with real client data. */
  demo: true
  metricId: string
  onetCode: string
  companyKey: string
  did: number
  ciLow: number
  ciHigh: number
  groupMinHeadcount: number
}

export interface Workspace {
  /** The account's company. Every study, report, and notice reads it from here. */
  company: string
  /** True while the sample portfolio and studies are loaded. */
  sample: boolean
  privacyFloor: number
  /** Whole percent, 1 to 80. New rollouts copy this into the study. */
  practicalEffectPct: number
  connections: Record<string, Connection>
  /** Tokens Kestrel has used during testing. The cap lives in the server environment. */
  kestrelTokensUsed: number
  /** Days before renewal to flag an investment. */
  renewalLeadDays: number
  teams: WorkspaceTeam[]
  streams: BaselineStream[]
  investments: PortfolioInvestment[]
  benchmarkPeers: BenchmarkPeer[]
  contributeBenchmarks: boolean
  /** Chains saved from a draft or an ended study. No measurement rows and no people names. */
  templates: SavedTemplate[]
  /** Tabs added from the template gallery. */
  templateCategories: { id: string; label: string }[]
  /** Named templates created inside a gallery tab. They copy that tab's rollout. */
  customTemplates: CustomTemplate[]
  /** Display names for the built-in gallery cards. */
  templateLabels: Record<string, string>
}

export interface CustomTemplate {
  id: string
  name: string
  blurb: string
  category: string
  baseId: string
}

/** A chain the workspace can start again. People are renamed Team A, Team B, and so on. */
export interface SavedTemplate {
  id: string
  name: string
  functionId: FunctionId
  investmentKind: InvestmentKind
  agentOnTeams?: boolean
  question: StudyQuestion | null
  metrics: Metric[]
  primaryMetricId: string | null
  useThreshold: UseThreshold
  teams: { key: string; name: string; arm: "treatment" | "control" | "unassigned"; headcount: number }[]
  nodes: { key: string; kind: ChainNodeKind; title: string; x: number; y: number; teamKey?: string; metricId?: string }[]
  edges: { from: string; to: string; rationale?: string }[]
  groups: { title: string; childKeys: string[]; collapsed: boolean; x: number; y: number; width: number; height: number }[]
  /** Gallery tab this chain was designed in. */
  category?: string
}

export function fillConnection(partial: Partial<Connection> & Pick<Connection, "connected" | "connectedAt" | "address">): Connection {
  return {
    connected: partial.connected,
    connectedAt: partial.connectedAt,
    address: partial.address,
    waitingFor: partial.waitingFor ?? null,
    waitingEmail: partial.waitingEmail ?? null,
    contract: partial.contract ?? null,
    warehouse: partial.warehouse ?? null,
  }
}

export function defaultWorkspace(): Workspace {
  return {
    company: DEFAULT_COMPANY,
    sample: false,
    privacyFloor: 5,
    practicalEffectPct: 10,
    connections: {},
    kestrelTokensUsed: 0,
    renewalLeadDays: DEFAULT_RENEWAL_LEAD_DAYS,
    teams: [],
    streams: [],
    investments: [],
    benchmarkPeers: [],
    contributeBenchmarks: true,
    templates: [],
    templateCategories: [],
    customTemplates: [],
    templateLabels: {},
  }
}

export function normalizeWorkspace(value: Partial<Workspace> | undefined): Workspace {
  const base = defaultWorkspace()
  const floor = Number(value?.privacyFloor)
  const effect = Number(value?.practicalEffectPct)
  const lead = Number(value?.renewalLeadDays)
  const connections: Record<string, Connection> = {}
  for (const [id, row] of Object.entries(value?.connections ?? {})) {
    if (!row || typeof row !== "object") continue
    const contract = row.contract
    const warehouse = row.warehouse
    connections[id] = {
      connected: row.connected === true,
      connectedAt: typeof row.connectedAt === "string" ? row.connectedAt : null,
      address: typeof row.address === "string" ? row.address : null,
      waitingFor: typeof row.waitingFor === "string" ? row.waitingFor : null,
      waitingEmail: typeof row.waitingEmail === "string" ? row.waitingEmail : null,
      contract:
        contract && typeof contract === "object" && Number(contract.pricePerSeatMonth) > 0
          ? {
              pricePerSeatMonth: Number(contract.pricePerSeatMonth),
              seats: Math.max(0, Math.round(Number(contract.seats) || 0)),
              startDate: typeof contract.startDate === "string" ? contract.startDate : "",
              renewalDate: typeof contract.renewalDate === "string" ? contract.renewalDate : "",
              fileName: typeof contract.fileName === "string" ? contract.fileName : null,
            }
          : null,
      warehouse:
        warehouse && typeof warehouse === "object" && typeof warehouse.account === "string"
          ? {
              account: warehouse.account,
              role: typeof warehouse.role === "string" ? warehouse.role : "",
              table: typeof warehouse.table === "string" ? warehouse.table : "",
            }
          : null,
    }
  }
  return {
    company: typeof value?.company === "string" && value.company.trim() ? value.company.trim() : base.company,
    sample: value?.sample === true,
    privacyFloor: Number.isFinite(floor) ? Math.min(500, Math.max(5, Math.round(floor))) : base.privacyFloor,
    practicalEffectPct: Number.isFinite(effect) ? Math.min(80, Math.max(1, Math.round(effect))) : base.practicalEffectPct,
    connections,
    kestrelTokensUsed: Number.isFinite(Number(value?.kestrelTokensUsed)) ? Math.max(0, Math.round(Number(value?.kestrelTokensUsed))) : 0,
    renewalLeadDays: Number.isFinite(lead) ? Math.min(365, Math.max(14, Math.round(lead))) : base.renewalLeadDays,
    teams: Array.isArray(value?.teams) ? value.teams : base.teams,
    streams: Array.isArray(value?.streams)
      ? value.streams.map((stream) => ({
          ...stream,
          use: Array.isArray(stream.use) ? stream.use : [],
          retentionWeeks: stream.retentionWeeks || DEFAULT_STREAM_RETENTION_WEEKS,
        }))
      : base.streams,
    investments: Array.isArray(value?.investments) ? value.investments : base.investments,
    benchmarkPeers: Array.isArray(value?.benchmarkPeers) ? value.benchmarkPeers : base.benchmarkPeers,
    contributeBenchmarks: value?.contributeBenchmarks !== false,
    templates: Array.isArray(value?.templates) ? value.templates.filter((item) => item && typeof item.id === "string" && typeof item.name === "string") : [],
    templateCategories: Array.isArray(value?.templateCategories)
      ? value.templateCategories.filter((item) => item && typeof item.id === "string" && typeof item.label === "string").map((item) => ({ id: item.id, label: item.label }))
      : [],
    customTemplates: Array.isArray(value?.customTemplates)
      ? value.customTemplates
          .filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && typeof item.baseId === "string" && typeof item.category === "string")
          .map((item) => ({ id: item.id, name: item.name, blurb: typeof item.blurb === "string" ? item.blurb : "", category: item.category, baseId: item.baseId }))
      : [],
    templateLabels:
      value?.templateLabels && typeof value.templateLabels === "object"
        ? Object.fromEntries(Object.entries(value.templateLabels).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim().length > 0))
        : {},
  }
}

export function connectedCount(workspace: Workspace, ids: string[]): number {
  return ids.filter((id) => workspace.connections[id]?.connected).length
}
