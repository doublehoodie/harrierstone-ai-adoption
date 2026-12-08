import { validateChain } from "./chain"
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
}

export function studyChecklist(study: Study): ChecklistItem[] {
  const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
  const weeks = weekCounts(study)
  const treatment = study.teams.filter((team) => team.arm === "treatment").reduce((sum, team) => sum + team.headcount, 0)
  const control = study.teams.filter((team) => team.arm === "control").reduce((sum, team) => sum + team.headcount, 0)
  const conditions = study.graph?.nodes.filter((node) => node.kind === "condition") ?? []
  const conditionsSet = conditions.length > 0 && conditions.every((node) => node.met === true || node.met === false)
  const shortFlag = shortBaselineFlag(study)

  return [
    {
      id: "start",
      kind: "required",
      label: "Name the investment",
      detail: study.tool ? `${study.tool} · ${study.company || "company TBD"}` : "Add the tool, company, and rollout date on Start.",
      done: Boolean(study.tool && study.company && study.design.rolloutDate),
      face: "start",
    },
    {
      id: "people",
      kind: "required",
      label: "Add the people groups",
      detail:
        study.teams.length === 0
          ? "Load or upload the teams on People."
          : treatment >= study.privacyFloor
            ? `${study.teams.length} teams on the canvas.`
            : `The first wave needs at least ${study.privacyFloor} people.`,
      done: study.teams.length > 0 && treatment >= study.privacyFloor,
      face: "people",
    },
    {
      id: "use",
      kind: "required",
      label: "Confirm the use bar",
      detail: study.useThreshold.confirmed
        ? `${Math.round(study.useThreshold.share * 100)}% confirmed.`
        : "Confirm the use threshold. The HarrierStone default is 50% until you change it.",
      done: study.useThreshold.confirmed,
      face: "people",
    },
    {
      id: "metrics",
      kind: "required",
      label: "Lock the primary metric",
      detail: study.metricsLocked
        ? "Primary metric locked."
        : "Choose and lock the number this rollout has to move.",
      done: study.metricsLocked && Boolean(study.primaryMetricId),
      face: "metrics",
    },
    {
      id: "baseline",
      kind: "required",
      label: "Finish the baseline",
      detail: baselineReady(study)
        ? `${weeks.pre} weeks before the rollout are on file.`
        : (baselineGap(study) ?? "Finish the baseline before go-live."),
      done: baselineReady(study),
      face: "metrics",
    },
    {
      id: "comparison",
      kind: "required",
      label: "Set the comparison",
      detail:
        study.design.type === "before_after"
          ? "Before/after is set. It cannot separate the rollout from other changes."
          : control >= study.privacyFloor
            ? "A held-back group is linked to the outcomes it is compared on."
            : `Hold back at least ${study.privacyFloor} people, or choose everyone at once.`,
      done:
        study.design.type === "before_after" ||
        (control >= study.privacyFloor && !missing.some((item) => item.toLowerCase().includes("hold a group"))),
      face: "start",
    },
    {
      id: "chain",
      kind: "required",
      label: "Link Investment → People → Use → Outcomes → Value → Verdict",
      detail: missing.length === 0 ? "The chain is complete." : missing[0],
      done: missing.length === 0,
      face: "start",
    },
    {
      id: "short_baseline",
      kind: "recommended",
      label: "Prefer four baseline weeks",
      detail: shortFlag ?? "Baseline weeks meet the usual default of four.",
      done: !shortFlag,
      face: "metrics",
    },
    {
      id: "conditions",
      kind: "recommended",
      label: "Mark conditions",
      detail: conditionsSet ? "Conditions are marked." : "Mark what makes use possible. This explains a use gap; it does not decide the study.",
      done: conditionsSet,
      face: "people",
    },
    {
      id: "notice",
      kind: "recommended",
      label: "Plan the employee notice",
      detail: study.noticePlanned ? "Notice is planned." : "People should know what is collected before the first check-in.",
      done: study.noticePlanned,
      face: "metrics",
    },
  ]
}

export function requiredChecklistGaps(study: Study): string[] {
  return studyChecklist(study)
    .filter((item) => item.kind === "required" && !item.done)
    .map((item) => item.detail)
}
