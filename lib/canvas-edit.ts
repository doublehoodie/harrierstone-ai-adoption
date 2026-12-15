import { CANVAS_MIN_H, CANVAS_W, placeWaitsUnderFirst, refreshGraph, stackGroupMembers } from "./chain"
import { markAddedOutcome } from "./lifecycle"
import { primaryRoleId, roleFromTitle, teamSlots } from "./org"
import { slug } from "./study"
import { templateMetric, toMetric } from "./templates"
import type { CanvasGroup, ChainNode, Direction, Metric, Study, TeamRoleShare } from "./types"

export interface CanvasSnapshot {
  teams: Study["teams"]
  roles: Study["roles"]
  metrics: Study["metrics"]
  primaryMetricId: string | null
  investmentKind: Study["investmentKind"]
  useThreshold: Study["useThreshold"]
  graph: Study["graph"]
}

export function takeSnapshot(study: Study): CanvasSnapshot {
  return JSON.parse(JSON.stringify({
    teams: study.teams,
    roles: study.roles,
    metrics: study.metrics,
    primaryMetricId: study.primaryMetricId,
    investmentKind: study.investmentKind,
    useThreshold: study.useThreshold,
    graph: study.graph,
  }))
}

const NODE_WIDTH = CANVAS_W
const NODE_HEIGHT = CANVAS_MIN_H

export function groupBounds(nodes: ChainNode[], ids: string[]): { x: number; y: number; width: number; height: number } | null {
  const picked = nodes.filter((node) => ids.includes(node.id))
  if (picked.length < 2) return null
  const padX = 12
  const padTop = 40
  const padBottom = 12
  const minX = Math.min(...picked.map((node) => node.x ?? 0)) - padX
  const minY = Math.min(...picked.map((node) => node.y ?? 0)) - padTop
  const maxX = Math.max(...picked.map((node) => (node.x ?? 0) + NODE_WIDTH)) + padX
  const maxY = Math.max(...picked.map((node) => (node.y ?? 0) + NODE_HEIGHT)) + padBottom
  return { x: minX, y: minY, width: Math.max(CANVAS_W, maxX - minX), height: Math.max(CANVAS_MIN_H, maxY - minY) }
}

/** Wrap nodes of one kind in a visual container. Edges are left alone. */
export function addGroup(groups: CanvasGroup[] | undefined, nodes: ChainNode[], ids: string[], title: string): CanvasGroup[] | { error: string } {
  const picked = nodes.filter((node) => ids.includes(node.id))
  if (picked.length < 2) return { error: "Select at least two nodes to group." }
  const kind = picked[0].kind
  if (picked.some((node) => node.kind !== kind)) return { error: "Groups hold one kind of block." }
  const childIds = picked.map((node) => node.id)
  const bounds = groupBounds(nodes, childIds)
  if (!bounds) return { error: "Select at least two nodes to group." }
  const next = (groups ?? []).map((group) => ({ ...group, childIds: group.childIds.filter((id) => !childIds.includes(id)) })).filter((group) => group.builtin || group.childIds.length > 0)
  next.push({
    id: `group-${crypto.randomUUID().slice(0, 8)}`,
    title: title.trim() || "Group",
    collapsed: true,
    ...bounds,
    childIds,
    kind,
    builtin: false,
  })
  return next
}

export function removeGroup(groups: CanvasGroup[] | undefined, groupId: string): CanvasGroup[] | { error: string } {
  const group = (groups ?? []).find((item) => item.id === groupId)
  if (!group) return groups ?? []
  if (group.builtin) return { error: "Ungroup is for groups you made." }
  return (groups ?? []).filter((item) => item.id !== groupId)
}

/** Move the second half of a group into a new group. */
export function splitGroup(groups: CanvasGroup[] | undefined, groupId: string): CanvasGroup[] | { error: string } {
  const next = (groups ?? []).map((group) => ({ ...group, childIds: [...group.childIds] }))
  const group = next.find((item) => item.id === groupId)
  if (!group) return { error: "Select a group to split." }
  if (group.childIds.length < 2) return { error: "A group needs at least two blocks to split." }
  const mid = Math.ceil(group.childIds.length / 2)
  const moved = group.childIds.slice(mid)
  group.childIds = group.childIds.slice(0, mid)
  if (group.kind === "people") group.title = "Wave 1"
  next.push({
    id: `group-${crypto.randomUUID().slice(0, 8)}`,
    title: group.kind === "people" ? "Wave 2" : `${group.title} 2`,
    collapsed: true,
    x: group.x + 28,
    y: group.y + 120,
    width: 240,
    height: 88,
    childIds: moved,
    kind: group.kind,
    builtin: false,
  })
  return next
}

export function placeInGroup(study: Study, nodeId: string, x: number, y: number, groupId: string | null): { ok: true } | { error: string } {
  if (!study.graph) return { error: "That node is not on the canvas." }
  const node = study.graph.nodes.find((item) => item.id === nodeId)
  if (!node) return { error: "That node is not on the canvas." }
  const groups = study.graph.groups ?? []
  if (groupId) {
    const group = groups.find((item) => item.id === groupId)
    if (!group) return { error: "That group is gone." }
    if (group.kind && group.kind !== node.kind) return { error: "Groups hold one kind of block." }
  }
  node.x = x
  node.y = y
  for (const group of groups) group.childIds = group.childIds.filter((id) => id !== nodeId)
  if (groupId) {
    const group = groups.find((item) => item.id === groupId)
    if (group) {
      group.kind = node.kind
      group.childIds.push(nodeId)
    }
  }
  study.graph.groups = groups.filter((group) => group.builtin || group.childIds.length > 0)
  return { ok: true }
}

/** Stack members inside the group when it opens, so the collapsed card expands in place. */
export function openGroup(graph: Study["graph"], groupId: string, collapsed: boolean): void {
  const group = graph.groups?.find((item) => item.id === groupId)
  if (!group) return
  group.collapsed = collapsed
  if (collapsed) {
    group.width = CANVAS_W
    group.height = CANVAS_MIN_H
  } else {
    stackGroupMembers(graph, groupId)
  }
  placeWaitsUnderFirst(graph)
}

/** A copy of the graph with groups opened or closed for viewing only. The saved graph is not changed. */
export function viewGroups(graph: Study["graph"], open: Record<string, boolean>): Study["graph"] {
  const changes = (graph.groups ?? []).filter((group) => group.id in open && open[group.id] === group.collapsed)
  if (changes.length === 0) return graph
  const copy = structuredClone(graph)
  for (const group of changes) openGroup(copy, group.id, !open[group.id])
  return copy
}

export function alignNodes(nodes: ChainNode[], ids: string[], mode: "left" | "top" | "distribute"): ChainNode[] {
  const picked = nodes.filter((node) => ids.includes(node.id) && node.x != null && node.y != null)
  if (picked.length < 2) return nodes
  const gap = 48
  if (mode === "left") {
    const x = Math.min(...picked.map((node) => node.x ?? 0))
    const sorted = [...picked].sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    let nextY = sorted[0].y ?? 0
    const place = new Map<string, number>()
    for (const node of sorted) {
      const y = Math.max(node.y ?? 0, nextY)
      place.set(node.id, y)
      nextY = y + CANVAS_MIN_H + gap
    }
    return nodes.map((node) => (place.has(node.id) ? { ...node, x, y: place.get(node.id) } : node))
  }
  if (mode === "top") {
    const y = Math.min(...picked.map((node) => node.y ?? 0))
    const sorted = [...picked].sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || (a.y ?? 0) - (b.y ?? 0))
    let nextX = sorted[0].x ?? 0
    const place = new Map<string, number>()
    for (const node of sorted) {
      const x = Math.max(node.x ?? 0, nextX)
      place.set(node.id, x)
      nextX = x + CANVAS_W + gap
    }
    return nodes.map((node) => (place.has(node.id) ? { ...node, x: place.get(node.id), y } : node))
  }
  const sorted = [...picked].sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
  let nextX = sorted[0].x ?? 0
  const place = new Map<string, number>()
  for (const node of sorted) {
    const x = Math.max(node.x ?? 0, nextX)
    place.set(node.id, x)
    nextX = x + CANVAS_W + gap
  }
  return nodes.map((node) => (place.has(node.id) ? { ...node, x: place.get(node.id) } : node))
}

export function splitPeople(study: Study, nodeId: string, parts: { name: string; headcount: number }[]): { ok: true } | { error: string } {
  if (!study.graph) refreshGraph(study)
  const node = study.graph.nodes.find((item) => item.id === nodeId && item.kind === "people" && item.teamId)
  const team = study.teams.find((item) => item.id === node?.teamId)
  if (!node || !team) return { error: "Split a people group." }
  if (parts.length < 2) return { error: "Split into at least two groups." }
  const cleaned = parts.map((part) => ({ name: part.name.trim(), headcount: Math.round(part.headcount) }))
  if (cleaned.some((part) => part.name.length < 2)) return { error: "Name each group." }
  if (cleaned.some((part) => !Number.isFinite(part.headcount) || part.headcount < study.privacyFloor)) {
    return { error: `Each group needs at least ${study.privacyFloor} people.` }
  }
  const sum = cleaned.reduce((total, part) => total + part.headcount, 0)
  if (sum !== team.headcount) return { error: `Headcounts add up to ${sum}. They need to add up to ${team.headcount}.` }
  const origin = { x: node.x ?? 0, y: node.y ?? 0 }
  const slots = teamSlots(team)
  team.name = cleaned[0].name
  team.headcount = cleaned[0].headcount
  team.roles = scaleSlots(slots, cleaned[0].headcount)
  team.roleId = primaryRoleId(team.roles)
  const created: string[] = []
  for (const part of cleaned.slice(1)) {
    const id = `team-${crypto.randomUUID().slice(0, 8)}`
    const roles = scaleSlots(slots, part.headcount)
    study.teams.push({ id, name: part.name, roleId: primaryRoleId(roles), roles, headcount: part.headcount, arm: team.arm })
    created.push(id)
  }
  recountRoles(study)
  refreshGraph(study)
  created.forEach((id, index) => {
    const placed = study.graph.nodes.find((item) => item.teamId === id && item.kind === "people")
    if (placed) {
      placed.x = origin.x
      placed.y = origin.y + (index + 1) * 150
    }
  })
  return { ok: true }
}

export function mergePeople(study: Study, nodeIds: string[]): { ok: true } | { error: string } {
  if (!study.graph) refreshGraph(study)
  const nodes = nodeIds.map((id) => study.graph.nodes.find((item) => item.id === id)).filter((item) => item?.kind === "people" && item.teamId)
  const teams = nodes.map((item) => study.teams.find((team) => team.id === item?.teamId)).filter((team): team is Study["teams"][number] => Boolean(team))
  if (teams.length < 2) return { error: "Select at least two people groups to merge." }
  const arm = teams[0].arm
  const signature = roleSignature(teams[0])
  if (teams.some((team) => team.arm !== arm || roleSignature(team) !== signature)) {
    return { error: "Merge groups that share an arm and a role." }
  }
  const combined = new Map<string, number>()
  for (const team of teams) {
    for (const slot of teamSlots(team)) combined.set(slot.roleId, (combined.get(slot.roleId) ?? 0) + slot.headcount)
  }
  const roles = [...combined.entries()].map(([roleId, headcount]) => ({ roleId, headcount }))
  teams[0].roles = roles
  teams[0].roleId = primaryRoleId(roles)
  teams[0].headcount = teams.reduce((total, team) => total + team.headcount, 0)
  const drop = new Set(teams.slice(1).map((team) => team.id))
  study.teams = study.teams.filter((team) => !drop.has(team.id))
  recountRoles(study)
  refreshGraph(study)
  return { ok: true }
}

export function duplicateSelection(study: Study, nodeIds: string[]): { ok: true } | { ok: false; error: string } {
  if (!study.graph) refreshGraph(study)
  const selected = study.graph.nodes.filter((node) => nodeIds.includes(node.id))
  const teamIds = new Set<string>()
  const metricIds = new Set<string>()
  for (const node of selected) {
    if (node.kind === "people" && node.teamId) teamIds.add(node.teamId)
    if (node.kind === "use" && node.teamId) teamIds.add(node.teamId)
    if ((node.kind === "outcome" || node.kind === "value") && node.metricId) metricIds.add(node.metricId)
  }
  if (teamIds.size === 0 && metricIds.size === 0) {
    return { ok: false, error: "Duplicate a people group or an outcome. Investment and Decision stay one each." }
  }
  for (const teamId of teamIds) {
    const team = study.teams.find((item) => item.id === teamId)
    if (!team) continue
    const id = `team-${crypto.randomUUID().slice(0, 8)}`
    const roles = teamSlots(team).map((slot) => ({ ...slot }))
    study.teams.push({ id, name: `Copy of ${team.name}`, roleId: primaryRoleId(roles), roles, headcount: team.headcount, arm: team.arm })
    recountRoles(study)
  }
  for (const metricId of metricIds) {
    const metric = study.metrics.find((item) => item.id === metricId)
    if (!metric) continue
    const id = `custom-${crypto.randomUUID().slice(0, 8)}`
    study.metrics.push({ ...metric, id, name: `Copy of ${metric.name}`, custom: true })
  }
  refreshGraph(study)
  return { ok: true }
}

function roleSignature(team: Study["teams"][number]): string {
  return teamSlots(team)
    .map((slot) => slot.roleId)
    .sort()
    .join("|")
}

function scaleSlots(slots: TeamRoleShare[], next: number): TeamRoleShare[] {
  const total = slots.reduce((sum, slot) => sum + slot.headcount, 0)
  if (slots.length === 0 || total <= 0) return slots
  const raw = slots.map((slot) => (slot.headcount / total) * next)
  const floors = raw.map((value) => Math.floor(value))
  let left = next - floors.reduce((sum, value) => sum + value, 0)
  const order = raw.map((value, index) => ({ index, frac: value - floors[index] })).sort((a, b) => b.frac - a.frac)
  for (const item of order) {
    if (left <= 0) break
    floors[item.index] += 1
    left -= 1
  }
  return slots.map((slot, index) => ({ roleId: slot.roleId, headcount: floors[index] })).filter((slot) => slot.headcount > 0)
}

/** One title per line. A comma and a count sets that title's headcount. With no counts, the team headcount is split evenly. */
export function titleSlots(text: string, headcount: number): { title: string; headcount: number }[] | { error: string } {
  const lines = text.split(/\n/).map((line) => line.trim()).filter(Boolean)
  if (lines.length === 0) return []
  const parsed = lines.map((line) => {
    const match = /^(.*?),\s*(\d+)$/.exec(line)
    if (!match) return { title: line, headcount: null as number | null }
    return { title: match[1].trim(), headcount: Number(match[2]) }
  })
  const counted = parsed.filter((item) => item.headcount != null)
  if (counted.length === 0) {
    const base = Math.floor(headcount / parsed.length)
    let extra = headcount - base * parsed.length
    if (base < 1) return { error: "Not enough people for each title." }
    return parsed.map((item) => {
      const count = base + (extra > 0 ? 1 : 0)
      if (extra > 0) extra -= 1
      return { title: item.title, headcount: count }
    })
  }
  if (counted.length !== parsed.length) return { error: "Give each title a headcount, or leave every count off." }
  return parsed.map((item) => ({ title: item.title, headcount: item.headcount as number }))
}

export function addNamedTeam(
  study: Study,
  input: { name: string; headcount: number; arm: "treatment" | "control"; titles: { title: string; headcount: number }[] },
): { ok: true; nodeId: string } | { error: string } {
  const name = input.name.trim()
  if (name.length < 2) return { error: "Name the team." }
  const headcount = Math.round(input.headcount)
  if (!Number.isFinite(headcount) || headcount < study.privacyFloor) {
    return { error: `A team needs at least ${study.privacyFloor} people.` }
  }
  const titles = input.titles.length > 0 ? input.titles : [{ title: name, headcount }]
  const cleaned = titles.map((slot) => ({ title: slot.title.trim(), headcount: Math.round(slot.headcount) }))
  if (cleaned.some((slot) => slot.title.length < 2)) return { error: "Name each title." }
  if (cleaned.some((slot) => !Number.isFinite(slot.headcount) || slot.headcount < 1)) return { error: "Each title needs at least one person." }
  const sum = cleaned.reduce((total, slot) => total + slot.headcount, 0)
  if (sum !== headcount) return { error: `Titles add up to ${sum}. They need to add up to ${headcount}.` }
  const slots = cleaned.map((slot) => {
    const roleId = `role-${slug(slot.title)}-${crypto.randomUUID().slice(0, 4)}`
    const role = roleFromTitle(roleId, slot.title)
    role.headcount = slot.headcount
    study.roles.push(role)
    return { roleId, headcount: slot.headcount }
  })
  const teamId = `team-${slug(name)}-${crypto.randomUUID().slice(0, 4)}`
  study.teams.push({
    id: teamId,
    name,
    roleId: primaryRoleId(slots),
    roles: slots,
    headcount,
    arm: input.arm,
  })
  recountRoles(study)
  refreshGraph(study)
  const node = study.graph.nodes.find((item) => item.teamId === teamId)
  if (!node) return { error: "That team could not be added." }
  return { ok: true, nodeId: node.id }
}

export function addOutcomeChoice(
  study: Study,
  choice: { metricId: string } | { name: string; unit: string; direction: Direction },
): { ok: true; nodeId: string } | { error: string } {
  let metric: Metric
  if ("metricId" in choice) {
    const found = templateMetric(choice.metricId)
    if (!found) return { error: "That metric is not in this function." }
    if (study.metrics.some((item) => item.id === found.id)) return { error: "That outcome is already on the canvas." }
    metric = toMetric(found)
  } else {
    const name = choice.name.trim()
    const unit = choice.unit.trim()
    if (name.length < 2) return { error: "Name the outcome." }
    if (!unit) return { error: "Name the unit." }
    if (choice.direction !== "higher_better" && choice.direction !== "lower_better") return { error: "Choose whether higher or lower is better." }
    metric = {
      id: `custom-${crypto.randomUUID().slice(0, 8)}`,
      name,
      description: name,
      unit,
      direction: choice.direction,
      sourceHint: "Custom",
      custom: true,
      perPerson: false,
      costDenominator: false,
      costUnit: unit,
    }
  }
  if (study.metricsLocked) markAddedOutcome(metric, study)
  else study.primaryMetricId ??= metric.id
  study.metrics.push(metric)
  refreshGraph(study)
  const node = study.graph.nodes.find((item) => item.kind === "outcome" && item.metricId === metric.id)
  if (!node) return { error: "That outcome could not be added." }
  return { ok: true, nodeId: node.id }
}

export function addAgentNode(study: Study): { ok: true; nodeId: string } | { error: string } {
  if (study.investmentKind !== "agent") return { error: "Add an agent on an agent study." }
  if (study.graph?.nodes.some((node) => node.worker === "agent")) return { error: "The agent is already on the canvas." }
  study.agentOnTeams = false
  refreshGraph(study)
  const node = study.graph.nodes.find((item) => item.id === "use-people-agent")
  if (!node) return { error: "That agent could not be added." }
  return { ok: true, nodeId: node.id }
}

/** Same arm rules as the inspector. Use is created or removed with the arm. */
export function moveTeamToArm(study: Study, nodeId: string, arm: "treatment" | "control"): { ok: true } | { error: string } {
  if (!study.graph) refreshGraph(study)
  const node = study.graph.nodes.find((item) => item.id === nodeId)
  if (!node || node.kind !== "people" || !node.teamId) return { error: "Drag a team." }
  if (node.worker === "agent") return { error: "An agent stays with the groups that get it first." }
  const team = study.teams.find((item) => item.id === node.teamId)
  if (!team) return { error: "Unknown team." }
  if (team.headcount < study.privacyFloor) {
    return { error: `${team.name} is under ${study.privacyFloor}. Groups under ${study.privacyFloor} stay out of the results.` }
  }
  if (team.arm === arm) return { ok: true }
  team.arm = arm
  refreshGraph(study)
  return { ok: true }
}

export function setOptionalBlock(study: Study, which: "experience" | "conditions", on: boolean): void {
  if (which === "experience") study.showExperience = on
  else study.showConditions = on
  refreshGraph(study)
}

function recountRoles(study: Study): void {
  for (const role of study.roles) {
    role.headcount = study.teams.reduce(
      (sum, team) => sum + teamSlots(team).filter((slot) => slot.roleId === role.id).reduce((part, slot) => part + slot.headcount, 0),
      0,
    )
  }
}
