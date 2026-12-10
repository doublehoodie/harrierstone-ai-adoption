import { ensureDefaultGroups, refreshGraph } from "./chain"
import { TTP_METRICS } from "./starters"
import { getTemplate, toMetric } from "./templates"
import type { CanvasGroup, FunctionId, InvestmentKind, Metric, Study, StudyQuestion } from "./types"
import type { SavedTemplate } from "./workspace"

export interface ChainTemplate {
  id: string
  name: string
  blurb: string
  functionId: FunctionId
  investmentKind: InvestmentKind
  question: StudyQuestion
  /** Metric ids to keep. Empty means the blank chain. */
  metricIds: string[]
  primaryMetricId: string | null
  /** Rename the primary metric on the canvas. */
  primaryName?: string
  preview: ("investment" | "people" | "use" | "outcome" | "value" | "verdict" | "condition" | "experience")[]
}

export const CHAIN_TEMPLATES: ChainTemplate[] = [
  {
    id: "coding",
    name: "Coding assistant for engineering",
    blurb: "PR cycle time, PRs merged, change failure rate, time to first review.",
    functionId: "engineering",
    investmentKind: "seats",
    question: "work_metric",
    metricIds: ["eng.cycle_time", "eng.throughput", "eng.change_fail", "eng.review_wait"],
    primaryMetricId: "eng.cycle_time",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "support",
    name: "Support agent",
    blurb: "Agent use is the share of eligible tickets handled. Time to resolution, CSAT, reopen rate.",
    functionId: "support",
    investmentKind: "agent",
    question: "work_metric",
    metricIds: ["sup.resolution", "sup.csat", "sup.reopen"],
    primaryMetricId: "sup.resolution",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "recruiting",
    name: "Recruiting assistant",
    blurb: "Time to fill and requisitions filled.",
    functionId: "hr",
    investmentKind: "seats",
    question: "work_metric",
    metricIds: ["hr.time_to_fill", "hr.reqs"],
    primaryMetricId: "hr.time_to_fill",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "sales",
    name: "Sales writing assistant",
    blurb: "Win rate and sales cycle.",
    functionId: "sales",
    investmentKind: "seats",
    question: "work_metric",
    metricIds: ["sales.win_rate", "sales.cycle"],
    primaryMetricId: "sales.win_rate",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "finance",
    name: "Finance close assistant",
    blurb: "Days to close and invoices processed.",
    functionId: "finance",
    investmentKind: "seats",
    question: "work_metric",
    metricIds: ["fin.close", "fin.invoices"],
    primaryMetricId: "fin.close",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "marketing",
    name: "Marketing content assistant",
    blurb: "Campaign cycle time and assets shipped.",
    functionId: "marketing",
    investmentKind: "seats",
    question: "work_metric",
    metricIds: ["mkt.cycle", "mkt.output"],
    primaryMetricId: "mkt.cycle",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "training",
    name: "AI training program",
    blurb: "Time to productivity.",
    functionId: "engineering",
    investmentKind: "training",
    question: "time_to_productivity",
    metricIds: ["ttp.tool_ramp"],
    primaryMetricId: "ttp.tool_ramp",
    primaryName: "Time to productivity",
    preview: ["investment", "people", "use", "condition", "experience", "outcome", "value", "verdict"],
  },
  {
    id: "blank",
    name: "Blank",
    blurb: "Investment, conditions, experience, and a verdict. Add the rest yourself.",
    functionId: "engineering",
    investmentKind: "seats",
    question: "work_metric",
    metricIds: [],
    primaryMetricId: null,
    preview: ["investment", "condition", "experience", "verdict"],
  },
]

export function chainTemplate(id: string): ChainTemplate | undefined {
  return CHAIN_TEMPLATES.find((item) => item.id === id)
}

/** Portfolio studies open on the template for that function. Training investments use the training program. */
export function templateForInvestment(functionId: FunctionId, kind: InvestmentKind): string {
  if (kind === "training") return "training"
  const match: Partial<Record<FunctionId, string>> = {
    engineering: "coding",
    support: "support",
    hr: "recruiting",
    sales: "sales",
    finance: "finance",
    marketing: "marketing",
  }
  return match[functionId] ?? "blank"
}

const TEAM_NAMES = ["Team A", "Team B", "Team C", "Team D", "Team E", "Team F", "Team G", "Team H"]

/** Place the starter chain: two groups, use on the group that gets it first, outcomes already linked. */
export function applyChainTemplate(study: Study, template: ChainTemplate, options?: { keepTeams?: boolean }): void {
  study.functionId = template.functionId
  study.investmentKind = template.investmentKind
  study.agentOnTeams = template.investmentKind === "agent"
  study.question = template.question
  if (template.investmentKind === "agent" || template.investmentKind === "training") {
    study.useThreshold = {
      share: 0.5,
      basis: template.investmentKind === "agent" ? "work_items" : "seats",
      origin: "harrierstone_default",
      confirmed: false,
    }
  }

  if (template.id === "blank") {
    study.metrics = []
    study.primaryMetricId = null
    study.teams = []
    study.roles = []
    refreshGraph(study)
    return
  }

  const catalog = template.metricIds[0]?.startsWith("ttp.") ? TTP_METRICS.map(toMetric) : getTemplate(template.functionId).metrics.map(toMetric)
  const metrics = template.metricIds.map((id) => catalog.find((metric) => metric.id === id)).filter((metric): metric is Metric => Boolean(metric))
  if (template.primaryName && metrics[0]) metrics[0] = { ...metrics[0], name: template.primaryName }
  study.metrics = metrics
  study.primaryMetricId = template.primaryMetricId

  if (options?.keepTeams && study.teams.length > 0) {
    refreshGraph(study)
    for (const use of study.graph.nodes.filter((node) => node.kind === "use")) {
      if (use.threshold) use.threshold = { ...use.threshold, basis: study.useThreshold.basis, confirmed: false }
    }
    return
  }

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
  refreshGraph(study)
  for (const use of study.graph.nodes.filter((node) => node.kind === "use")) {
    if (use.threshold) use.threshold = { ...use.threshold, basis: study.useThreshold.basis, confirmed: false }
  }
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
