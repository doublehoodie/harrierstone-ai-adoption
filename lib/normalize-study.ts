import { defaultThreshold, ensureDefaultGroups, isBuiltinGroup, refreshGraph } from "./chain"
import { ensureTeamRoles } from "./org"
import type { Study } from "./types"

const LEGACY_USE_PREFIX = "Use · "

/** The company is the account's. A value stored on an older study is ignored. */
export function normalizeStudy(study: Study, company: string): Study {
  study.company = company
  if (!study.useThreshold) {
    study.useThreshold = defaultThreshold(study.investmentKind)
    if (study.design.locked) study.useThreshold.confirmed = true
  }
  if (!Number.isFinite(study.design.plannedBaselineWeeks) || study.design.plannedBaselineWeeks < 2) {
    study.design.plannedBaselineWeeks = 4
  }
  if (study.design.baselineMode !== "past" && study.design.baselineMode !== "forward") {
    study.design.baselineMode = "past"
  }
  if (study.question === undefined) study.question = null
  if (!study.graph?.nodes) refreshGraph(study)
  else {
    const builtins = (study.graph.groups ?? []).some((group) => isBuiltinGroup(group))
    ensureDefaultGroups(study.graph, builtins ? new Set(study.graph.nodes.map((node) => node.id)) : undefined)
  }
  for (const team of study.teams) ensureTeamRoles(team)
  for (const node of study.graph.nodes) {
    if (node.kind === "use" && node.title.startsWith(LEGACY_USE_PREFIX)) node.title = node.title.slice(LEGACY_USE_PREFIX.length)
  }
  return study
}
