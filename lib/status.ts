import { requiredChecklistGaps } from "./checklist"
import { liveLabel, rolloutFinished, weekCounts } from "./progress"
import type { Study } from "./types"

/** One status for the study, shown the same way everywhere. */
export type StudyStatus = "draft" | "ready" | "live" | "ended"

/** Canvas mode. Same diagram; different job. */
export type CanvasMode = "build" | "run" | "report"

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
    return `${weeks.post} measurement weeks recorded`
  }
  if (status === "ready") return "Required checklist steps are clear"
  return null
}

const LEGACY_MODE = {
  design: "build",
  live: "run",
  read: "report",
} as const

/** Old query values still resolve. The page redirects them to the new names. */
export function canonicalMode(value: string | null | undefined): CanvasMode | null {
  if (value === "build" || value === "run" || value === "report") return value
  if (value === "design" || value === "live" || value === "read") return LEGACY_MODE[value]
  return null
}

export function isLegacyCanvasMode(value: string | null | undefined): boolean {
  return value === "design" || value === "live" || value === "read"
}

export function isCanvasMode(value: string | null | undefined): value is CanvasMode {
  return canonicalMode(value) != null && !isLegacyCanvasMode(value)
}

export function defaultMode(study: Study): CanvasMode {
  const status = studyStatus(study)
  if (status === "ended") return "report"
  if (status === "live") return "run"
  return "build"
}

export function modeLabel(mode: CanvasMode): string {
  if (mode === "build") return "Build"
  if (mode === "run") return "Run"
  return "Report"
}
