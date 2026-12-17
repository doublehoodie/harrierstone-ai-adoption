import { rateBlocksChain } from "./cost-value"
import type { ChainEdge, ChainNode, InvestmentKind, Study, StudyGraph, UseThreshold } from "./types"

/** Lowercase lead for mid-sentence use. Prefer modelHeading() when it starts a sentence or heading. */
export const MODEL_NAME = "the Quarry model"

/** Capitalized for the start of a sentence or heading. */
export function modelHeading(): string {
  return "The Quarry model"
}

/** How a use node reads in a sentence. Node titles name the team only; the agent node names itself. */
export function useLabel(node: Pick<ChainNode, "title" | "teamId">): string {
  return node.teamId ? `${node.title} use` : node.title
}

export const CONDITION_ITEMS = [
  { id: "access", title: "Access", kind: "fact", question: "Can people get access?" },
  { id: "training", title: "Training offered", kind: "fact", question: "Is training offered?" },
  { id: "policy", title: "Clear AI policy", kind: "fact", question: "Is there a clear policy for using it?" },
  { id: "manager", title: "Manager support", kind: "rated", question: "My manager has supported my use of [tool]." },
  { id: "time", title: "Time to learn", kind: "rated", question: "I've had the time I need at work to learn [tool]." },
] as const

export type ConditionId = (typeof CONDITION_ITEMS)[number]["id"]

export function conditionQuestion(id: string, tool: string): string {
  const item = CONDITION_ITEMS.find((entry) => entry.id === id)
  return (item?.question ?? "").replaceAll("[tool]", tool.trim() || "the tool")
}

/** Write one group's fact answer without touching the other groups. */
export function applyConditionMark(node: ChainNode, teamId: string, met: boolean | null, asOf?: string, note?: string): void {
  const marks = [...(node.marks ?? [])]
  const next = { teamId, met, asOf: asOf || undefined, note: note?.trim() || undefined }
  const index = marks.findIndex((mark) => mark.teamId === teamId)
  if (index >= 0) marks[index] = { ...marks[index], ...next }
  else marks.push(next)
  node.marks = marks
  const rollout = marks.filter((mark) => mark.met === true || mark.met === false)
  if (rollout.length > 0 && rollout.every((mark) => mark.met === rollout[0].met)) node.met = rollout[0].met
  else node.met = null
}

const ALLOWED: Record<ChainNode["kind"], ChainNode["kind"][]> = {
  investment: ["people"],
  people: ["use", "outcome"],
  use: ["outcome"],
  outcome: ["value"],
  value: ["verdict"],
  verdict: [],
  condition: ["people", "use"],
  experience: ["people"],
  comparison: ["people"],
}

/** Palette items users can drag onto the canvas. */
export type CanvasKind = "investment" | "people" | "use" | "outcome" | "value" | "verdict" | "condition" | "experience"

/** Stripe color for a canvas block. Fill stays white; mark is the 3px left edge. */
export const KIND_TONE: Record<ChainNode["kind"], { fill: string; mark: string }> = {
  investment: { fill: "#ffffff", mark: "#24558f" },
  people: { fill: "#ffffff", mark: "#1d6b3c" },
  use: { fill: "#ffffff", mark: "#0e6e66" },
  outcome: { fill: "#ffffff", mark: "#8a5a10" },
  value: { fill: "#ffffff", mark: "#8a4b22" },
  verdict: { fill: "#ffffff", mark: "#4c3d8f" },
  condition: { fill: "#ffffff", mark: "#5f5f5f" },
  experience: { fill: "#ffffff", mark: "#8a3050" },
  comparison: { fill: "#ffffff", mark: "#5f5f5f" },
}

const KIND_NAME: Record<ChainNode["kind"], string> = {
  investment: "Investment",
  people: "People",
  use: "Use",
  outcome: "Outcomes",
  value: "Value",
  verdict: "Decision",
  condition: "a condition",
  experience: "Experience",
  comparison: "a comparison",
}

/** Card sizes the canvas draws. Columns are 264px frames plus a 120px connector gap. */
export const CANVAS_W = 240
/** Title, status, and source fit inside the padding. */
export const CANVAS_MIN_H = 88
export const CANVAS_H = CANVAS_MIN_H
export const CANVAS_ABOVE_H = CANVAS_MIN_H
export const FRAME_W = 264
export const FRAME_PAD = 12
export const FRAME_HEADER = 40
export const CHILD_GAP = 12
export const STACK_GAP = 48
const COL = FRAME_W + 120
const X0 = 16
const ROW = CANVAS_MIN_H + STACK_GAP

/** Experience over Investment, Conditions over People. Main row at y 200. */
export const ABOVE_TOP = 0
export const MAIN_TOP = 200
/** Default Waits y when Gets it first is collapsed at MAIN_TOP. */
export const WAITS_TOP = MAIN_TOP + CANVAS_MIN_H + STACK_GAP

/** Columns left to right: Investment, People, Use, Outcomes, Value, Decision. */
export const LAYER_X: Record<ChainNode["kind"], number> = {
  investment: X0,
  people: X0 + COL,
  use: X0 + 2 * COL,
  outcome: X0 + 3 * COL,
  value: X0 + 4 * COL,
  verdict: X0 + 5 * COL,
  condition: X0 + COL,
  experience: X0,
  comparison: X0,
}

export function collapsedBlockHeight(): number {
  return CANVAS_MIN_H
}

export function expandedGroupSize(memberCount: number): { width: number; height: number } {
  const n = Math.max(0, memberCount)
  const body = n === 0 ? 0 : n * CANVAS_MIN_H + Math.max(0, n - 1) * CHILD_GAP
  const summary = 16 + 4 + 16
  return {
    width: FRAME_W,
    height: FRAME_PAD + FRAME_HEADER + summary + (n > 0 ? CHILD_GAP : 0) + body + FRAME_PAD,
  }
}

function shiftGroup(graph: StudyGraph, groupId: string, dy: number): void {
  if (dy === 0) return
  const group = graph.groups?.find((item) => item.id === groupId)
  if (!group) return
  group.y += dy
  for (const id of group.childIds) {
    const node = graph.nodes.find((item) => item.id === id)
    if (node?.y != null) node.y += dy
  }
}

/** Keep the people column stacked: Conditions, Gets it first, then Waits. */
export function placeWaitsUnderFirst(graph: StudyGraph): void {
  const conditions = graph.groups?.find((group) => group.id === "group-conditions")
  const first = graph.groups?.find((group) => group.id === "group-gets-it-first")
  const waits = graph.groups?.find((group) => group.id === "group-waits")
  if (conditions && first) {
    const conditionsH = conditions.collapsed ? CANVAS_MIN_H : conditions.height
    const nextFirst = Math.max(MAIN_TOP, conditions.y + conditionsH + STACK_GAP)
    shiftGroup(graph, first.id, nextFirst - first.y)
  }
  if (!first || !waits) return
  const firstH = first.collapsed ? CANVAS_MIN_H : first.height
  const nextWaits = first.y + firstH + STACK_GAP
  shiftGroup(graph, waits.id, nextWaits - waits.y)
}

export function layerLabel(kind: ChainNode["kind"]): string {
  if (kind === "outcome") return "Outcomes"
  if (kind === "condition") return "Condition"
  if (kind === "comparison") return "Waits"
  return KIND_NAME[kind]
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
    return { error: `${KIND_NAME[from.kind]} connects onward from here. It does not connect to ${KIND_NAME[to.kind]}.` }
  }
  if (from.kind === "experience" && to.kind === "people" && to.worker === "agent") {
    return { error: "Experience is for people using the tool, not agents." }
  }
  if (from.kind === "investment" && to.kind === "people") {
    if (to.arm === "unassigned") {
      return { error: "Assign this group to Gets it first or Waits before linking it to the investment." }
    }
    if (to.arm === "control" && to.worker !== "agent") {
      return { error: "Groups that wait connect to the outcomes they are compared on, not to the investment. In a staggered design, link them when their later date arrives." }
    }
  }
  if (from.kind === "people" && to.kind === "use" && from.arm === "control" && from.worker !== "agent") {
    return { error: "Groups that wait do not have a use of the tool. Link them to the outcomes they are compared on." }
  }
  if (from.kind === "people" && to.kind === "outcome" && (from.arm === "treatment" || from.worker === "agent")) {
    return { error: "Groups that get it first connect through Use, not straight to Outcomes." }
  }
  if (graph.edges.some((edge) => edge.from === fromId && edge.to === toId)) {
    return { error: "That link is already on the chain." }
  }
  const edge: ChainEdge = { id: `e-${fromId}-${toId}`, from: fromId, to: toId, ...extra }
  graph.edges.push(edge)
  return { edge }
}

/** Link Investment → waiting group for a staggered later date. */
export function linkStaggeredJoin(graph: StudyGraph, peopleId: string): { edge: ChainEdge } | { error: string } {
  const people = graph.nodes.find((node) => node.id === peopleId)
  if (!people || people.kind !== "people") return { error: "Pick a people group." }
  if (people.arm !== "control") return { error: "Only a waiting group joins the investment on a later date." }
  const from = graph.nodes.find((node) => node.kind === "investment")
  if (!from) return { error: "Investment is missing." }
  if (graph.edges.some((edge) => edge.from === from.id && edge.to === peopleId)) {
    return { error: "That link is already on the chain." }
  }
  if (!ALLOWED.investment.includes("people")) return { error: "Investment cannot link to People." }
  const edge: ChainEdge = {
    id: `e-${from.id}-${peopleId}-stagger`,
    from: from.id,
    to: peopleId,
    rationale: "Joins on the later wave date.",
    evidence: "assumed",
  }
  graph.edges.push(edge)
  return { edge }
}

function node(partial: ChainNode): ChainNode {
  return partial
}

/** Place nodes in layer columns, with rollout and hold-back lanes. */
export function layoutGraph(nodes: ChainNode[]): ChainNode[] {
  const treatment = nodes.filter((item) => item.kind === "people" && (item.arm === "treatment" || item.worker === "agent"))
  const control = nodes.filter((item) => item.kind === "people" && item.arm === "control")
  const unassigned = nodes.filter((item) => item.kind === "people" && item.arm === "unassigned")
  const uses = nodes.filter((item) => item.kind === "use")
  const outcomes = nodes.filter((item) => item.kind === "outcome")
  const values = nodes.filter((item) => item.kind === "value")
  const conditions = nodes.filter((item) => item.kind === "condition")
  const experiences = nodes.filter((item) => item.kind === "experience")

  const placed = new Map<string, { x: number; y: number }>()

  for (const item of nodes.filter((n) => n.kind === "investment")) {
    placed.set(item.id, { x: LAYER_X.investment, y: MAIN_TOP })
  }
  treatment.forEach((item, index) => placed.set(item.id, { x: LAYER_X.people, y: MAIN_TOP + index * ROW }))
  control.forEach((item, index) => placed.set(item.id, { x: LAYER_X.people, y: WAITS_TOP + index * ROW }))
  unassigned.forEach((item, index) => placed.set(item.id, { x: LAYER_X.people, y: WAITS_TOP + ROW + index * ROW }))
  uses.forEach((item, index) => placed.set(item.id, { x: LAYER_X.use, y: MAIN_TOP + index * ROW }))
  outcomes.forEach((item, index) => placed.set(item.id, { x: LAYER_X.outcome, y: MAIN_TOP + index * ROW }))
  values.forEach((item, index) => placed.set(item.id, { x: LAYER_X.value, y: MAIN_TOP + index * ROW }))
  for (const item of nodes.filter((n) => n.kind === "verdict")) {
    placed.set(item.id, { x: LAYER_X.verdict, y: MAIN_TOP })
  }
  conditions.forEach((item, index) => placed.set(item.id, { x: LAYER_X.condition, y: ABOVE_TOP + index * ROW }))
  experiences.forEach((item, index) => placed.set(item.id, { x: LAYER_X.experience, y: ABOVE_TOP + index * ROW }))

  return nodes.map((item) => {
    const spot = placed.get(item.id) ?? { x: LAYER_X[item.kind], y: MAIN_TOP }
    return { ...item, x: item.x ?? spot.x, y: item.y ?? spot.y }
  })
}

/** Force positions into lanes (Tidy up). */
export function tidyLayout(nodes: ChainNode[]): ChainNode[] {
  return layoutGraph(nodes.map((item) => ({ ...item, x: undefined, y: undefined })))
}

/** Restore template places. Keeps which groups are expanded. Blocks do not overlap. */
export function tidyCanvasLayout(graph: StudyGraph): void {
  const groups = [...(graph.groups ?? [])]
  for (const group of groups) {
    if (!isBuiltinGroup(group)) group.childIds = []
  }
  for (const spec of DEFAULT_GROUPS) {
    const group = groups.find((item) => item.id === spec.id)
    if (!group) continue
    const collapsed = group.collapsed !== false
    group.childIds = graph.nodes.filter((node) => slotFor(node) === spec.id).map((node) => node.id)
    group.x = spec.x
    group.y = spec.y
    group.builtin = true
    group.kind = spec.kind
    group.title = spec.title
    group.collapsed = collapsed
    group.width = collapsed ? CANVAS_W : FRAME_W
    group.height = collapsed ? CANVAS_MIN_H : expandedGroupSize(group.childIds.length).height
  }
  graph.groups = groups.filter((group) => isBuiltinGroup(group) || group.childIds.length > 0)
  for (const node of graph.nodes) {
    node.x = undefined
    node.y = undefined
  }
  graph.nodes = layoutGraph(graph.nodes)
  for (const group of graph.groups ?? []) {
    if (group.collapsed) {
      group.width = CANVAS_W
      group.height = CANVAS_MIN_H
      continue
    }
    stackGroupMembers(graph, group.id)
  }
  placeWaitsUnderFirst(graph)
  separateOverlaps(graph)
}

/** Push blocks in the same column down until none overlap and the gap is 48px. */
export function separateOverlaps(graph: StudyGraph): void {
  const hidden = new Set<string>()
  const inside = new Set<string>()
  for (const group of graph.groups ?? []) {
    for (const id of group.childIds) {
      if (group.collapsed) hidden.add(id)
      else inside.add(id)
    }
  }
  for (let pass = 0; pass < 24; pass += 1) {
    const boxes = topBoxes(graph, hidden, inside)
    boxes.sort((a, b) => a.y - b.y || a.x - b.x)
    let moved = false
    for (let i = 0; i < boxes.length && !moved; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i]
        const b = boxes[j]
        if (a.x >= b.x + b.w || a.x + a.w <= b.x) continue
        const gap = b.y - (a.y + a.h)
        if (gap >= STACK_GAP) continue
        shiftBox(graph, b.id, b.kind, STACK_GAP - gap)
        moved = true
        break
      }
    }
    if (!moved) break
  }
}

function topBoxes(graph: StudyGraph, hidden: Set<string>, inside: Set<string>): { id: string; kind: "group" | "node"; x: number; y: number; w: number; h: number }[] {
  const boxes: { id: string; kind: "group" | "node"; x: number; y: number; w: number; h: number }[] = (graph.groups ?? []).map((group) => ({
    id: group.id,
    kind: "group" as const,
    x: group.x,
    y: group.y,
    w: group.collapsed ? CANVAS_W : group.width || FRAME_W,
    h: group.collapsed ? CANVAS_MIN_H : group.height || CANVAS_MIN_H,
  }))
  for (const node of graph.nodes) {
    if (hidden.has(node.id) || inside.has(node.id)) continue
    boxes.push({
      id: node.id,
      kind: "node",
      x: node.x ?? 0,
      y: node.y ?? 0,
      w: CANVAS_W,
      h: CANVAS_MIN_H,
    })
  }
  return boxes
}

function shiftBox(graph: StudyGraph, id: string, kind: "group" | "node", dy: number): void {
  if (kind === "node") {
    const node = graph.nodes.find((item) => item.id === id)
    if (node) node.y = (node.y ?? 0) + dy
    return
  }
  const group = graph.groups?.find((item) => item.id === id)
  if (!group) return
  group.y += dy
  for (const childId of group.childIds) {
    const node = graph.nodes.find((item) => item.id === childId)
    if (node?.y != null) node.y += dy
  }
}

/** Place members inside an open group frame. Clears any free-canvas positions. */
export function stackGroupMembers(graph: StudyGraph, groupId: string): void {
  const group = graph.groups?.find((item) => item.id === groupId)
  if (!group || group.collapsed) return
  const members = group.childIds.flatMap((id) => {
    const node = graph.nodes.find((item) => item.id === id)
    return node ? [node] : []
  })
  const size = expandedGroupSize(members.length)
  group.width = size.width
  group.height = size.height
  members.forEach((node, index) => {
    node.x = group.x + FRAME_PAD
    node.y = group.y + FRAME_PAD + FRAME_HEADER + index * (CANVAS_MIN_H + CHILD_GAP)
  })
}

export function graphForStudy(study: Study): StudyGraph {
  const threshold = study.useThreshold ?? defaultThreshold(study.investmentKind)
  const floor = study.privacyFloor
  const showExperience = study.showExperience !== false
  const showConditions = study.showConditions !== false
  const nodes: ChainNode[] = [
    node({
      id: "investment",
      kind: "investment",
      title: study.tool || "Investment",
      tool: study.tool,
      rolloutDate: study.design.rolloutDate,
      cost: { seats: study.weeklyLoadedCost, tokens: 0, agents: 0, training: study.otherSpend },
    }),
    node({ id: "verdict", kind: "verdict", title: "Decision" }),
  ]
  if (showExperience) nodes.splice(1, 0, node({ id: "experience", kind: "experience", title: "Experience" }))
  if (showConditions) {
    for (const item of CONDITION_ITEMS) {
      nodes.push(node({ id: `condition-${item.id}`, kind: "condition", title: item.title, conditionId: item.id, met: null }))
    }
  }

  const people: ChainNode[] = []
  for (const team of study.teams) {
    if (team.headcount < floor) continue
    const group = node({
      id: `people-${team.id}`,
      kind: "people",
      title: team.name,
      teamId: team.id,
      roleId: team.roleId,
      headcount: team.headcount,
      worker: "person",
      arm: team.arm,
    })
    people.push(group)
    nodes.push(group)
  }
  if (study.investmentKind === "agent" && !study.agentOnTeams) {
    const agent = node({
      id: "people-agent",
      kind: "people",
      title: study.tool,
      teamId: "",
      roleId: null,
      headcount: 0,
      worker: "agent",
      arm: "treatment",
    })
    people.push(agent)
    nodes.push(agent)
  }

  const rollout = study.agentUseOnly
    ? people.filter((group) => group.worker === "agent")
    : people.filter((group) => group.arm === "treatment" || group.worker === "agent")
  for (const group of rollout) {
    nodes.push(
      node({
        id: `use-${group.id}`,
        kind: "use",
        title: group.worker === "agent" ? `${study.tool} runs` : group.title,
        teamId: group.teamId,
        threshold: { ...threshold },
        cadence: "weekly",
      }),
    )
  }

  for (const metric of study.metrics) {
    nodes.push(
      node({
        id: `outcome-${metric.id}`,
        kind: "outcome",
        title: metric.name,
        metricId: metric.id,
        primary: metric.id === study.primaryMetricId,
      }),
    )
    nodes.push(
      node({
        id: `value-${metric.id}`,
        kind: "value",
        title: metric.name,
        metricId: metric.id,
        conversion: { kind: "none" },
        joinsValueTotal: false,
      }),
    )
  }

  const graph: StudyGraph = {
    version: 1,
    lockedAt: study.design.locked ? study.design.lockedAt : null,
    amendments: study.amendments.map((item) => ({ at: item.at, note: item.note })),
    nodes: layoutGraph(nodes),
    edges: [],
  }

  const taskIds = study.roles
    .filter((role) => role.headcount >= floor)
    .flatMap((role) => role.tasks.map((task) => task.name))
    .slice(0, 8)

  for (const group of people) {
    if (group.worker === "agent" || (group.arm === "treatment" && !study.agentUseOnly)) {
      link(graph, "investment", group.id)
      const useId = `use-${group.id}`
      link(graph, group.id, useId)
      for (const metric of study.metrics) {
        link(graph, useId, `outcome-${metric.id}`, {
          rationale: `Use of ${study.tool} is expected to move ${metric.name}.`,
          taskIds,
          evidence: "missing",
        })
      }
    } else if (group.arm === "treatment") {
      link(graph, "investment", group.id)
    } else if (group.arm === "control") {
      for (const metric of study.metrics) {
        link(graph, group.id, `outcome-${metric.id}`, {
          rationale: `${group.title} is the comparison for ${metric.name}.`,
          evidence: "missing",
        })
      }
      if (study.design.type === "staggered" && study.design.secondWaveDate) {
        linkStaggeredJoin(graph, group.id)
      }
    }
    if (showExperience && group.worker === "person") link(graph, "experience", group.id)
  }

  if (showConditions) {
    const rolloutUses = graph.nodes.filter((item) => item.kind === "use")
    for (const item of CONDITION_ITEMS) {
      for (const use of rolloutUses) link(graph, `condition-${item.id}`, use.id)
    }
  }

  for (const metric of study.metrics) {
    link(graph, `outcome-${metric.id}`, `value-${metric.id}`)
    link(graph, `value-${metric.id}`, "verdict")
  }

  return graph
}

export function refreshGraph(study: Study): void {
  if (!study.useThreshold) study.useThreshold = defaultThreshold(study.investmentKind)
  const previous = study.graph
  const next = graphForStudy(study)
  if (previous) {
    const prior = new Map(previous.nodes.map((item) => [item.id, item]))
    // Migrate old single value node onto primary value.
    const oldValue = previous.nodes.find((item) => item.kind === "value" && item.id === "value")
    next.nodes = next.nodes.map((item) => {
      const was = prior.get(item.id)
      if (!was) {
        if (item.kind === "value" && oldValue && item.metricId === study.primaryMetricId) {
          return {
            ...item,
            x: oldValue.x ?? item.x,
            y: oldValue.y ?? item.y,
            conversion: oldValue.conversion ?? item.conversion,
            title: oldValue.conversion && oldValue.conversion.kind !== "none" ? oldValue.title : item.title,
            joinsValueTotal: oldValue.joinsValueTotal ?? false,
          }
        }
        return item
      }
      return {
        ...item,
        x: was.x ?? item.x,
        y: was.y ?? item.y,
        met: item.kind === "condition" ? (was.met ?? item.met) : item.met,
        marks: item.kind === "condition" ? (was.marks ?? item.marks) : item.marks,
        ratings: item.kind === "condition" ? (was.ratings ?? item.ratings) : item.ratings,
        asOf: item.kind === "condition" ? (was.asOf ?? item.asOf) : item.asOf,
        note: was.note ?? item.note,
        source: was.source ?? item.source,
        senderName: item.kind === "experience" ? (was.senderName ?? item.senderName) : item.senderName,
        audienceTeamIds: item.kind === "experience" ? (was.audienceTeamIds ?? item.audienceTeamIds) : item.audienceTeamIds,
        baselineSendOn: item.kind === "experience" ? (was.baselineSendOn ?? item.baselineSendOn) : item.baselineSendOn,
        followUpWeek: item.kind === "experience" ? (was.followUpWeek ?? item.followUpWeek) : item.followUpWeek,
        reminderDays: item.kind === "experience" ? (was.reminderDays ?? item.reminderDays) : item.reminderDays,
        noticeSentAt: item.kind === "experience" ? (was.noticeSentAt ?? item.noticeSentAt) : item.noticeSentAt,
        vendor: was.vendor ?? item.vendor,
        annualCost: was.annualCost ?? item.annualCost,
        seats: was.seats ?? item.seats,
        costLines: was.costLines ?? item.costLines,
        channel: was.channel ?? item.channel,
        conversion: item.kind === "value" ? (was.conversion ?? item.conversion) : item.conversion,
        title:
          item.kind === "value"
            ? was.conversion && was.conversion.kind !== "none"
              ? was.title
              : item.title
            : item.title,
        threshold:
          item.kind === "use"
            ? was.threshold &&
              (was.threshold.share !== study.useThreshold.share || was.threshold.basis !== study.useThreshold.basis || Boolean(was.thresholdReason))
              ? was.threshold
              : (item.threshold ?? study.useThreshold)
            : item.threshold,
        thresholdReason: item.kind === "use" ? (was.thresholdReason ?? item.thresholdReason) : item.thresholdReason,
        cadence: item.kind === "use" ? (was.cadence ?? item.cadence) : item.cadence,
        joinsValueTotal: item.kind === "value" ? (was.joinsValueTotal ?? item.joinsValueTotal) : item.joinsValueTotal,
      }
    })
  }
  const live = new Set(next.nodes.map((item) => item.id))
  next.groups = (previous?.groups ?? []).map((group) => ({ ...group, childIds: group.childIds.filter((id) => live.has(id)) }))
  ensureDefaultGroups(next, previous ? new Set(previous.nodes.map((item) => item.id)) : undefined)
  if (study.showConditions === false) {
    next.groups = (next.groups ?? []).filter((group) => group.id !== "group-conditions")
  }
  const fresh = !previous || previous.nodes.length === 0
  if (fresh) tidyCanvasLayout(next)
  dropRemovedLinks(study, next)
  study.graph = next
}

/** A link removed inside an open group stays removed when the chain is rebuilt. */
export function rememberUnlink(study: Study, from: string, to: string): void {
  const rest = (study.unlinked ?? []).filter((pair) => pair.from !== from || pair.to !== to)
  study.unlinked = [...rest, { from, to }]
}

export function forgetUnlink(study: Study, from: string, to: string): void {
  const rest = (study.unlinked ?? []).filter((pair) => pair.from !== from || pair.to !== to)
  study.unlinked = rest.length > 0 ? rest : undefined
}

function dropRemovedLinks(study: Study, graph: StudyGraph): void {
  const live = new Set(graph.nodes.map((node) => node.id))
  const kept = (study.unlinked ?? []).filter((pair) => live.has(pair.from) && live.has(pair.to))
  study.unlinked = kept.length > 0 ? kept : undefined
  if (kept.length === 0) return
  const skip = new Set(kept.map((pair) => `${pair.from}>${pair.to}`))
  graph.edges = graph.edges.filter((edge) => !skip.has(`${edge.from}>${edge.to}`))
}

export function validateChain(
  graph: StudyGraph | null | undefined,
  privacyFloor = 5,
  designType: "comparison" | "staggered" | "before_after" = "comparison",
): string[] {
  if (!graph?.nodes) return ["Build the chain on the canvas."]
  const missing: string[] = []
  const uses = graph.nodes.filter((item) => item.kind === "use")
  if (uses.length === 0) missing.push("Add Use for each group that gets it first.")
  for (const use of uses) {
    if (!use.threshold) {
      missing.push(`Set a use target on ${use.title}.`)
    } else if (!use.threshold.confirmed) {
      missing.push(`Confirm the use target on ${use.title}.`)
    } else if (use.threshold.share <= 0 || use.threshold.share > 1) {
      missing.push(`The use target on ${use.title} has to be above 0% and no more than 100%.`)
    } else if (Math.abs(use.threshold.share - 0.5) > 0.2 && !use.thresholdReason?.trim()) {
      missing.push(`Give a one-line reason for the use target on ${use.title}.`)
    }
  }

  // Study-level confirmation still gates go-live when uses inherit study.useThreshold.
  const anyConfirmed = uses.some((use) => use.threshold?.confirmed) || graph.nodes.some((n) => n.kind === "use" && n.threshold?.confirmed)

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
    if (rate?.kind === "rate" && rateBlocksChain(rate)) {
      missing.push(`The rate on ${value.title} needs a source and an owner.`)
    }
  }

  if (!graph.nodes.some((item) => item.kind === "verdict")) {
    missing.push("Add a Decision at the end of the chain.")
  } else {
    const verdict = graph.nodes.find((item) => item.kind === "verdict")!
    const intoVerdict = graph.edges.some((edge) => edge.to === verdict.id && graph.nodes.find((item) => item.id === edge.from)?.kind === "value")
    if (!intoVerdict) missing.push("Link at least one Value to Decision.")
  }

  for (const group of graph.nodes.filter((item) => item.kind === "people" && item.worker !== "agent")) {
    if ((group.headcount ?? 0) < privacyFloor) {
      missing.push(`${group.title} has fewer than ${privacyFloor} people. Groups under ${privacyFloor} stay out of the chain.`)
    }
  }

  const treatment = graph.nodes.filter((item) => item.kind === "people" && (item.arm === "treatment" || item.worker === "agent"))
  if (treatment.length === 0) missing.push("Add at least one group that gets the tool first.")
  // An empty Waits group is a checklist warning, not a missing link.
  void designType

  for (const edge of graph.edges) {
    const from = graph.nodes.find((item) => item.id === edge.from)
    const to = graph.nodes.find((item) => item.id === edge.to)
    if (from?.kind === "experience" && to?.kind === "people" && to.worker === "agent") {
      missing.push("Experience is for people using the tool, not agents.")
    }
  }

  void anyConfirmed
  return missing
}

const DEFAULT_GROUPS: { id: string; title: string; kind: ChainNode["kind"]; x: number; y: number }[] = [
  { id: "group-gets-it-first", title: "Gets it first", kind: "people", x: LAYER_X.people, y: MAIN_TOP },
  { id: "group-waits", title: "Waits", kind: "people", x: LAYER_X.people, y: WAITS_TOP },
  { id: "group-use", title: "Use", kind: "use", x: LAYER_X.use, y: MAIN_TOP },
  { id: "group-outcomes", title: "Outcomes", kind: "outcome", x: LAYER_X.outcome, y: MAIN_TOP },
  { id: "group-value", title: "Value", kind: "value", x: LAYER_X.value, y: MAIN_TOP },
  { id: "group-conditions", title: "Conditions", kind: "condition", x: LAYER_X.condition, y: ABOVE_TOP },
]

const DEFAULT_IDS = new Set(DEFAULT_GROUPS.map((group) => group.id))

export function isBuiltinGroup(group: { id: string; builtin?: boolean }): boolean {
  return Boolean(group.builtin) || DEFAULT_IDS.has(group.id)
}

function slotFor(node: ChainNode): string | null {
  if (node.kind === "people" && node.arm === "control" && node.worker !== "agent") return "group-waits"
  if (node.kind === "people") return "group-gets-it-first"
  if (node.kind === "use") return "group-use"
  if (node.kind === "outcome") return "group-outcomes"
  if (node.kind === "value") return "group-value"
  if (node.kind === "condition") return "group-conditions"
  return null
}

/**
 * Every study opens with the same collapsed groups.
 * knownIds are blocks that already existed: a block the user dragged out of a group stays out.
 * A new block, or one that was already in a default group, is placed in its group.
 */
export function ensureDefaultGroups(graph: StudyGraph, knownIds?: Set<string>): void {
  const live = new Set(graph.nodes.map((node) => node.id))
  const groups = [...(graph.groups ?? [])]
  const previouslyBuiltin = new Set(groups.filter((group) => isBuiltinGroup(group)).flatMap((group) => group.childIds))
  for (const spec of DEFAULT_GROUPS) {
    if (groups.some((group) => group.id === spec.id)) continue
    groups.push({
      id: spec.id,
      title: spec.title,
      collapsed: true,
      x: spec.x,
      y: spec.y,
      width: CANVAS_W,
      height: CANVAS_MIN_H,
      childIds: [],
      kind: spec.kind,
      builtin: true,
    })
  }
  const claimed = new Set<string>()
  for (const group of groups) {
    if (isBuiltinGroup(group)) continue
    group.childIds = group.childIds.filter((id) => live.has(id))
    if (!group.kind) {
      const child = graph.nodes.find((node) => node.id === group.childIds[0])
      if (child) group.kind = child.kind
    }
    for (const id of group.childIds) claimed.add(id)
  }
  for (const spec of DEFAULT_GROUPS) {
    const group = groups.find((item) => item.id === spec.id)
    if (!group) continue
    group.builtin = true
    group.kind = spec.kind
    group.title = spec.title
    if (group.x == null || group.y == null) {
      group.x = spec.x
      group.y = spec.y
    }
    if (!group.width) group.width = group.collapsed ? CANVAS_W : FRAME_W
    if (!group.height) group.height = group.collapsed ? CANVAS_MIN_H : expandedGroupSize(group.childIds.length).height
    const kept = group.childIds.filter((id) => {
      if (!live.has(id) || claimed.has(id)) return false
      const node = graph.nodes.find((item) => item.id === id)
      return node ? slotFor(node) === spec.id : false
    })
    const extras: string[] = []
    for (const node of graph.nodes) {
      if (slotFor(node) !== spec.id || claimed.has(node.id) || kept.includes(node.id)) continue
      const known = knownIds?.has(node.id) ?? false
      if (known && !previouslyBuiltin.has(node.id)) continue
      extras.push(node.id)
      claimed.add(node.id)
    }
    group.childIds = [...kept, ...extras]
  }
  graph.groups = groups.filter((group) => isBuiltinGroup(group) || group.childIds.length > 0)
}

export function groupSummary(study: Study, group: { kind?: ChainNode["kind"]; childIds: string[] }): string {
  const nodes = group.childIds.flatMap((id) => {
    const node = study.graph.nodes.find((item) => item.id === id)
    return node ? [node] : []
  })
  const count = nodes.length
  if (group.kind === "people") {
    const people = nodes.filter((node) => node.worker !== "agent")
    if (people.length === 0) return "No teams yet. Add a team in Details."
    const head = people.reduce((sum, node) => sum + (node.headcount ?? 0), 0)
    return `${people.length} ${people.length === 1 ? "team" : "teams"}, ${head} people`
  }
  if (group.kind === "outcome") {
    if (count === 0) return "No outcomes yet. Add one in Details."
    const main = nodes.filter((node) => node.primary || node.metricId === study.primaryMetricId).length
    return `${count} ${count === 1 ? "outcome" : "outcomes"}, ${main} main`
  }
  if (group.kind === "use") {
    if (count === 0) return "No teams yet. Add a team in Details."
    return `${count} ${count === 1 ? "team" : "teams"}`
  }
  if (group.kind === "value") {
    if (count === 0) return "No values yet. Add an outcome in Details."
    return `${count} ${count === 1 ? "value" : "values"}`
  }
  if (group.kind === "condition") {
    if (count === 0) return "No checks yet. Turn Conditions on in study settings."
    return `${count} ${count === 1 ? "check" : "checks"}`
  }
  if (count === 0) return "Nothing in this group yet."
  return `${count} ${count === 1 ? "block" : "blocks"}`
}

function pairRule(from: ChainNode, to: ChainNode): boolean {
  if (from.kind === "people" && to.kind === "use") return Boolean(from.teamId && from.teamId === to.teamId)
  if (from.kind === "outcome" && to.kind === "value") return Boolean(from.metricId && from.metricId === to.metricId)
  if (from.kind === "people" && to.kind === "outcome") return from.arm === "control" && from.worker !== "agent"
  if (from.kind === "investment" && to.kind === "people") return to.arm === "treatment" || to.worker === "agent"
  if (from.kind === "use" && to.kind === "outcome") return true
  if (from.kind === "condition" && to.kind === "use") return true
  if (from.kind === "value" && to.kind === "verdict") return true
  if (from.kind === "experience" && to.kind === "people") return to.worker !== "agent"
  return false
}

function endsOf(graph: StudyGraph, id: string): ChainNode[] {
  const group = graph.groups?.find((item) => item.id === id)
  if (!group) {
    const node = graph.nodes.find((item) => item.id === id)
    return node ? [node] : []
  }
  return group.childIds.flatMap((childId) => {
    const node = graph.nodes.find((item) => item.id === childId)
    return node ? [node] : []
  })
}

/** Link two blocks, or two groups. A group link writes the per-member links the analysis already uses. */
export function linkEnds(graph: StudyGraph, fromId: string, toId: string): { ok: true } | { error: string } {
  const fromNodes = endsOf(graph, fromId)
  const toNodes = endsOf(graph, toId)
  if (fromNodes.length === 0 || toNodes.length === 0) return { error: "That link is missing one of its ends." }
  const special: [ChainNode, ChainNode][] = []
  for (const from of fromNodes) {
    for (const to of toNodes) {
      if (pairRule(from, to)) special.push([from, to])
    }
  }
  const pairs = special.length > 0 ? special : fromNodes.flatMap((from) => toNodes.map((to) => [from, to] as [ChainNode, ChainNode]))
  let made = 0
  let already = 0
  let lastError = "Those blocks do not connect."
  for (const [from, to] of pairs) {
    const result = link(graph, from.id, to.id)
    if ("error" in result) {
      if (result.error.includes("already on the chain")) already += 1
      else lastError = result.error
    } else made += 1
  }
  if (made > 0) return { ok: true }
  if (already > 0 && lastError === "Those blocks do not connect.") return { error: "That link is already on the chain." }
  return { error: lastError }
}

/** One line between two collapsed groups. Expanding a group shows the member links. */
export function groupEdges(graph: StudyGraph): { id: string; from: string; to: string; evidence?: ChainEdge["evidence"]; rationale?: string; underlying: string[] }[] {
  const owner = new Map<string, string>()
  for (const group of graph.groups ?? []) {
    if (!group.collapsed) continue
    for (const id of group.childIds) owner.set(id, group.id)
  }
  const loose: { id: string; from: string; to: string; evidence?: ChainEdge["evidence"]; rationale?: string; underlying: string[] }[] = []
  const bundled = new Map<string, { id: string; from: string; to: string; evidence?: ChainEdge["evidence"]; rationale?: string; underlying: string[] }>()
  for (const edge of canvasEdges(graph)) {
    const fromGroup = owner.get(edge.from)
    const toGroup = owner.get(edge.to)
    if (!fromGroup && !toGroup) {
      loose.push(edge)
      continue
    }
    const source = fromGroup ?? edge.from
    const target = toGroup ?? edge.to
    const key = `${source}->${target}`
    const existing = bundled.get(key)
    if (existing) {
      existing.underlying.push(...edge.underlying)
      continue
    }
    bundled.set(key, {
      id: `bundle-${source}-${target}`,
      from: source,
      to: target,
      evidence: edge.evidence,
      rationale: edge.rationale,
      underlying: [...edge.underlying],
    })
  }
  return [...loose, ...bundled.values()]
}

/** Nodes shown on the canvas (everything except deprecated comparison). */
export function canvasNodes(graph: StudyGraph): ChainNode[] {
  return graph.nodes.filter((node) => node.kind !== "comparison")
}

export function canvasEdges(graph: StudyGraph): { id: string; from: string; to: string; evidence?: ChainEdge["evidence"]; rationale?: string; underlying: string[] }[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  return graph.edges
    .filter((edge) => {
      const from = byId.get(edge.from)
      const to = byId.get(edge.to)
      return from && to && from.kind !== "comparison" && to.kind !== "comparison"
    })
    .map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      evidence: edge.evidence,
      rationale: edge.rationale,
      underlying: [edge.id],
    }))
}

/** @deprecated Face helpers kept for older checklist links during the vision pass. */
export type CanvasFace = "start" | "people" | "metrics" | "results"

export const CANVAS_FACES: { face: CanvasFace; label: string; hint: string }[] = [
  { face: "start", label: "Investment", hint: "Tool, cost, and how it rolls out" },
  { face: "people", label: "People", hint: "Groups and the use target" },
  { face: "metrics", label: "Outcomes", hint: "What number this rollout should move" },
  { face: "results", label: "Value", hint: "Value and the decision" },
]

export function faceOf(kind: ChainNode["kind"]): CanvasFace | null {
  if (kind === "investment") return "start"
  if (kind === "people" || kind === "use" || kind === "condition" || kind === "experience") return "people"
  if (kind === "outcome") return "metrics"
  if (kind === "value" || kind === "verdict") return "results"
  return null
}

export function faceLabel(face: CanvasFace): string {
  return CANVAS_FACES.find((item) => item.face === face)?.label ?? face
}

export function connectFaces(graph: StudyGraph, fromId: string, toId: string): { ok: true } | { error: string } {
  const connected = link(graph, fromId, toId)
  if ("error" in connected) return connected
  return { ok: true }
}
