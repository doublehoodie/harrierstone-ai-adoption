import { longDate } from "./dates"
import { weekCounts, windowClosed } from "./progress"
import type { ChainNode, Metric, Study } from "./types"

const LOCKED = "Locked at go-live."

/** The only lock. Sets the design, the metrics, and go-live together. */
export function applyGoLive(study: Study, now = new Date().toISOString()): void {
  if (!study.design.locked) {
    study.design.locked = true
    study.design.lockedAt = now
    study.design.retrospective = weekCounts(study).post >= 2
  }
  if (!study.metricsLocked) {
    study.metricsLocked = true
    study.registeredAt = now
  }
  if (!study.wentLiveAt) study.wentLiveAt = now
  study.pausedAt = null
}

export function lockedDesignError(): string {
  return LOCKED
}

/** Append a dated line once the study has gone live. Draft edits are not listed. */
export function recordPostLiveChange(study: Study, text: string, at = new Date().toISOString()): void {
  if (!study.design.locked && !study.wentLiveAt) return
  study.postLiveChanges ??= []
  study.postLiveChanges.push({ at, text })
}

/** Close a live study before the planned window ends. */
export function endStudyEarly(study: Study, at = new Date().toISOString()): string | null {
  if (windowClosed(study) && study.metricsLocked && study.design.locked) return "This study has already ended."
  if (!study.wentLiveAt && !study.design.locked) return "Send the study live before ending it."
  if (!study.endedEarlyAt) study.endedEarlyAt = at
  study.pausedAt = null
  return null
}

export function endedEarlyLine(study: Study): string | null {
  if (!study.endedEarlyAt) return null
  return `Ended early on ${longDate(study.endedEarlyAt)}.`
}

/** A new draft that copies the chain, groups, metrics, and sources. */
export function buildFollowUp(source: Study, now = new Date().toISOString()): Study {
  const copy = structuredClone(source)
  copy.id = crypto.randomUUID()
  copy.demo = false
  copy.name = `${source.name} follow-up`
  copy.createdAt = now
  copy.metricsLocked = false
  copy.registeredAt = null
  copy.design = {
    ...copy.design,
    locked: false,
    lockedAt: null,
    retrospective: false,
  }
  copy.wentLiveAt = null
  copy.pausedAt = null
  copy.endedEarlyAt = null
  copy.amendments = []
  copy.postLiveChanges = []
  copy.ownerDecision = null
  copy.earlierDecisions = []
  copy.priorStudyId = source.id
  copy.followUpStudyId = null
  copy.outcomes = []
  copy.usage = []
  copy.agents = []
  copy.bands = []
  copy.pulses = []
  copy.checkIns = []
  copy.openWeek = undefined
  copy.pulseSkipped = false
  copy.noticePlanned = source.noticePlanned
  copy.graph.lockedAt = null
  copy.graph.amendments = []
  for (const metric of copy.metrics) metric.addedAfterGoLive = false
  return copy
}

export function markAddedOutcome(metric: Metric, study: Study, at = new Date().toISOString()): void {
  metric.addedAfterGoLive = true
  recordPostLiveChange(study, `Added outcome ${metric.name} after go-live`, at)
}

export function rateAddedLine(date: string): string {
  return `Rate added on ${longDate(date)}`
}

export function nodeNote(node: ChainNode): string {
  return node.note?.trim() ?? ""
}
