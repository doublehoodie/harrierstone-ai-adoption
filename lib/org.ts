import { refreshGraph } from "./chain"
import { AUTO_MAP_THRESHOLD, mapTitle } from "./ontology"
import { slug } from "./study"
import type { Origin, Role, Study, Team, TeamRoleShare } from "./types"

export interface OrgInput {
  title: string
  team: string
  headcount: number
}

export function teamSlots(team: Pick<Team, "roles" | "roleId" | "headcount">): TeamRoleShare[] {
  if (team.roles && team.roles.length > 0) return team.roles
  if (team.roleId) return [{ roleId: team.roleId, headcount: team.headcount }]
  return []
}

export function primaryRoleId(slots: TeamRoleShare[]): string {
  return [...slots].sort((a, b) => b.headcount - a.headcount)[0]?.roleId ?? ""
}

/** Older studies stored one roleId. Turn that into the group's title list. */
export function ensureTeamRoles(team: Team): void {
  if (!team.roles?.length && team.roleId) team.roles = [{ roleId: team.roleId, headcount: team.headcount }]
  if (team.roles?.length) team.roleId = primaryRoleId(team.roles)
}

export function installOrg(study: Study, rows: OrgInput[], origin: Origin): void {
  const roles = new Map<string, Role>()
  const teams = new Map<string, Team>()
  for (const row of rows) {
    const roleId = `role-${slug(row.title)}`
    let role = roles.get(roleId)
    if (!role) {
      role = roleFromTitle(roleId, row.title)
      roles.set(roleId, role)
    }
    role.headcount += row.headcount
    const teamId = `team-${slug(row.team)}`
    let team = teams.get(teamId)
    if (!team) {
      team = { id: teamId, name: row.team, roleId, roles: [], headcount: 0, arm: "unassigned" }
      teams.set(teamId, team)
    }
    const slots = team.roles ?? []
    const slot = slots.find((item) => item.roleId === roleId)
    if (slot) slot.headcount += row.headcount
    else slots.push({ roleId, headcount: row.headcount })
    team.roles = slots
    team.headcount += row.headcount
    team.roleId = primaryRoleId(slots)
  }
  study.roles = [...roles.values()]
  study.teams = [...teams.values()]
  study.origin.org = origin
  study.outcomes = []
  study.usage = []
  study.agents = []
  study.bands = []
  study.design.locked = false
  study.design.lockedAt = null
  refreshGraph(study)
}

export function roleFromTitle(id: string, title: string): Role {
  const mapped = mapTitle(title)
  return {
    id,
    title,
    headcount: 0,
    onetCode: mapped?.code ?? null,
    onetTitle: mapped?.title ?? null,
    confidence: mapped?.confidence ?? 0,
    tasks: mapped?.tasks ?? [],
    reviewed: false,
    autoMapped: (mapped?.confidence ?? 0) >= AUTO_MAP_THRESHOLD,
    overridden: false,
    mapSource: mapped?.source ?? null,
  }
}

/** Occupations on the rollout and the hold-back. Similar when most of the occupations appear on both sides. */
export function roleBalance(study: Study): { similar: boolean; occupations: string[] } | null {
  const treatment = study.teams.filter((team) => team.arm === "treatment")
  const control = study.teams.filter((team) => team.arm === "control")
  if (treatment.length === 0 || control.length === 0) return null
  const names = (teams: Team[]) => {
    const found = new Set<string>()
    for (const team of teams) {
      for (const slot of teamSlots(team)) {
        const role = study.roles.find((item) => item.id === slot.roleId)
        if (!role || slot.headcount <= 0) continue
        found.add(role.onetTitle || role.title)
      }
    }
    return found
  }
  const first = names(treatment)
  const wait = names(control)
  const shared = [...first].filter((name) => wait.has(name))
  const occupations = [...new Set([...first, ...wait])].sort((a, b) => a.localeCompare(b))
  const union = occupations.length
  const similar = union > 0 && shared.length / union > 0.5
  return { similar, occupations }
}

export function addExtraRole(study: Study, title: string, headcount: number): void {
  const id = `role-${slug(title)}`
  const existing = study.roles.find((role) => role.id === id)
  if (existing) {
    existing.headcount += headcount
    return
  }
  const role = roleFromTitle(id, title)
  role.headcount = headcount
  study.roles.push(role)
}
