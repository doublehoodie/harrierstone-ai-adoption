import { requiredChecklistGaps } from "./checklist"
import { liveLabel, rolloutFinished, weekCounts } from "./progress"
import type { Study } from "./types"

/** One status for the study, shown the same way everywhere. */
export type StudyStatus = "draft" | "ready" | "live" | "ended"

/** Canvas mode. Same diagram; different job. */
export type CanvasMode = "design" | "live" | "read"

export function studyStatus(study: Study): StudyStatus {
  if (rolloutFinished(study)) return "ended"
  if (study.wentLiveAt || study.design.locked) return "live"
  if (requiredChecklistGaps(study).length === 0) return "ready"
  return "draft"
}

export function statusLabel(status: StudyStatus): string {
  if (status === "draft") return "Draft"
  if (status === "ready") return "Ready to lock"
  if (status === "live") return "Live"
  return "Ended"
}

export function statusTone(status: StudyStatus): "good" | "warn" | "neutral" {
  if (status === "ended") return "good"
  if (status === "live" || status === "ready") return "warn"
  return "neutral"
}

/** Optional second line under the status (week progress, paused). Never a second status. */
export function statusDetail(study: Study): string | null {
  const status = studyStatus(study)
  if (study.pausedAt && status === "live") return "Paused"
  const week = liveLabel(study)
  if (week && status === "live") return week
  if (status === "ended") {
    const weeks = weekCounts(study)
    return `${weeks.post} measurement weeks on file`
  }
  if (status === "ready") return "Required checklist steps are clear"
  return null
}

export function isCanvasMode(value: string | null | undefined): value is CanvasMode {
  return value === "design" || value === "live" || value === "read"
}

export function defaultMode(study: Study): CanvasMode {
  const status = studyStatus(study)
  if (status === "ended") return "read"
  if (status === "live") return "live"
  return "design"
}

export function modeLabel(mode: CanvasMode): string {
  if (mode === "design") return "Design"
  if (mode === "live") return "Live"
  return "Read"
}
