import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { analyze } from "./analysis"
import { requiredChecklistGaps } from "./checklist"
import { applyGoLive, buildFollowUp, endStudyEarly, rateAddedLine, recordPostLiveChange } from "./lifecycle"
import { rolloutFinished } from "./progress"
import { canonicalMode, defaultMode, isLegacyCanvasMode, modeLabel } from "./status"
import { buildAppDemos } from "./synthetic"
import type { Study } from "./types"

function liveDemo(): Study {
  const study = buildAppDemos().find((item) => !rolloutFinished(item))
  assert.ok(study)
  return structuredClone(study)
}

describe("study lifecycle", () => {
  it("maps the old mode urls onto Build, Run, and Report", () => {
    assert.equal(canonicalMode("design"), "build")
    assert.equal(canonicalMode("live"), "run")
    assert.equal(canonicalMode("read"), "report")
    assert.equal(canonicalMode("build"), "build")
    assert.equal(isLegacyCanvasMode("live"), true)
    assert.equal(isLegacyCanvasMode("run"), false)
    assert.equal(modeLabel("build"), "Build")
    assert.equal(modeLabel("run"), "Run")
    assert.equal(modeLabel("report"), "Report")
  })

  it("opens a live study on Run and a draft on Build", () => {
    const live = liveDemo()
    assert.equal(defaultMode(live), "run")
    live.design.locked = false
    live.metricsLocked = false
    live.wentLiveAt = null
    live.endedEarlyAt = null
    assert.equal(defaultMode(live), "build")
  })

  it("locks the design and the metrics together at go-live", () => {
    const study = liveDemo()
    study.design.locked = false
    study.metricsLocked = false
    study.wentLiveAt = null
    study.design.lockedAt = null
    study.design.retrospective = false
    applyGoLive(study, "2026-12-10T15:00:00.000Z")
    assert.equal(study.design.locked, true)
    assert.equal(study.metricsLocked, true)
    assert.equal(study.registeredAt, "2026-12-10T15:00:00.000Z")
    assert.equal(study.wentLiveAt, "2026-12-10T15:00:00.000Z")
    recordPostLiveChange(study, "Renamed a node", "2026-12-11T00:00:00.000Z")
    const report = analyze(study)
    assert.equal(report.postLiveChanges[0]?.text, "Renamed a node")
    assert.equal(report.postLiveChanges[0]?.at, "2026-12-11T00:00:00.000Z")
  })

  it("leaves an outcome added after go-live out of the verdict", () => {
    const study = liveDemo()
    const primary = study.primaryMetricId
    study.metrics.push({
      ...study.metrics[0],
      id: "late-metric",
      name: "Late metric",
      addedAfterGoLive: true,
    })
    const report = analyze(study)
    assert.equal(report.effects.some((effect) => effect.metricId === "late-metric"), false)
    assert.equal(report.primary?.metricId, primary)
  })

  it("ends a live study early and says so", () => {
    const study = liveDemo()
    assert.equal(endStudyEarly(study, "2026-12-01T00:00:00.000Z"), null)
    assert.equal(rolloutFinished(study), true)
    assert.equal(analyze(study).endedEarly, "Ended early on Dec 1, 2026.")
    assert.equal(defaultMode(study), "report")
  })

  it("copies the chain into a follow-up draft", () => {
    const study = liveDemo()
    const next = buildFollowUp(study, "2026-12-10T00:00:00.000Z")
    assert.equal(next.priorStudyId, study.id)
    assert.equal(next.design.locked, false)
    assert.equal(next.metricsLocked, false)
    assert.equal(next.wentLiveAt, null)
    assert.equal(next.teams.length, study.teams.length)
    assert.equal(next.metrics.length, study.metrics.length)
    assert.equal(next.graph.edges.length, study.graph.edges.length)
    assert.equal(next.outcomes.length, 0)
    assert.equal(next.amendments.length, 0)
    assert.equal(next.portfolioInvestmentId, study.portfolioInvestmentId)
  })

  it("does not ask for a separate metric lock before go-live", () => {
    const study = liveDemo()
    study.metricsLocked = false
    const gaps = requiredChecklistGaps(study)
    assert.equal(gaps.some((gap) => gap.startsWith("Lock the primary metric")), false)
    assert.equal(gaps.some((gap) => gap.startsWith("Choose the primary metric")), false)
  })

  it("dates a rate by the day it was added", () => {
    assert.equal(rateAddedLine("2026-12-10"), "Rate added on Dec 10, 2026")
  })
})
