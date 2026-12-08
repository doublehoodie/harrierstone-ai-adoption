import type { ChainEdge, ChainNode, InvestmentKind, Study, StudyGraph, UseThreshold } from "./types"

/** Lowercase lead for mid-sentence use. Prefer modelHeading() when it starts a sentence or heading. */
export const MODEL_NAME = "the HarrierStone model"

/** Capitalized for the start of a sentence or heading. */
export function modelHeading(): string {
  return "The HarrierStone model"
}

export const CONDITION_ITEMS = [
  { id: "manager", title: "Manager support" },
  { id: "time", title: "Time to learn" },
  { id: "policy", title: "Clear AI policy" },
  { id: "training", title: "Training offered" },
  { id: "access", title: "Access" },
] as const

export type ConditionId = (typeof CONDITION_ITEMS)[number]["id"]

const ALLOWED: Record<ChainNode["kind"], ChainNode["kind"][]> = {
  investment: ["people"],
  people: ["use"],
  use: ["outcome"],
  outcome: ["value"],
  condition: ["people", "use"],
  experience: ["people"],
  comparison: ["people"],
  value: [],
}

/** User-facing canvas steps. Code keeps investment / people / use / outcome / value. */
export type CanvasFace = "start" | "people" | "metrics" | "results"

export const CANVAS_FACES: { face: CanvasFace; label: string; hint: string }[] = [
  { face: "start", label: "Start", hint: "Tool, cost, and how it rolls out" },
  { face: "people", label: "People", hint: "Groups, arms, and the use bar" },
  { face: "metrics", label: "Metrics", hint: "What number this rollout should move" },
  { face: "results", label: "Results", hint: "Value and the keep / expand / cut reading" },
]

const FACE_OF: Partial<Record<ChainNode["kind"], CanvasFace>> = {
  investment: "start",
  people: "people",
  outcome: "metrics",
  value: "results",
}

const FACE_LABEL: Record<CanvasFace, string> = {
  start: "Start",
  people: "People",
  metrics: "Metrics",
  results: "Results",
}

const KIND_NAME: Record<ChainNode["kind"], string> = {
  investment: "Start",
  people: "People",
  use: "use",
  outcome: "Metrics",
  value: "Results",
  condition: "a condition",
  experience: "experience",
  comparison: "a comparison",
}

const KIND_X: Record<ChainNode["kind"], number> = {
  investment: 40,
  people: 280,
  use: 500,
  outcome: 520,
  value: 760,
  condition: 280,
  experience: 280,
  comparison: 40,
}

export function faceOf(kind: ChainNode["kind"]): CanvasFace | null {
  return FACE_OF[kind] ?? null
}

export function faceLabel(face: CanvasFace): string {
  return FACE_LABEL[face]
}

/** Nodes shown on the editable canvas. Use, conditions, experience, and comparison stay off-canvas. */
export function canvasNodes(graph: StudyGraph): ChainNode[] {
  return graph.nodes.filter((node) => faceOf(node.kind) != null)
}

/**
 * Display edges for Start → People → Metrics → Results.
 * People → Metrics collapses the internal people → use → outcome path.
 */
export function canvasEdges(graph: StudyGraph): { id: string; from: string; to: string; evidence?: ChainEdge["evidence"]; underlying: string[] }[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const shown: { id: string; from: string; to: string; evidence?: ChainEdge["evidence"]; underlying: string[] }[] = []

  for (const edge of graph.edges) {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    if (!from || !to) continue
    if (from.kind === "investment" && to.kind === "people") {
      shown.push({ id: edge.id, from: edge.from, to: edge.to, evidence: edge.evidence, underlying: [edge.id] })
    }
    if (from.kind === "outcome" && to.kind === "value") {
      shown.push({ id: edge.id, from: edge.from, to: edge.to, evidence: edge.evidence, underlying: [edge.id] })
    }
  }

  const use = graph.nodes.find((node) => node.kind === "use")
  if (use) {
    const fromPeople = graph.edges.filter((edge) => edge.to === use.id && byId.get(edge.from)?.kind === "people")
    const toOutcomes = graph.edges.filter((edge) => edge.from === use.id && byId.get(edge.to)?.kind === "outcome")
    for (const intoUse of fromPeople) {
      for (const out of toOutcomes) {
        shown.push({
          id: `face-${intoUse.from}-${out.to}`,
          from: intoUse.from,
          to: out.to,
          evidence: out.evidence,
          underlying: [intoUse.id, out.id],
        })
      }
    }
  }

  return shown
}

/** Connect two canvas nodes, creating the internal use hop when People links to Metrics. */
export function connectFaces(graph: StudyGraph, fromId: string, toId: string): { ok: true } | { error: string } {
  const from = graph.nodes.find((node) => node.id === fromId)
  const to = graph.nodes.find((node) => node.id === toId)
  if (!from || !to) return { error: "That link is missing one of its ends." }

  if (from.kind === "investment" && to.kind === "people") {
    const result = link(graph, fromId, toId)
    return "error" in result ? result : { ok: true }
  }

  if (from.kind === "people" && to.kind === "outcome") {
    const use = graph.nodes.find((node) => node.kind === "use")
    if (!use) return { error: "Use is missing from the chain." }
    const intoUse = link(graph, fromId, use.id)
    if ("error" in intoUse && !intoUse.error.includes("already")) return intoUse
    const out = link(graph, use.id, toId, { evidence: "missing" })
    if ("error" in out && !out.error.includes("already")) return out
    return { ok: true }
  }

  if (from.kind === "outcome" && to.kind === "value") {
    const result = link(graph, fromId, toId)
    return "error" in result ? result : { ok: true }
  }

  return { error: `${FACE_LABEL[faceOf(from.kind) ?? "start"]} connects onward from here. It does not connect to ${FACE_LABEL[faceOf(to.kind) ?? "results"]}.` }
}

export function defaultThreshold(kind: InvestmentKind): UseThreshold {
  return {
    share: 0.5,
    basis: kind === "agent" ? "work_items" : "seats",
    origin: "harrierstone_default",
    confirmed: false,
  }
}

export function thresholdLabel(threshold: UseThreshold): string {
  const pct = Math.round(threshold.share * 100)
  const bar =
    threshold.basis === "work_items"
      ? `the agent handles at least ${pct}% of the eligible work items`
      : `at least ${pct}% of the people who got the tool use it in a typical week, averaged over the measurement weeks`
  const origin = threshold.origin === "harrierstone_default" ? "HarrierStone default" : "Set for this study"
  return `${origin}: ${bar}.`
}

export function link(
  graph: StudyGraph,
  fromId: string,
  toId: string,
  extra?: Pick<ChainEdge, "rationale" | "taskIds" | "evidence">,
): { edge: ChainEdge } | { error: string } {
  const from = graph.nodes.find((node) => node.id === fromId)
  const to = graph.nodes.find((node) => node.id === toId)
  if (!from || !to) return { error: "That link is missing one of its ends." }
  if (!ALLOWED[from.kind].includes(to.kind)) {
    return { error: `${KIND_NAME[from.kind][0].toUpperCase()}${KIND_NAME[from.kind].slice(1)} connects onward from here. It does not connect to ${KIND_NAME[to.kind]}.` }
  }
  if (from.kind === "experience" && to.kind === "people" && to.worker === "agent") {
    return { error: "Experience is about people using the tool. It does not attach to an agent." }
  }
  if (graph.edges.some((edge) => edge.from === fromId && edge.to === toId)) {
    return { error: "That link is already on the chain." }
  }
  const edge: ChainEdge = { id: `e-${fromId}-${toId}`, from: fromId, to: toId, ...extra }
  graph.edges.push(edge)
  return { edge }
}

function node(partial: ChainNode): ChainNode {
  return partial
}

function place(nodes: ChainNode[]): ChainNode[] {
  const byKind = new Map<ChainNode["kind"], number>()
  return nodes.map((item) => {
    const index = byKind.get(item.kind) ?? 0
    byKind.set(item.kind, index + 1)
    const row = item.kind === "condition" ? 40 + index * 90 : 180 + index * 90
    return { ...item, x: item.x ?? KIND_X[item.kind], y: item.y ?? row }
  })
}

export function graphForStudy(study: Study): StudyGraph {
  const threshold = study.useThreshold ?? defaultThreshold(study.investmentKind)
  const nodes: ChainNode[] = [
    node({
      id: "investment",
      kind: "investment",
      title: study.tool || "Investment",
      tool: study.tool,
      rolloutDate: study.design.rolloutDate,
      cost: { seats: study.weeklyLoadedCost, tokens: 0, agents: 0, training: study.otherSpend },
    }),
    node({
      id: "use",
      kind: "use",
      title: study.investmentKind === "agent" ? `${study.tool} runs` : `Weekly use of ${study.tool}`,
      threshold,
    }),
    node({ id: "value", kind: "value", title: "Not converted to money", conversion: { kind: "none" } }),
    node({
      id: "comparison",
      kind: "comparison",
      title: study.design.type === "before_after" ? "Before and after" : "Held-back comparison",
      expandIntoControl: study.design.expandIntoControl,
    }),
    node({ id: "experience", kind: "experience", title: "Experience" }),
  ]
  for (const item of CONDITION_ITEMS) {
    nodes.push(node({ id: `condition-${item.id}`, kind: "condition", title: item.title, conditionId: item.id, met: null }))
  }
  for (const metric of study.metrics) {
    nodes.push(node({ id: `outcome-${metric.id}`, kind: "outcome", title: metric.name, metricId: metric.id }))
  }
  const floor = study.privacyFloor
  for (const team of study.teams) {
    if (team.headcount < floor) continue
    nodes.push(
      node({
        id: `people-${team.id}`,
        kind: "people",
        title: team.name,
        teamId: team.id,
        roleId: team.roleId,
        headcount: team.headcount,
        worker: "person",
        arm: team.arm,
      }),
    )
  }
  if (study.investmentKind === "agent") {
    nodes.push(node({ id: "people-agent", kind: "people", title: study.tool, teamId: "", roleId: null, headcount: 0, worker: "agent", arm: "treatment" }))
  }

  const graph: StudyGraph = {
    version: 1,
    lockedAt: study.design.locked ? study.design.lockedAt : null,
    amendments: study.amendments.map((item) => ({ at: item.at, note: item.note })),
    nodes: place(nodes),
    edges: [],
  }

  const people = nodes.filter((item) => item.kind === "people")
  const taskIds = study.roles
    .filter((role) => role.headcount >= floor)
    .flatMap((role) => role.tasks.map((task) => task.name))
    .slice(0, 8)

  for (const group of people) {
    link(graph, "investment", group.id)
    link(graph, "comparison", group.id)
    if (group.worker === "person") link(graph, "experience", group.id)
    if (group.arm === "treatment" || group.worker === "agent") link(graph, group.id, "use")
  }
  for (const item of CONDITION_ITEMS) link(graph, `condition-${item.id}`, "use")
  for (const metric of study.metrics) {
    link(graph, "use", `outcome-${metric.id}`, {
      rationale: `Use of ${study.tool} is expected to move ${metric.name}.`,
      taskIds,
      evidence: "missing",
    })
    link(graph, `outcome-${metric.id}`, "value")
  }
  return graph
}

export function refreshGraph(study: Study): void {
  if (!study.useThreshold) study.useThreshold = defaultThreshold(study.investmentKind)
  const previous = study.graph
  const next = graphForStudy(study)
  if (previous) {
    const prior = new Map(previous.nodes.map((item) => [item.id, item]))
    next.nodes = next.nodes.map((item) => {
      const was = prior.get(item.id)
      if (!was) return item
      return {
        ...item,
        x: was.x ?? item.x,
        y: was.y ?? item.y,
        met: item.kind === "condition" ? (was.met ?? item.met) : item.met,
        conversion: item.kind === "value" ? (was.conversion ?? item.conversion) : item.conversion,
        title: item.kind === "value" && was.conversion ? was.title : item.title,
        threshold: item.kind === "use" ? (was.threshold ?? item.threshold) : item.threshold,
      }
    })
  }
  study.graph = next
}

export function validateChain(graph: StudyGraph, privacyFloor = 5): string[] {
  const missing: string[] = []
  const use = graph.nodes.find((item) => item.kind === "use")
  if (!use?.threshold) {
    missing.push("Set a use threshold. The HarrierStone default is 50% until you change it.")
  } else if (!use.threshold.confirmed) {
    missing.push("Confirm the use threshold. It stays on this list until you do, including the HarrierStone default of 50%.")
  } else if (use.threshold.share <= 0 || use.threshold.share > 1) {
    missing.push("The use threshold has to be above 0% and no more than 100%.")
  }

  const outcomes = graph.nodes.filter((item) => item.kind === "outcome")
  if (outcomes.length === 0) missing.push("Add a work outcome the use should move.")
  for (const outcome of outcomes) {
    const fromUse = graph.edges.some((edge) => edge.to === outcome.id && graph.nodes.find((item) => item.id === edge.from)?.kind === "use")
    const toValue = graph.edges.some((edge) => edge.from === outcome.id && graph.nodes.find((item) => item.id === edge.to)?.kind === "value")
    if (!fromUse) missing.push(`Link ${outcome.title} to the use that should move it.`)
    if (!toValue) missing.push(`Give ${outcome.title} a value, or mark that it is not converted to money.`)
  }

  for (const value of graph.nodes.filter((item) => item.kind === "value" && item.conversion?.kind === "rate")) {
    const rate = value.conversion
    if (rate?.kind === "rate" && (!rate.source.trim() || !rate.owner.trim())) {
      missing.push(`The rate on ${value.title} needs a source and an owner.`)
    }
  }

  for (const group of graph.nodes.filter((item) => item.kind === "people" && item.worker !== "agent")) {
    if ((group.headcount ?? 0) < privacyFloor) {
      missing.push(`${group.title} has fewer than ${privacyFloor} people. Groups under ${privacyFloor} stay out of the chain.`)
    }
  }

  const comparison = graph.nodes.find((item) => item.kind === "comparison")
  const comparisonLinks = comparison ? graph.edges.some((edge) => edge.from === comparison.id) : false
  if (!comparison || !comparisonLinks) missing.push("Add a comparison.")

  for (const edge of graph.edges) {
    const from = graph.nodes.find((item) => item.id === edge.from)
    const to = graph.nodes.find((item) => item.id === edge.to)
    if (from?.kind === "experience" && to?.kind === "people" && to.worker === "agent") {
      missing.push("Experience is about people using the tool. It does not attach to an agent.")
    }
  }

  return missing
}
