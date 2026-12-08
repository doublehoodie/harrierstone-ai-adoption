import { refreshGraph } from "./chain"
import { toMetric } from "./templates"
import type { Study, StudyQuestion, TemplateMetric } from "./types"

export const STUDY_QUESTIONS: { id: StudyQuestion; label: string; hint: string }[] = [
  {
    id: "financial_return",
    label: "Financial return",
    hint: "Did the spend pay for a measured change in work?",
  },
  {
    id: "time_to_productivity",
    label: "Time to productivity",
    hint: "How long until new hires or new tool users reach a steady pace?",
  },
  {
    id: "cost_per_outcome",
    label: "Cost per outcome",
    hint: "What did each unit of the work metric cost after the rollout?",
  },
  {
    id: "work_metric",
    label: "Work metric moved",
    hint: "Did the primary work metric move for the people who got it?",
  },
]

/** Ramp-time metrics. Shared across functions. */
export const TTP_METRICS: TemplateMetric[] = [
  {
    id: "ttp.tool_ramp",
    name: "Days to steady tool use",
    description: "Days from first access until a person reaches a steady week of use.",
    unit: "days",
    direction: "lower_better",
    sourceHint: "Admin export or usage file",
    perPerson: true,
    costDenominator: false,
    costUnit: "person",
    demo: { baseline: 21, noise: 1.2, treatShift: -5, controlShift: -0.5 },
  },
  {
    id: "ttp.hire_ramp",
    name: "Days to hire productivity",
    description: "Days until a new hire reaches the team median on the primary work metric.",
    unit: "days",
    direction: "lower_better",
    sourceHint: "HRIS plus the system that holds the work metric",
    perPerson: true,
    costDenominator: false,
    costUnit: "hire",
    demo: { baseline: 60, noise: 3, treatShift: -10, controlShift: -1 },
  },
]

export function isStudyQuestion(value: string): value is StudyQuestion {
  return STUDY_QUESTIONS.some((item) => item.id === value)
}

export function questionLabel(question: StudyQuestion | null | undefined): string {
  if (!question) return "Not chosen yet"
  return STUDY_QUESTIONS.find((item) => item.id === question)?.label ?? question
}

/** Apply a starter canvas: primary metric, value reading, and graph refresh for the study question. */
export function applyStarter(study: Study, question: StudyQuestion): void {
  study.question = question

  const withoutTtp = study.metrics.filter((metric) => !metric.id.startsWith("ttp."))
  if (question === "time_to_productivity") {
    study.metrics = [...TTP_METRICS.map(toMetric), ...withoutTtp]
    study.primaryMetricId = "ttp.tool_ramp"
  } else {
    study.metrics = withoutTtp.length > 0 ? withoutTtp : study.metrics
    if (question === "cost_per_outcome") {
      const cost = study.metrics.find((metric) => metric.costDenominator) ?? study.metrics.find((metric) => metric.unit === "dollars")
      if (cost) study.primaryMetricId = cost.id
    } else if (question === "financial_return") {
      const dollars = study.metrics.find((metric) => metric.unit === "dollars")
      if (dollars) study.primaryMetricId = dollars.id
      else if (!study.primaryMetricId) study.primaryMetricId = study.metrics[0]?.id ?? null
    } else if (!study.primaryMetricId) {
      study.primaryMetricId = study.metrics[0]?.id ?? null
    }
  }

  refreshGraph(study)

  for (const value of study.graph.nodes.filter((node) => node.kind === "value")) {
    const primary = value.metricId === study.primaryMetricId
    if (question === "financial_return" && primary) {
      const metric = study.metrics.find((item) => item.id === study.primaryMetricId)
      if (metric?.unit === "dollars") {
        value.conversion = { kind: "dollars" }
        value.title = "Already in dollars"
      } else {
        value.conversion = { kind: "none" }
        value.title = "Needs a rate from finance"
      }
    } else if (question === "cost_per_outcome" && primary) {
      value.conversion = { kind: "none" }
      value.title = "Read as cost per outcome"
    } else {
      value.conversion = { kind: "none" }
      value.title = "Not converted to money"
    }
  }
}
