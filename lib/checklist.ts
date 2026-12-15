import { validateChain } from "./chain"
import { shortDate } from "./dates"
import { nodeHasSource } from "./node-source"
import {
  baselineGap,
  baselineReady,
  shortBaselineFlag,
  weekCounts,
} from "./progress"
import type { CanvasFace } from "./chain"
import type { Study } from "./types"

export type ChecklistKind = "required" | "recommended"

export interface ChecklistItem {
  id: string
  kind: ChecklistKind
  label: string
  detail: string
  done: boolean
  /** Canvas face to open when the item is clicked. */
  face: CanvasFace
  /** When set, clicking the item selects this node. */
  nodeId?: string
}

function primaryName(study: Study): string | null {
  return study.metrics.find((metric) => metric.id === study.primaryMetricId)?.name ?? null
}

export function studyChecklist(study: Study): ChecklistItem[] {
  const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
  const weeks = weekCounts(study)
  const treatment = study.teams.filter((team) => team.arm === "treatment").reduce((sum, team) => sum + team.headcount, 0)
  const control = study.teams.filter((team) => team.arm === "control").reduce((sum, team) => sum + team.headcount, 0)
  const factIds = ["access", "training", "policy"]
  const rolloutTeams = study.teams.filter((team) => team.arm === "treatment" && team.headcount >= study.privacyFloor)
  const conditionsSet =
    rolloutTeams.length > 0 &&
    factIds.every((id) => {
      const node = study.graph?.nodes.find((item) => item.kind === "condition" && item.conditionId === id)
      return rolloutTeams.every((team) => {
        const mark = node?.marks?.find((item) => item.teamId === team.id)
        return mark?.met === true || mark?.met === false
      })
    })
  const shortFlag = shortBaselineFlag(study)
  const uses = study.graph?.nodes.filter((node) => node.kind === "use") ?? []
  const useConfirmed = uses.length > 0 && uses.every((node) => node.threshold?.confirmed)
  const unsourced = (study.graph?.nodes ?? []).filter((node) => (node.kind === "use" || node.kind === "outcome") && !nodeHasSource(study, node))

  return [
    {
      id: "start",
      kind: "required",
      label: "Name the investment",
      detail: !study.tool
        ? "No tool or date yet. Add both on Investment."
        : study.design.rolloutDate
          ? `${study.tool} rolls out ${shortDate(study.design.rolloutDate)}`
          : "No go-live date yet. Add it on Investment.",
      done: Boolean(study.tool && study.design.rolloutDate),
      face: "start",
    },
    {
      id: "people",
      kind: "required",
      label: "Add the people groups",
      detail:
        study.teams.length === 0
          ? "No teams yet. Add a team on the canvas."
          : treatment >= study.privacyFloor
            ? `${study.teams.length} teams`
            : `Gets it first is under ${study.privacyFloor} people`,
      done: study.teams.length > 0 && treatment >= study.privacyFloor,
      face: "people",
    },
    {
      id: "use",
      kind: "required",
      label: "Confirm the use target",
      detail: useConfirmed
        ? uses.map((node) => `${node.title} ${Math.round((node.threshold?.share ?? study.useThreshold.share) * 100)}%`).join(", ")
        : "Not confirmed yet. Confirm the use target before go-live.",
      done: useConfirmed,
      face: "people",
      nodeId: uses.find((node) => !node.threshold?.confirmed)?.id,
    },
    {
      id: "bar",
      kind: "required",
      label: "Confirm the bar",
      detail: study.design.barConfirmed
        ? `Smallest change worth paying for: ${Math.round(study.design.practicalEffectPct * 100)}%`
        : "Not confirmed yet. Confirm the bar before go-live.",
      done: Boolean(study.design.barConfirmed),
      face: "start",
      nodeId: study.graph?.nodes.find((node) => node.kind === "investment")?.id,
    },
    {
      id: "cost",
      kind: "required",
      label: "Confirm the cost comparison",
      detail: study.design.costComparisonConfirmed ? "Licenses, usage, and training are set" : "Not confirmed yet. Confirm the cost comparison on Investment.",
      done: Boolean(study.design.costComparisonConfirmed),
      face: "start",
      nodeId: study.graph?.nodes.find((node) => node.kind === "investment")?.id,
    },
    {
      id: "metrics",
      kind: "required",
      label: "Choose the primary metric",
      detail: primaryName(study) ?? "No primary metric yet. Set it before go-live.",
      done: Boolean(study.primaryMetricId && study.metrics.some((metric) => metric.id === study.primaryMetricId)),
      face: "metrics",
    },
    {
      id: "baseline",
      kind: "required",
      label: "Finish the baseline",
      detail: baselineReady(study)
        ? `${weeks.pre} weeks recorded before go-live`
        : (baselineGap(study) ?? "Baseline is not finished yet. Add weeks before go-live."),
      done: baselineReady(study),
      face: "metrics",
    },
    {
      id: "comparison",
      kind: "recommended",
      label: "Set who waits",
      detail:
        control === 0
          ? "Everyone at once"
          : control >= study.privacyFloor
            ? "Waits is linked"
            : `Waits is under ${study.privacyFloor} people`,
      done: study.design.type === "before_after" || control >= study.privacyFloor,
      face: "start",
    },
    {
      id: "chain",
      kind: "required",
      label: "Link Investment, People, Use, Outcomes, Value, and Decision",
      detail: missing.length === 0 ? "Complete" : missing[0],
      done: missing.length === 0,
      face: "start",
    },
    ...unsourced.map((node) => ({
      id: `source-${node.id}`,
      kind: "required" as const,
      label: `Connect a source for ${node.title}`,
      detail: "No source",
      done: false,
      face: (node.kind === "outcome" ? "metrics" : "people") as CanvasFace,
      nodeId: node.id,
    })),
    {
      id: "short_baseline",
      kind: "recommended",
      label: "Prefer four baseline weeks",
      detail: shortFlag ?? "4 or more weeks",
      done: !shortFlag,
      face: "metrics",
    },
    {
      id: "conditions",
      kind: "recommended",
      label: "Mark conditions",
      detail: study.showConditions === false ? "Off" : conditionsSet ? "Marked" : "Not marked",
      done: study.showConditions === false || conditionsSet,
      face: "people",
    },
    {
      id: "notice",
      kind: "recommended",
      label: "Plan the employee notice",
      detail: study.noticePlanned ? "Planned" : "Not planned",
      done: study.noticePlanned,
      face: "metrics",
    },
  ]
}

export function requiredChecklistGaps(study: Study): string[] {
  return studyChecklist(study)
    .filter((item) => item.kind === "required" && !item.done)
    .map((item) => `${item.label}: ${item.detail}`)
}
