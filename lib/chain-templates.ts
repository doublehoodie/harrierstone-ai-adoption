import { ensureDefaultGroups, refreshGraph } from "./chain"
import { presetSource } from "./node-source"
import { slug } from "./study"
import { TTP_METRICS } from "./starters"
import { METRIC_SOURCE, getTemplate, toMetric } from "./templates"
import type { CanvasGroup, FunctionId, InvestmentKind, Study, StudyQuestion } from "./types"
import type { SavedTemplate } from "./workspace"

export type TemplateCategoryId = "assistants" | "coding" | "agents" | "writing" | "analysis" | "training" | "blank"

export const TEMPLATE_CATEGORIES: { id: TemplateCategoryId; label: string }[] = [
  { id: "assistants", label: "Assistants for everyone" },
  { id: "coding", label: "Coding and engineering" },
  { id: "agents", label: "Agents" },
  { id: "writing", label: "Writing and content" },
  { id: "analysis", label: "Analysis and reporting" },
  { id: "training", label: "Training and enablement" },
]

export const MOST_USED_TEMPLATES = ["company-assistant", "coding", "support-agent"]

/** A custom template copies the rollout for the tab it was created in. */
export function baseTemplateForCategory(category: string): string {
  if (category === "coding") return "coding"
  if (category === "agents") return "back-office"
  if (category === "writing") return "writing"
  if (category === "analysis") return "analysis"
  if (category === "training") return "training"
  if (category === "blank" || category === "saved") return "blank"
  if (category === "most-used" || category === "assistants") return "company-assistant"
  return "blank"
}

export interface TemplateTool {
  name: string
  source: string
}

const ASSISTANT_TOOLS: TemplateTool[] = [
  { name: "ChatGPT Enterprise", source: "chatgpt" },
  { name: "Microsoft 365 Copilot", source: "copilot-m365" },
  { name: "Gemini", source: "gemini" },
  { name: "Claude", source: "claude" },
]

const CODING_TOOLS: TemplateTool[] = [
  { name: "Cursor", source: "cursor" },
  { name: "GitHub Copilot", source: "github-copilot" },
  { name: "Claude Code", source: "claude-code" },
]

const WORK_SOURCE: Partial<Record<FunctionId, string>> = {
  engineering: "github",
  support: "zendesk",
  hr: "hris",
  sales: "salesforce",
  finance: "netsuite",
  marketing: "hubspot",
  it: "jira-service",
  legal: "ironclad",
  procurement: "coupa",
}

type PreviewKind = "investment" | "people" | "use" | "outcome" | "value" | "verdict" | "condition" | "experience"

const WITH_CHECKIN: PreviewKind[] = ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"]
const AGENT_PREVIEW: PreviewKind[] = ["investment", "people", "use", "condition", "outcome", "value", "verdict"]

export interface ChainTemplate {
  id: string
  name: string
  blurb: string
  category: TemplateCategoryId
  /** Null asks for the function during setup. */
  functionId: FunctionId | null
  investmentKind: InvestmentKind
  question: StudyQuestion
  useShare: number
  useBasis: "seats" | "work_items"
  /** "tool" follows the chosen tool. "function" follows where that function's work lives. */
  useSource: string | "tool" | "function"
  tools?: TemplateTool[]
  /** Completion from the training platform, and tool use after. */
  alsoToolUse?: boolean
  experience: boolean
  agentBlock: boolean
  /** Only the first team gets it. */
  oneTeam?: boolean
  preview: PreviewKind[]
}

function seat(partial: Omit<ChainTemplate, "investmentKind" | "useShare" | "useBasis" | "experience" | "agentBlock" | "preview"> & { preview?: PreviewKind[] }): ChainTemplate {
  return {
    investmentKind: "seats",
    useShare: 0.5,
    useBasis: "seats",
    experience: true,
    agentBlock: false,
    preview: WITH_CHECKIN,
    ...partial,
  }
}

export const CHAIN_TEMPLATES: ChainTemplate[] = [
  seat({
    id: "company-assistant",
    name: "Company-wide assistant (one function at a time)",
    blurb: "Share of people using it in a typical week. Target 50%.",
    category: "assistants",
    functionId: null,
    question: "work_metric",
    useSource: "tool",
    tools: ASSISTANT_TOOLS,
  }),
  seat({
    id: "assistant-pilot",
    name: "Assistant pilot for one team",
    blurb: "One team gets it first. Share of people using it in a typical week. Target 50%.",
    category: "assistants",
    functionId: null,
    question: "work_metric",
    useSource: "tool",
    tools: ASSISTANT_TOOLS,
    oneTeam: true,
  }),
  seat({
    id: "coding",
    name: "Coding assistant",
    blurb: "Engineering. Share of people using it in a typical week. Target 50%.",
    category: "coding",
    functionId: "engineering",
    question: "work_metric",
    useSource: "tool",
    tools: CODING_TOOLS,
  }),
  seat({
    id: "code-review",
    name: "Code review assistant",
    blurb: "Engineering. Share of people using it in a typical week. Target 50%.",
    category: "coding",
    functionId: "engineering",
    question: "work_metric",
    useSource: "tool",
    tools: CODING_TOOLS,
  }),
  {
    id: "support-agent",
    name: "Support agent",
    blurb: "Share of eligible tickets the agent handles. Target 50%.",
    category: "agents",
    functionId: "support",
    investmentKind: "agent",
    question: "work_metric",
    useShare: 0.5,
    useBasis: "work_items",
    useSource: "zendesk",
    experience: false,
    agentBlock: true,
    preview: AGENT_PREVIEW,
  },
  {
    id: "it-agent",
    name: "IT service desk agent",
    blurb: "Share of eligible tickets the agent handles. Target 50%.",
    category: "agents",
    functionId: "it",
    investmentKind: "agent",
    question: "work_metric",
    useShare: 0.5,
    useBasis: "work_items",
    useSource: "jira-service",
    experience: false,
    agentBlock: true,
    preview: AGENT_PREVIEW,
  },
  {
    id: "back-office",
    name: "Back-office agent",
    blurb: "Share of eligible work items the agent handles. Target 50%.",
    category: "agents",
    functionId: null,
    investmentKind: "agent",
    question: "work_metric",
    useShare: 0.5,
    useBasis: "work_items",
    useSource: "function",
    experience: false,
    agentBlock: true,
    preview: AGENT_PREVIEW,
  },
  seat({
    id: "writing",
    name: "Writing assistant",
    blurb: "Any function. Share of people using it in a typical week. Target 50%.",
    category: "writing",
    functionId: null,
    question: "work_metric",
    useSource: "tool",
    tools: ASSISTANT_TOOLS,
  }),
  seat({
    id: "analysis",
    name: "Analysis assistant",
    blurb: "Any function. Share of people using it in a typical week. Target 50%.",
    category: "analysis",
    functionId: null,
    question: "work_metric",
    useSource: "tool",
    tools: ASSISTANT_TOOLS,
  }),
  {
    id: "training",
    name: "AI training program",
    blurb: "Share who completed the training. Target 80%, plus tool use after. Main outcome is time to productivity.",
    category: "training",
    functionId: null,
    investmentKind: "training",
    question: "time_to_productivity",
    useShare: 0.8,
    useBasis: "seats",
    useSource: "workday-learning",
    alsoToolUse: true,
    experience: true,
    agentBlock: false,
    preview: WITH_CHECKIN,
  },
  {
    id: "onboarding",
    name: "Onboarding with AI",
    blurb: "Share who completed the training. Target 80%, plus tool use after. Main outcome is time to productivity.",
    category: "training",
    functionId: null,
    investmentKind: "training",
    question: "time_to_productivity",
    useShare: 0.8,
    useBasis: "seats",
    useSource: "workday-learning",
    alsoToolUse: true,
    experience: true,
    agentBlock: false,
    preview: WITH_CHECKIN,
  },
  seat({
    id: "blank",
    name: "Blank",
    blurb: "The function's outcomes, two groups, and a 50% use target.",
    category: "blank",
    functionId: null,
    question: "work_metric",
    useSource: "tool",
  }),
]

export function chainTemplate(id: string): ChainTemplate | undefined {
  return CHAIN_TEMPLATES.find((item) => item.id === id)
}

export function templatesIn(category: TemplateCategoryId): ChainTemplate[] {
  return CHAIN_TEMPLATES.filter((item) => item.category === category)
}

/** Portfolio studies open on the rollout type for that investment. */
export function templateForInvestment(functionId: FunctionId, kind: InvestmentKind): string {
  if (kind === "training") return "training"
  if (kind === "agent") {
    if (functionId === "support") return "support-agent"
    if (functionId === "it") return "it-agent"
    return "back-office"
  }
  if (functionId === "engineering") return "coding"
  return "company-assistant"
}

const TOOL_SOURCE = new Map<string, string>()
for (const tool of [...ASSISTANT_TOOLS, ...CODING_TOOLS]) TOOL_SOURCE.set(tool.name.toLowerCase(), tool.source)

export function toolSource(tool: string): string | undefined {
  return TOOL_SOURCE.get(tool.trim().toLowerCase())
}

export function resolveUseSource(template: ChainTemplate, tool: string, functionId: FunctionId): string {
  if (template.useSource === "tool") return template.tools?.find((item) => item.name === tool)?.source ?? toolSource(tool) ?? "csv-usage"
  if (template.useSource === "function") return WORK_SOURCE[functionId] ?? "netsuite"
  return template.useSource
}

export interface ApplyTemplateOptions {
  keepTeams?: boolean
  functionId?: FunctionId
  tool?: string
  connections?: Record<string, { connected?: boolean }>
  orgTeams?: { id: string; name: string; headcount: number; roleTitle?: string; onetCode?: string | null }[]
}

const TEAM_NAMES = ["Team A", "Team B", "Team C", "Team D", "Team E", "Team F", "Team G", "Team H"]

/** Place the starter chain. The function supplies outcomes. Every block gets its default source. */
export function applyChainTemplate(study: Study, template: ChainTemplate, options?: ApplyTemplateOptions): void {
  const functionId = template.functionId ?? options?.functionId ?? study.functionId
  if (options?.tool?.trim()) study.tool = options.tool.trim()
  study.functionId = functionId
  study.investmentKind = template.investmentKind
  study.agentOnTeams = template.agentBlock ? false : undefined
  study.agentUseOnly = template.agentBlock || undefined
  study.question = template.question
  study.showExperience = template.experience ? undefined : false
  study.showConditions = undefined
  study.useThreshold = {
    share: template.useShare,
    basis: template.useBasis,
    origin: "harrierstone_default",
    confirmed: false,
  }

  const catalog = getTemplate(functionId).metrics.map(toMetric)
  if (template.question === "time_to_productivity") {
    const primary = toMetric({ ...TTP_METRICS[0], name: "Time to productivity" })
    study.metrics = [primary, ...catalog]
    study.primaryMetricId = primary.id
  } else {
    study.metrics = catalog
    study.primaryMetricId = getTemplate(functionId).primaryMetricId
  }

  if (!(options?.keepTeams && study.teams.length > 0)) {
    const org = (options?.orgTeams ?? []).filter((team) => team.headcount >= study.privacyFloor)
    if (org.length > 0) installOrgTeams(study, org, template.oneTeam === true)
    else installPlaceholders(study)
  }
  if (study.graph) {
    study.graph.nodes = []
    study.graph.edges = []
    study.graph.groups = []
  }
  refreshGraph(study)

  const connected = (id: string) => options?.connections?.[id]?.connected === true
  const useAdapter = resolveUseSource(template, study.tool, functionId)
  const also = template.alsoToolUse ? (toolSource(study.tool) ?? "csv-usage") : undefined
  for (const node of study.graph.nodes) {
    if (node.kind === "investment") node.source = presetSource("billing", connected("billing"))
    else if (node.kind === "people" && node.worker !== "agent") node.source = presetSource("csv-org", false)
    else if (node.kind === "use") {
      node.source = presetSource(useAdapter, connected(useAdapter))
      if (also && node.source) {
        node.source.alsoAdapterId = also
        if (!also.startsWith("csv-") && connected(also)) node.source.alsoConnectionId = also
      }
    } else if (node.kind === "outcome" && node.metricId) {
      const adapter = METRIC_SOURCE[node.metricId] ?? "csv-outcomes"
      node.source = presetSource(adapter, connected(adapter))
    } else if (node.kind === "value") {
      node.conversion = { kind: "none" }
      const metric = study.metrics.find((item) => item.id === node.metricId)
      node.title = metric?.name ?? node.title
    }
  }
}

function installPlaceholders(study: Study): void {
  const head = Math.max(20, study.privacyFloor)
  study.roles = [
    {
      id: "role-member",
      title: "Team member",
      headcount: head * 2,
      onetCode: null,
      onetTitle: null,
      confidence: 0,
      tasks: [],
      reviewed: false,
      autoMapped: false,
      overridden: false,
      mapSource: null,
    },
  ]
  study.teams = [
    { id: "team-a", name: "Team A", roleId: "role-member", roles: [{ roleId: "role-member", headcount: head }], headcount: head, arm: "treatment" },
    { id: "team-b", name: "Team B", roleId: "role-member", roles: [{ roleId: "role-member", headcount: head }], headcount: head, arm: "control" },
  ]
}

function installOrgTeams(study: Study, teams: NonNullable<ApplyTemplateOptions["orgTeams"]>, oneTeam: boolean): void {
  const roles = new Map<string, Study["roles"][number]>()
  study.teams = teams.map((team, index) => {
    const title = team.roleTitle || team.name
    const roleId = `role-${slug(title)}`
    const role = roles.get(roleId) ?? {
      id: roleId,
      title,
      headcount: 0,
      onetCode: team.onetCode ?? null,
      onetTitle: null,
      confidence: team.onetCode ? 1 : 0,
      tasks: [],
      reviewed: Boolean(team.onetCode),
      autoMapped: Boolean(team.onetCode),
      overridden: false,
      mapSource: team.onetCode ? ("onet" as const) : null,
    }
    role.headcount += team.headcount
    roles.set(roleId, role)
    const treatment = oneTeam ? index === 0 : index < Math.ceil(teams.length / 2)
    return {
      id: team.id,
      name: team.name,
      roleId,
      roles: [{ roleId, headcount: team.headcount }],
      headcount: team.headcount,
      arm: treatment ? ("treatment" as const) : ("control" as const),
    }
  })
  study.roles = [...roles.values()]
}

/** Drop measurement rows and people names. Team order becomes Team A, Team B, and so on. */
export function serializeTemplate(study: Study, name: string): SavedTemplate {
  const teamKeys = new Map<string, string>()
  study.teams.forEach((team, index) => teamKeys.set(team.id, `team-${index + 1}`))
  const nodeKeys = new Map<string, string>()
  study.graph.nodes.forEach((node, index) => nodeKeys.set(node.id, `n${index}`))
  return {
    id: `tmpl-${crypto.randomUUID().slice(0, 8)}`,
    name: name.trim(),
    functionId: study.functionId,
    investmentKind: study.investmentKind,
    agentOnTeams: study.agentOnTeams,
    question: study.question,
    metrics: study.metrics.map((metric) => ({ ...metric })),
    primaryMetricId: study.primaryMetricId,
    useThreshold: { ...study.useThreshold, confirmed: false },
    teams: study.teams.map((team, index) => ({
      key: teamKeys.get(team.id) ?? `team-${index + 1}`,
      name: TEAM_NAMES[index] ?? `Team ${index + 1}`,
      arm: team.arm,
      headcount: team.headcount,
    })),
    nodes: study.graph.nodes.map((node, index) => ({
      key: nodeKeys.get(node.id) ?? `n${index}`,
      kind: node.kind,
      title: node.kind === "people" ? (TEAM_NAMES[study.teams.findIndex((team) => team.id === node.teamId)] ?? node.title) : node.title,
      x: node.x ?? 0,
      y: node.y ?? 0,
      teamKey: node.teamId ? teamKeys.get(node.teamId) : undefined,
      metricId: node.metricId,
    })),
    edges: study.graph.edges.map((edge) => ({
      from: nodeKeys.get(edge.from) ?? edge.from,
      to: nodeKeys.get(edge.to) ?? edge.to,
      rationale: edge.rationale,
    })),
    groups: (study.graph.groups ?? []).map((group) => ({
      title: group.title,
      childKeys: group.childIds.map((id) => nodeKeys.get(id) ?? id),
      collapsed: group.collapsed,
      x: group.x,
      y: group.y,
      width: group.width,
      height: group.height,
    })),
  }
}

/** Rebuild a study from a saved chain. People names are the template's Team A, Team B labels. */
export function applySavedTemplate(study: Study, saved: SavedTemplate, options?: { keepTeams?: boolean }): void {
  study.functionId = saved.functionId
  study.investmentKind = saved.investmentKind
  study.agentOnTeams = saved.agentOnTeams
  study.question = saved.question
  study.metrics = saved.metrics.map((metric) => ({ ...metric }))
  study.primaryMetricId = saved.primaryMetricId
  study.useThreshold = { ...saved.useThreshold, confirmed: false }
  if (options?.keepTeams && study.teams.length > 0) {
    refreshGraph(study)
    return
  }
  const head = Math.max(study.privacyFloor, 1)
  study.roles = [
    {
      id: "role-member",
      title: "Team member",
      headcount: saved.teams.reduce((sum, team) => sum + team.headcount, 0),
      onetCode: null,
      onetTitle: null,
      confidence: 0,
      tasks: [],
      reviewed: false,
      autoMapped: false,
      overridden: false,
      mapSource: null,
    },
  ]
  study.teams = saved.teams.map((team) => ({
    id: team.key,
    name: team.name,
    roleId: "role-member",
    roles: [{ roleId: "role-member", headcount: Math.max(head, team.headcount) }],
    headcount: Math.max(head, team.headcount),
    arm: team.arm,
  }))
  refreshGraph(study)
  for (const savedNode of saved.nodes) {
    const match = study.graph.nodes.find((node) => nodeSlot(node.kind, node.teamId, node.metricId, node.title) === nodeSlot(savedNode.kind, savedNode.teamKey, savedNode.metricId, savedNode.title))
    if (!match) continue
    match.x = savedNode.x
    match.y = savedNode.y
    if (match.kind !== "people") match.title = savedNode.title
  }
  const groups: CanvasGroup[] = saved.groups.map((group, index) => ({
    id: `group-saved-${index}`,
    title: group.title,
    collapsed: group.collapsed,
    x: group.x,
    y: group.y,
    width: group.width,
    height: group.height,
      childIds: group.childKeys
      .map((key) => {
        const savedNode = saved.nodes.find((node) => node.key === key)
        if (!savedNode) return ""
        return (
          study.graph.nodes.find((node) => nodeSlot(node.kind, node.teamId, node.metricId, node.title) === nodeSlot(savedNode.kind, savedNode.teamKey, savedNode.metricId, savedNode.title))?.id ?? ""
        )
      })
      .filter(Boolean),
  }))
  study.graph.groups = groups.filter((group) => group.childIds.length > 0)
  ensureDefaultGroups(study.graph)
}

function nodeSlot(kind: string, teamKey: string | undefined, metricId: string | undefined, title: string): string {
  if (kind === "people" || kind === "use") return `${kind}:${teamKey ?? title}`
  if (kind === "outcome" || kind === "value") return `${kind}:${metricId ?? title}`
  if (kind === "condition") return `${kind}:${title}`
  return kind
}
