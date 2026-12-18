import { OWNER_CHOICE_LABEL, type Report } from "./analysis"
import { formatChange, formatRange, plural } from "./format"
import { recordPostLiveChange } from "./lifecycle"
import type { DecisionEvidence, OwnerChoice, Study } from "./types"

/*
 * Recording what people decided. The product never decides: it keeps who chose what, why, and what the
 * reading said at that moment.
 */

export const OWNER_CHOICES: OwnerChoice[] = ["keep", "expand", "cut", "change", "extend"]

/** The shortest reason that can be recorded. */
export const MIN_REASON = 8

export function decisionEvidence(report: Report): DecisionEvidence {
  const primary = report.primary
  return {
    reading: report.readingLabel,
    final: report.final,
    methodVersion: report.methodVersion,
    metric: primary?.name ?? null,
    unit: primary?.unit ?? null,
    change: primary?.did ?? null,
    rangeLow: primary?.ciLow ?? null,
    rangeHigh: primary?.ciHigh ?? null,
    weeksAfter: primary?.weeksPost ?? 0,
  }
}

/** Records a decision on the study, keeping any earlier one. Returns what is wrong, or null when recorded. */
export function recordDecision(study: Study, report: Report, input: { choice: string; reason: string; by: string; at: string }): string | null {
  const choice = OWNER_CHOICES.find((item) => item === input.choice)
  if (!choice) return "Pick Keep, Expand, Cut, Change the rollout, or Extend the study."
  const reason = input.reason.trim()
  if (reason.length < MIN_REASON) return "Write a one-sentence reason."
  if (!study.design.locked) return "Lock and go live before recording a decision."
  const before = study.ownerDecision ?? null
  if (before && before.choice === choice && before.reason === reason) return "That decision is already recorded."
  if (before) study.earlierDecisions = [...(study.earlierDecisions ?? []), before]
  study.ownerDecision = { choice, reason, by: input.by, at: input.at, evidence: decisionEvidence(report) }
  const label = OWNER_CHOICE_LABEL[choice]
  const what =
    before && before.choice !== choice ? `Decision changed from ${OWNER_CHOICE_LABEL[before.choice]} to ${label}` : before ? `New reason recorded for ${label}` : `Decision recorded: ${label}`
  recordPostLiveChange(study, `${what}. ${reason}`)
  return null
}

/** What the reading said when the decision was made, in one or two sentences. */
export function evidenceLine(evidence: DecisionEvidence): string {
  const { metric, unit, change, rangeLow, rangeHigh } = evidence
  const measured =
    metric && unit && change != null && rangeLow != null && rangeHigh != null
      ? ` ${metric} had changed by ${formatChange(change, unit)} (95% range ${formatRange(rangeLow, rangeHigh, unit)}), ${plural(evidence.weeksAfter, "week")} after go-live.`
      : ""
  const early = evidence.final ? "" : " The planned weeks were not all in."
  return `Reading at the time: ${evidence.reading}.${measured}${early}`
}
