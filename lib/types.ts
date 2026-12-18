export type FunctionId =
  | "hr"
  | "engineering"
  | "support"
  | "sales"
  | "finance"
  | "marketing"
  | "it"
  | "legal"
  | "procurement"

export type Direction = "higher_better" | "lower_better"

export type Arm = "treatment" | "control"

export type InvestmentKind = "seats" | "agent" | "training" | "mixed"

export type Origin = "none" | "synthetic" | "upload"

export type Exposure = "high" | "medium" | "low"

/** Reading against the bar the owner set before go-live. */
export type Reading = "cleared_bar" | "below_bar" | "cant_tell" | "not_fairly_tested"

/** Choice the study owner records after seeing the reading. */
export type OwnerChoice = "keep" | "expand" | "cut" | "change" | "extend"

export interface OwnerDecision {
  choice: OwnerChoice
  reason: string
  /** The signed-in person who recorded it. */
  by: string
  at: string
  /** What the reading said at that moment. Missing on decisions recorded before December 18, 2026. */
  evidence?: DecisionEvidence
}

export interface DecisionEvidence {
  reading: string
  /** False when the planned weeks were not all in. */
  final: boolean
  methodVersion: string
  metric: string | null
  unit: string | null
  change: number | null
  rangeLow: number | null
  rangeHigh: number | null
  weeksAfter: number
}

/** Optional outcome level the owner hopes to reach. Never changes the reading. */
export interface StudyGoal {
  label: string
  /** Absolute level on the primary metric, when set. */
  value?: number
}

export type Confidence = "high" | "moderate" | "low" | "insufficient"

export interface Task {
  name: string
  exposure: Exposure
}

export interface Role {
  id: string
  title: string
  headcount: number
  onetCode: string | null
  onetTitle: string | null
  confidence: number
  tasks: Task[]
  reviewed: boolean
  /** First automatic match cleared 75% and was not replaced by hand. */
  autoMapped: boolean
  overridden: boolean
  /** "ontology" when the thesis catalog matched this title. "onet" for the built-in list. */
  mapSource: "ontology" | "onet" | null
  /** The client wrote the role name and tasks. No occupation match. */
  custom?: boolean
}

/** One title inside a people group, with its own headcount. */
export interface TeamRoleShare {
  roleId: string
  headcount: number
}

export interface Team {
  id: string
  name: string
  /** Largest title. Older files have only this; `roles` is the full list. */
  roleId: string
  roles?: TeamRoleShare[]
  headcount: number
  arm: Arm | "unassigned"
}

export interface Metric {
  id: string
  name: string
  description: string
  unit: string
  direction: Direction
  sourceHint: string
  custom: boolean
  /** When true, values are already per person and get multiplied by headcount for cost. */
  perPerson: boolean
  costDenominator: boolean
  /** Short noun for "cost per ___". */
  costUnit: string
  /** Added after go-live. Shown on the report and never used for the verdict. */
  addedAfterGoLive?: boolean
}

export interface OutcomePoint {
  period: string
  teamId: string
  metricId: string
  value: number
  n: number
  /** Set when the row comes from an uploaded file (weekly facts). Such rows are rebuilt on every read and never saved in the study. */
  upload?: string
}

export interface UsagePoint {
  period: string
  teamId: string
  activeUsers: number
  sessionsPerUser: number
  breadth: number
  seatCost: number
  tokenCost: number
  /** Set when the row comes from an uploaded file (weekly facts). Such rows are rebuilt on every read and never saved in the study. */
  upload?: string
}

export interface AgentPoint {
  period: string
  agent: string
  teamId: string
  spend: number
  units: number
  metricId: string
}

export type SegmentId = "light" | "selective" | "embedded"

export interface UsageBand {
  teamId: string
  segment: SegmentId
  n: number
  sessionsPerUser: number
  breadth: number
  /** Change on the primary metric versus that team's own baseline. Descriptive only. */
  primaryDelta: number | null
}

export interface PulseItem {
  id: string
  text: string
  construct: string
  /** Agreeing is the bad end, so the average is shown as 6 minus the raw average. */
  reverse?: boolean
}

export interface PulseScore {
  arm: Arm
  construct: string
  mean: number
  n: number
}

export interface SuppressedScore {
  arm: Arm
  construct: string
  n: number
}

export interface PulseWave {
  id: string
  kind: "baseline" | "followup"
  channel: "email" | "slack"
  sentAt: string
  invited: number
  responses: number
  items: PulseItem[]
  scores: PulseScore[]
  suppressed: SuppressedScore[]
  /** Set when the wave could not be split by group. */
  note?: string
}

export interface Amendment {
  at: string
  note: string
  what: "metrics" | "design"
}

/** A change made after go-live. The report lists each one with its date. */
export interface PostLiveChange {
  at: string
  text: string
}

/** A group check-in for one week. Counts only. Never a person. */
export interface CheckIn {
  period: string
  invited: number
  replies: number
  /** Set when the row comes from an uploaded file (weekly facts). Such rows are rebuilt on every read and never saved in the study. */
  upload?: string
}

/** A measurement week that is still being filed, one weekday at a time. */
export interface OpenWeek {
  /** Monday of the week being collected. */
  period: string
  /** Index in the measurement window, starting at 0. */
  index: number
  /** Weekdays already filed. 0–4. The next filing closes the week into the chart. */
  day: number
  invited: number
  replies: number
}

export interface StudyDesign {
  type: "comparison" | "staggered" | "before_after"
  rolloutDate: string
  secondWaveDate: string | null
  plannedPostWeeks: number
  /**
   * Weeks to capture before go-live when no history is on file.
   * Default 4. Floor 2 (the estimate needs two). Below 4 is flagged on the checklist and in the power check.
   */
  plannedBaselineWeeks: number
  /** Past = history already on file. Forward = capture weeks before go-live. */
  baselineMode: "past" | "forward"
  /** Share of baseline that would be enough to matter. 0.1 = 10%. The bar. */
  practicalEffectPct: number
  /** Owner confirmed the bar before lock. */
  barConfirmed?: boolean
  /** Owner confirmed the cost comparison (licenses, usage, training) before lock. */
  costComparisonConfirmed?: boolean
  locked: boolean
  lockedAt: string | null
  /** When false, a favorable result stays "keep" rather than "expand". */
  expandIntoControl: boolean
  /** True when the design was locked after measurement-window data already existed. */
  retrospective: boolean
}

export const SECTION_IDS = ["setup", "roles", "outcomes", "baseline", "design", "measure", "decide"] as const
export type SectionId = (typeof SECTION_IDS)[number]
export type SectionMark = "saved" | "done"

/** Pre-registered bar for "used it." 0.5 means half. */
export interface UseThreshold {
  share: number
  /** Seats: share of people using the tool in a typical week. Work items: share an agent handles. */
  basis: "seats" | "work_items"
  origin: "harrierstone_default" | "client"
  confirmed: boolean
}

export type ChainNodeKind =
  | "investment"
  | "people"
  | "use"
  | "outcome"
  | "value"
  | "verdict"
  | "condition"
  | "experience"
  /** @deprecated Removed from the canvas; kept only while old graphs migrate. */
  | "comparison"

export type UseCadence = "daily" | "weekly" | "monthly"

/** Where a node's numbers are read from. The account lives on the workspace. The binding lives here. */
export interface NodeSource {
  adapterId: string
  connectionId?: string
  /** Org, repos, project, queue, pipeline, requisition type, or workspace. */
  target?: string
  field?: string
  csv?: boolean
  /** Set when an admin was asked to connect and has not yet. */
  waitingFor?: string
  /** A second preset, used when training is read from a course system and tool use is read after. */
  alsoAdapterId?: string
  alsoConnectionId?: string
}

/** A fact the owner marks for one group. */
export interface ConditionMark {
  teamId: string
  met: boolean | null
  asOf?: string
  note?: string
}

/** Check-in average for one group. Hidden when n is under the privacy floor. */
export interface ConditionRating {
  teamId: string
  mean: number
  n: number
}

export interface ChainCost {
  seats: number
  tokens: number
  agents: number
  training: number
}

/** One line of what the investment costs. Licenses and usage name a source. Training is typed in. */
export interface InvestmentCostLine {
  kind: "licenses" | "usage" | "training"
  annual: number
  sourceId?: string
}

export type ValueConversion =
  | { kind: "dollars" }
  | { kind: "none" }
  | {
      kind: "rate"
      amount: number
      unit: string
      source: string
      date: string
      owner: string
      isDefault: boolean
      overrides: { at: string; note: string }[]
      /** default: a labeled stand-in. pending: finance was asked. approved: finance signed it. */
      approval?: "default" | "pending" | "approved"
      /** File name of the note finance attached. */
      document?: string
      financeEmail?: string
    }

export interface ChainNode {
  id: string
  kind: ChainNodeKind
  title: string
  /** Free note. Stays editable after go-live. */
  note?: string
  x?: number
  y?: number
  tool?: string
  rolloutDate?: string
  cost?: ChainCost
  teamId?: string
  roleId?: string | null
  headcount?: number
  worker?: "person" | "agent"
  arm?: "treatment" | "control" | "unassigned"
  threshold?: UseThreshold
  /** Why the threshold differs from the HarrierStone default by more than 20pp. */
  thresholdReason?: string
  cadence?: UseCadence
  metricId?: string
  /** Outcome is the primary decision metric. */
  primary?: boolean
  conversion?: ValueConversion
  /** When true, this value may join a total with others. Default false (no double counting). */
  joinsValueTotal?: boolean
  conditionId?: string
  met?: boolean | null
  /** Fact answers, one per group that gets the tool first. */
  marks?: ConditionMark[]
  /** Employee-rated averages from the check-in, one per group. */
  ratings?: ConditionRating[]
  /** Condition answer date. Kept for older graphs. */
  asOf?: string
  /** Investment vendor, when it differs from the tool name. */
  vendor?: string
  /** Annual contract cost in dollars. The sum of costLines when those are set. */
  annualCost?: number
  /** Licenses, usage, and training, each with its source. */
  costLines?: InvestmentCostLine[]
  /** Seats on the contract. */
  seats?: number
  /** Planned check-in channel. */
  channel?: "email" | "slack"
  /** Name employees see as the sender. */
  senderName?: string
  /** Groups that receive the check-in. Absent means every group. */
  audienceTeamIds?: string[]
  /** Baseline send date, before go-live. */
  baselineSendOn?: string
  /** Last measurement week, or last week plus a mid-point. */
  followUpWeek?: "last" | "mid"
  /** Days after a send before a reminder. */
  reminderDays?: number
  /** Date the employee notice was marked sent. */
  noticeSentAt?: string
  /** Account or file this node's numbers come from. */
  source?: NodeSource
  expandIntoControl?: boolean
}

export interface ChainEdge {
  id: string
  from: string
  to: string
  rationale?: string
  taskIds?: string[]
  evidence?: "measured" | "assumed" | "missing" | "broken"
}

export interface ChainAmendment {
  at: string
  note: string
}

/** A visual container. Analysis still reads the links between the blocks inside it. */
export interface CanvasGroup {
  id: string
  title: string
  collapsed: boolean
  x: number
  y: number
  width: number
  height: number
  childIds: string[]
  /** Every block in the group is this kind. */
  kind?: ChainNode["kind"]
  /** Opened with the study. Ungroup is only for groups the user made. */
  builtin?: boolean
}

/** The study graph. Pages read this. */
export interface StudyGraph {
  version: 1
  lockedAt: string | null
  amendments: ChainAmendment[]
  nodes: ChainNode[]
  edges: ChainEdge[]
  groups?: CanvasGroup[]
}

export type StudyQuestion = "financial_return" | "time_to_productivity" | "cost_per_outcome" | "work_metric"

export interface Study {
  id: string
  demo: boolean
  company: string
  name: string
  functionId: FunctionId
  investmentKind: InvestmentKind
  /** Agent use is measured on the rollout groups, so the canvas does not add a separate agent node. */
  agentOnTeams?: boolean
  /** The agent block is the only Use block. Rollout groups do not get their own. */
  agentUseOnly?: boolean
  /** Set when this draft was opened to design a template. Save files it in this gallery tab. */
  templateCategory?: string
  tool: string
  summary: string
  population: string
  owner: string
  /** What this rollout is trying to learn. Drives the starter canvas. */
  question: StudyQuestion | null
  privacyFloor: number
  weeklyLoadedCost: number
  /** Training, services, or anything that is not seats, tokens, or agent spend. */
  otherSpend: number
  createdAt: string

  roles: Role[]
  teams: Team[]

  metrics: Metric[]
  primaryMetricId: string | null
  metricsLocked: boolean
  registeredAt: string | null

  design: StudyDesign
  /** Pre-registered use bar. Unconfirmed until the study owner says so. */
  useThreshold: UseThreshold
  /** Optional goal level. Progress only. */
  goal?: StudyGoal | null
  /** Decision the owner recorded. Absent means No decision yet. */
  ownerDecision?: OwnerDecision | null
  /** Decisions that were later changed, oldest first. */
  earlierDecisions?: OwnerDecision[]
  /** Linked layers for this study. */
  graph: StudyGraph
  /** Employee check-in block. Omitted means on. */
  showExperience?: boolean
  /** Conditions block. Omitted means on. */
  showConditions?: boolean
  /** Member links removed by hand. Group links are rebuilt around these. */
  unlinked?: { from: string; to: string }[]
  /** When the baseline was drawn from an always-on stream. */
  baselineFromStream?: {
    streamId: string
    streamName: string
    metricId: string
    definitionVersionId: string | null
    definitionEffectiveFrom: string | null
    weeksAttached: number
  } | null
  /** Portfolio investment this study was started from, when any. */
  portfolioInvestmentId?: string | null
  /** Set while the current measurement week is still arriving day by day. */
  openWeek?: OpenWeek

  outcomes: OutcomePoint[]
  usage: UsagePoint[]
  agents: AgentPoint[]
  bands: UsageBand[]
  pulses: PulseWave[]
  /** Weekly check-in totals. Group counts only. */
  checkIns: CheckIn[]
  pulseSkipped: boolean
  noticePlanned: boolean
  amendments: Amendment[]

  origin: {
    org: Origin
    outcomes: Origin
    usage: Origin
    pulse: Origin
  }

  /** Saved keeps an outline check. Done fills it. */
  sections?: Partial<Record<SectionId, SectionMark>>
  /** Set when someone sends the rollout live. */
  wentLiveAt?: string | null
  /** Set while collection is paused. */
  pausedAt?: string | null
  /** Rows stored in the study that uploaded facts cover while it is read. Put back before saving; never stored. */
  shadowedByFacts?: { outcomes: OutcomePoint[]; usage: UsagePoint[]; checkIns: CheckIn[]; pulses?: PulseWave[]; ratings?: boolean }
  /** Set when the study is closed before the planned window ends. */
  endedEarlyAt?: string | null
  /** The study this one was copied from. */
  priorStudyId?: string | null
  /** The draft opened from this study. */
  followUpStudyId?: string | null
  /** Edits made after go-live, newest last. */
  postLiveChanges?: PostLiveChange[]
}

export interface TemplateMetric extends Omit<Metric, "custom"> {
  demo: {
    baseline: number
    noise: number
    treatShift: number
    controlShift: number
  }
}

export interface Template {
  id: FunctionId
  name: string
  audience: string
  blurb: string
  primaryMetricId: string
  defaultWeeklyLoadedCost: number
  metrics: TemplateMetric[]
  pulse: PulseItem[]
}
