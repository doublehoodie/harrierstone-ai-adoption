import { addDays, isPost, isPre, longDate, shortDate } from "./dates"
import { validateChain } from "./chain"
import { SECTION_IDS, type SectionId, type SectionMark, type Study } from "./types"

export interface StepState {
  id: string
  href: string
  label: string
  done: boolean
  /** Saved is an outline check. Done fills the check. */
  mark: SectionMark | null
  hint: string
}

export function sectionMark(study: Study, id: SectionId): SectionMark | null {
  const value = study.sections?.[id]
  if (value === "saved" || value === "done") return value
  if (study.demo && study.sections == null) return "done"
  return null
}

export function sectionsMarkedDone(study: Study): boolean {
  return SECTION_IDS.every((id) => sectionMark(study, id) === "done")
}

export function windowClosed(study: Study): boolean {
  const planned = study.design.plannedPostWeeks
  if (!planned) return false
  return weekCounts(study).post >= planned
}

export function rolloutFinished(study: Study): boolean {
  if (study.endedEarlyAt) return true
  return windowClosed(study) && study.metricsLocked && study.design.locked
}

export type RolloutPhase = "draft" | "live" | "paused" | "ended"

export function rolloutPhase(study: Study): RolloutPhase {
  if (rolloutFinished(study)) return "ended"
  if (study.pausedAt) return "paused"
  if (study.wentLiveAt || study.design.locked) return "live"
  return "draft"
}

/** Label for a rollout that is live. A finished window stays quiet. */
export function liveLabel(study: Study): string | null {
  if (rolloutFinished(study)) return null
  const post = weekCounts(study).post
  if (study.design.locked && (post > 0 || study.openWeek)) {
    const current = study.openWeek ? post + 1 : post
    return `Week ${current} of ${study.design.plannedPostWeeks}`
  }
  if (study.wentLiveAt) return "Live"
  return null
}

function metricPeriods(study: Study): string[] {
  const metricId = study.primaryMetricId
  if (!metricId) return []
  return [...new Set(study.outcomes.filter((point) => point.metricId === metricId).map((point) => point.period))].sort()
}

export function weekCounts(study: Study): { pre: number; post: number } {
  const periods = splitPeriods(study, metricPeriods(study))
  return { pre: periods.pre.length, post: periods.post.length }
}

export const DEFAULT_BASELINE_WEEKS = 4
export const MIN_BASELINE_WEEKS = 2

export function plannedBaselineWeeks(study: Study): number {
  const weeks = study.design.plannedBaselineWeeks
  if (!Number.isFinite(weeks) || weeks < MIN_BASELINE_WEEKS) return DEFAULT_BASELINE_WEEKS
  return Math.round(weeks)
}

export function baselineMode(study: Study): "past" | "forward" {
  return study.design.baselineMode === "forward" ? "forward" : "past"
}

/** True when go-live may proceed on the baseline alone. */
export function baselineReady(study: Study): boolean {
  const weeks = weekCounts(study)
  if (baselineMode(study) === "forward") return weeks.pre >= plannedBaselineWeeks(study)
  return weeks.pre >= MIN_BASELINE_WEEKS
}

export function baselineGap(study: Study): string | null {
  const weeks = weekCounts(study)
  const planned = plannedBaselineWeeks(study)
  if (baselineMode(study) === "forward") {
    if (weeks.pre >= planned) return null
    const left = planned - weeks.pre
    return `${weeks.pre} of ${planned} baseline weeks recorded, ${left} more before go-live`
  }
  if (weeks.pre >= MIN_BASELINE_WEEKS) return null
  if (weeks.pre === 0) return "No baseline weeks yet. Add them before go-live."
  return `${weeks.pre} of ${MIN_BASELINE_WEEKS} baseline weeks recorded`
}

/** Short status for the Metrics panel when waiting on a forward baseline. */
export function baselineCountdown(study: Study): string | null {
  if (baselineMode(study) !== "forward") return null
  const gap = baselineGap(study)
  if (!gap) return `Baseline ready with ${weekCounts(study).pre} weeks recorded`
  return gap
}

export function shortBaselineFlag(study: Study): string | null {
  if (plannedBaselineWeeks(study) >= DEFAULT_BASELINE_WEEKS) return null
  return `${plannedBaselineWeeks(study)} baseline weeks planned, under the usual ${DEFAULT_BASELINE_WEEKS}`
}

/** Calendar span of the primary metric, through the end of each recorded week. */
export function measuredSpans(study: Study): { before: string | null; after: string | null } {
  const periods = splitPeriods(study, metricPeriods(study))
  return {
    before: periods.pre.length ? spanThroughWeek(periods.pre[0], periods.pre[periods.pre.length - 1]) : null,
    after: periods.post.length ? spanThroughWeek(periods.post[0], periods.post[periods.post.length - 1]) : null,
  }
}

function splitPeriods(study: Study, periods: string[]): { pre: string[]; post: string[] } {
  const staggered = study.design.type === "staggered"
  return {
    pre: periods.filter((period) => isPre(period, study.design.rolloutDate)),
    post: periods.filter((period) => isPost(period, study.design.rolloutDate, study.design.secondWaveDate, staggered)),
  }
}

/** One date line. A closed window is start through end. An open window is the start only. */
export function rolloutWindow(study: Study): string | null {
  if (!study.design.rolloutDate) return null
  if (windowClosed(study)) {
    const after = measuredSpans(study).after
    if (after) return after
  }
  return `Started ${longDate(study.design.rolloutDate)}`
}

function spanThroughWeek(start: string, end: string): string {
  return `${shortDate(start)} to ${shortDate(addDays(end, 6))}`
}

/** @deprecated Sidebar steps retired. Canvas modes replace them. Kept for any deep links. */
export function steps(study: Study): StepState[] {
  const id = study.id
  return [
    {
      id: "canvas",
      href: `/studies/${id}/canvas`,
      label: "Canvas",
      done: study.design.locked,
      mark: study.design.locked ? "done" : null,
      hint: "The study diagram",
    },
  ]
}

/**
 * Same label everywhere: Draft, Ready to lock, Live, Ended.
 * Kept in sync with studyStatus in lib/status.ts (avoids a circular import with checklist).
 */
export function stage(study: Study): { label: string; tone: "good" | "warn" | "neutral" } {
  if (rolloutFinished(study)) return { label: "Ended", tone: "good" }
  if (study.wentLiveAt || study.design.locked) return { label: "Live", tone: "warn" }
  const missing = validateChain(study.graph, study.privacyFloor, study.design.type).length
  if (missing === 0 && baselineReady(study) && study.primaryMetricId && study.useThreshold.confirmed) {
    return { label: "Ready to lock", tone: "warn" }
  }
  return { label: "Draft", tone: "neutral" }
}
