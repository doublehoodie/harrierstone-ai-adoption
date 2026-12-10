import { refreshGraph } from "./chain"
import { primaryRoleId, teamSlots } from "./org"
import type { CanvasGroup, ChainNode, Study, TeamRoleShare } from "./types"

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

const NODE_WIDTH = 268
const NODE_HEIGHT = 92

export function groupBounds(nodes: ChainNode[], ids: string[]): { x: number; y: number; width: number; height: number } | null {
  const picked = nodes.filter((node) => ids.includes(node.id))
  if (picked.length < 2) return null
  const padX = 24
  const padTop = 42
  const padBottom = 20
  const minX = Math.min(...picked.map((node) => node.x ?? 0)) - padX
  const minY = Math.min(...picked.map((node) => node.y ?? 0)) - padTop
  const maxX = Math.max(...picked.map((node) => (node.x ?? 0) + NODE_WIDTH)) + padX
  const maxY = Math.max(...picked.map((node) => (node.y ?? 0) + NODE_HEIGHT)) + padBottom
  return { x: minX, y: minY, width: Math.max(220, maxX - minX), height: Math.max(120, maxY - minY) }
}

/** Wrap nodes in a visual container. Edges are left alone. */
export function addGroup(groups: CanvasGroup[] | undefined, nodes: ChainNode[], ids: string[], title: string): CanvasGroup[] | { error: string } {
  const childIds = nodes.filter((node) => ids.includes(node.id)).map((node) => node.id)
  if (childIds.length < 2) return { error: "Select at least two nodes to group." }
  const bounds = groupBounds(nodes, childIds)
  if (!bounds) return { error: "Select at least two nodes to group." }
  const next = (groups ?? []).map((group) => ({ ...group, childIds: group.childIds.filter((id) => !childIds.includes(id)) })).filter((group) => group.childIds.length > 0)
  next.push({
    id: `group-${crypto.randomUUID().slice(0, 8)}`,
    title: title.trim() || "Group",
    collapsed: false,
    ...bounds,
    childIds,
  })
  return next
}

export function removeGroup(groups: CanvasGroup[] | undefined, groupId: string): CanvasGroup[] {
  return (groups ?? []).filter((group) => group.id !== groupId)
}

export function alignNodes(nodes: ChainNode[], ids: string[], mode: "left" | "top" | "distribute"): ChainNode[] {
  const picked = nodes.filter((node) => ids.includes(node.id) && node.x != null && node.y != null)
  if (picked.length < 2) return nodes
  if (mode === "left") {
    const x = Math.min(...picked.map((node) => node.x ?? 0))
    return nodes.map((node) => (ids.includes(node.id) ? { ...node, x } : node))
  }
  if (mode === "top") {
    const y = Math.min(...picked.map((node) => node.y ?? 0))
    return nodes.map((node) => (ids.includes(node.id) ? { ...node, y } : node))
  }
  const sorted = [...picked].sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
  const first = sorted[0].x ?? 0
  const last = sorted[sorted.length - 1].x ?? first
  const step = sorted.length === 1 ? 0 : (last - first) / (sorted.length - 1)
  const place = new Map(sorted.map((node, index) => [node.id, first + step * index]))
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
    return { ok: false, error: "Duplicate a people group or an outcome. Investment and Verdict stay one each." }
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

function recountRoles(study: Study): void {
  for (const role of study.roles) {
    role.headcount = study.teams.reduce(
      (sum, team) => sum + teamSlots(team).filter((slot) => slot.roleId === role.id).reduce((part, slot) => part + slot.headcount, 0),
      0,
    )
  }
}
