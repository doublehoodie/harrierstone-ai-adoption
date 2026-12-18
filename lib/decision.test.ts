import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { analyze } from "./analysis"
import { evidenceLine, recordDecision } from "./decision"
import { buildFollowUp } from "./lifecycle"
import { teamLimit } from "./limits"
import { buildDemos } from "./synthetic"
import type { Study } from "./types"

const demo = (id: string): Study => {
  const study = structuredClone(buildDemos().find((item) => item.id === id)!)
  study.ownerDecision = null
  return study
}
const by = "dana@acme.test"
const at = "2026-12-18T10:00:00.000Z"

describe("recording a decision", () => {
  it("keeps who recorded it and what the reading said", () => {
    const study = demo("northwind")
    const report = analyze(study)
    assert.equal(recordDecision(study, report, { choice: "expand", reason: "  Worth the cost.  ", by, at }), null)
    assert.equal(study.ownerDecision?.by, by)
    assert.notEqual(study.ownerDecision?.by, study.owner)
    assert.equal(study.ownerDecision?.reason, "Worth the cost.")
    assert.equal(study.ownerDecision?.evidence?.reading, "Cleared the bar")
    assert.equal(study.ownerDecision?.evidence?.change, report.primary?.did)
    assert.equal(study.ownerDecision?.evidence?.final, true)
    assert.equal(analyze(study).decisionLabel, "Expand")
  })

  it("keeps the saved evidence when the data changes later", () => {
    const study = demo("northwind")
    recordDecision(study, analyze(study), { choice: "keep", reason: "Worth the cost.", by, at })
    const saved = structuredClone(study.ownerDecision?.evidence)
    study.outcomes = study.outcomes.map((row) => ({ ...row, value: 1 }))
    assert.notEqual(analyze(study).readingLabel, saved?.reading)
    assert.deepEqual(study.ownerDecision?.evidence, saved)
  })

  it("marks a decision made before the planned weeks are in", () => {
    const study = demo("meridian")
    recordDecision(study, analyze(study), { choice: "keep", reason: "Renewal is due now.", by, at })
    assert.equal(study.ownerDecision?.evidence?.final, false)
    assert.match(evidenceLine(study.ownerDecision!.evidence!), /^Reading at the time: Cleared the bar so far\. .* 4 weeks after go-live\. The planned weeks were not all in\.$/)
  })

  it("keeps the earlier decision when it changes", () => {
    const study = demo("northwind")
    const report = analyze(study)
    recordDecision(study, report, { choice: "keep", reason: "Worth the cost.", by, at })
    assert.equal(recordDecision(study, report, { choice: "keep", reason: "Worth the cost.", by, at }), "That decision is already recorded.")
    assert.equal(recordDecision(study, report, { choice: "cut", reason: "Budget was cut.", by: "kim@acme.test", at }), null)
    assert.equal(study.ownerDecision?.choice, "cut")
    assert.deepEqual(study.earlierDecisions?.map((item) => [item.choice, item.by]), [["keep", by]])
    assert.equal(study.postLiveChanges?.at(-1)?.text, "Decision changed from Keep to Cut. Budget was cut.")
  })

  it("refuses a missing choice, a missing reason and a draft", () => {
    const study = demo("northwind")
    const report = analyze(study)
    assert.ok(recordDecision(study, report, { choice: "", reason: "Worth the cost.", by, at }))
    assert.ok(recordDecision(study, report, { choice: "keep", reason: "ok", by, at }))
    study.design.locked = false
    assert.ok(recordDecision(study, report, { choice: "keep", reason: "Worth the cost.", by, at }))
    assert.equal(study.ownerDecision, null)
  })

  it("does not carry the decision into a follow-up study", () => {
    const study = demo("northwind")
    const report = analyze(study)
    recordDecision(study, report, { choice: "keep", reason: "Worth the cost.", by, at })
    recordDecision(study, report, { choice: "expand", reason: "Finance agreed.", by, at })
    const next = buildFollowUp(study)
    assert.equal(next.ownerDecision, null)
    assert.deepEqual(next.earlierDecisions, [])
  })
})

describe("the too-few-teams warning", () => {
  const withTeams = (first: number, waits: number): Study => {
    const study = demo("northwind")
    const team = study.teams[0]
    study.teams = Array.from({ length: first + waits }, (_, index) => ({ ...team, id: `t${index}`, headcount: 20, arm: index < first ? ("treatment" as const) : ("control" as const) }))
    return study
  }

  it("shows under 20 ways to divide the teams", () => {
    assert.match(teamLimit(withTeams(2, 2), "setup")!.detail[1], /only 6 ways/)
    assert.match(teamLimit(withTeams(2, 4), "setup")!.detail[1], /only 15 ways/)
    assert.equal(teamLimit(withTeams(3, 3), "setup"), null)
  })

  it("leaves the case where nobody waits to its own message, and ignores teams under the minimum size", () => {
    assert.equal(teamLimit(withTeams(3, 0), "setup"), null)
    const study = withTeams(3, 3)
    study.teams[0].headcount = 2
    assert.match(teamLimit(study, "setup")!.summary, /only 5 teams/)
  })

  it("is on a report only when there is a reading to doubt", () => {
    assert.ok(analyze(demo("lumen")).teamLimit)
    assert.equal(analyze(demo("halcyon")).teamLimit, null)
    assert.equal(analyze(demo("northwind")).teamLimit, null)
  })
})
